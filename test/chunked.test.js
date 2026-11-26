const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const os = require("os");
const { spawnSync } = require("child_process");
const { buildCobolContext } = require("../src/cobolParser");
const { buildChunkContext } = require("../src/cobolParser/buildContext");
const { planChunks, splitChunk, renderWs } = require("../src/chunking");
const { generateChunkPrompt } = require("../src/controllers/promptBuilder");
const { validatePython, stripPythonComments, findPython } = require("../src/validatePython");
const { translateCOBOL, mergeWarnings, TranslationError } = require("../src/controllers/translate.controller");
const { ProviderError } = require("../src/controllers/aiProviders");
const { PY_RUNTIME_HEADER } = require("../src/pythonRuntime");

const read = (...p) => fs.readFileSync(path.join(__dirname, ...p), "utf8");
const nivel6 = read("programs", "nivel6_prestamo.cbl");
const nivel5 = read("programs", "nivel5_nomina.cbl");
const GOOD6 = read("fixtures", "nivel6_prestamo.translated.py");
const EXPECTED6 = read("fixtures", "nivel6.expected.txt");
const big = read("fixtures", "big_program.cbl");
const EXPECTED_BIG = read("fixtures", "big_program.expected.txt");
const norm = (t) => t.replace(/\r/g, "").trimEnd();

async function withEnv(vars, fn) {
  const saved = {};
  for (const k of Object.keys(vars)) saved[k] = process.env[k];
  Object.assign(process.env, vars);
  for (const k of Object.keys(vars)) if (vars[k] === undefined) delete process.env[k];
  try { return await fn(); } finally {
    for (const k of Object.keys(saved)) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; }
  }
}

// ---- "modelo" de prueba: traduce a mano los parrafos del programa grande y los del nivel 6 ----
function extractFunctions(src) {
  const map = {};
  for (const part of src.split(/^(?=def \w+\()/m)) {
    const m = /^def (\w+)\(/.exec(part);
    if (m) map[m[1]] = part.replace(/\n+if __name__[\s\S]*$/, "").trimEnd();
  }
  return map;
}
const FUNCS6 = extractFunctions(GOOD6);

const promptOf = (messages) => messages[0].content;
const chunkTextOf = (prompt) => prompt.split("COBOL paragraphs of this part:\n")[1].split("\n\nPython:")[0];
const functionNamesOf = (prompt) => [...prompt.split("## FUNCTIONS TO WRITE")[1].split("\n\n")[0].matchAll(/→ def (\w+)\(\)/g)].map((m) => m[1]);

function translateSynthetic(chunkText) {
  const out = [];
  for (const block of chunkText.split(/\n(?=\S)/)) {
    const name = /^([A-Z0-9-]+)\./.exec(block)[1];
    if (name === "MAIN-PARA") {
      const calls = [...block.matchAll(/PERFORM (PARRAFO\d+)\./g)].map((m) => `    ${m[1]}()`).join("\n");
      out.push(`def MAIN_PARA():\n${calls}\n    print("FIN ", cobol_display(ws["CONTADOR"], digits=2, decimals=0, signed=False), sep="")\n    raise SystemExit`);
      continue;
    }
    const i = /^PARRAFO(\d+)\./.exec(block)[1];
    const a = /ADD 40 TO CAMPO(\d+)/.exec(block)[1];
    const b = /COMPUTE CAMPO(\d+) ROUNDED/.exec(block)[1];
    out.push(`def PARRAFO${i}():
    ws["CAMPO${a}"] = cobol_store(ws["CAMPO${a}"] + Decimal("40"), digits=9, decimals=2, signed=False)
    ws["CAMPO${b}"] = cobol_store(ws["CAMPO${a}"] * Decimal("1.05"), digits=9, decimals=2, signed=False, rounded=True)
    if ws["CAMPO${a}"] > 100:
        ws["CAMPO${a}"] = cobol_store(Decimal("0"), digits=9, decimals=2, signed=False)
        ws["CONTADOR"] = cobol_store(ws["CONTADOR"] + Decimal("1"), digits=2, decimals=0, signed=False)
    print("P${i}: ", cobol_display(ws["CAMPO${a}"], digits=9, decimals=2, signed=False), " ", cobol_display(ws["CAMPO${b}"], digits=9, decimals=2, signed=False), sep="")`);
  }
  return out.join("\n\n\n");
}

const deps = (callPrimary) => ({
  callPrimary,
  callFallback: async () => { throw new Error("no"); },
  fallbackEnabled: () => false,
  validatePython,
  stripComments: stripPythonComments,
});
// El código va a un archivo: en Windows la línea de comandos tiene un límite y el programa grande lo supera
// (si el proceso no puede lanzarse, Node devuelve stdout/stderr como undefined).
const runPy = async (code) => {
  const file = path.join(os.tmpdir(), `chunked-${process.pid}-${Math.random().toString(36).slice(2)}.py`);
  fs.writeFileSync(file, code, "utf8");
  try {
    const r = spawnSync(await findPython(), [file], { encoding: "utf8", env: { ...process.env, PYTHONIOENCODING: "utf-8", PYTHON_COLORS: "0", NO_COLOR: "1" } });
    if (r.error) throw r.error;
    return r;
  } finally {
    fs.rmSync(file, { force: true });
  }
};
const havePython = async () => (await validatePython("x = 1")).checked;

// ======================= planificacion y ws =======================

test("planChunks: agrupa parrafos consecutivos hasta el tamaño objetivo y deja solo al parrafo enorme", () => {
  const paragraphs = buildCobolContext(big).program.procedure.paragraphs;
  const chunks = planChunks(paragraphs, 1200);
  assert.strictEqual(chunks.reduce((n, c) => n + c.paragraphs.length, 0), 41);
  assert.ok(chunks.every((c) => c.tokens <= 1200 || c.paragraphs.length === 1));
  assert.deepStrictEqual(chunks.flatMap((c) => c.paragraphs.map((p) => p.cobolName)), paragraphs.map((p) => p.cobolName)); // mismo orden
  const solo = planChunks(paragraphs, 1); // tamaño imposible: un parrafo por parte
  assert.strictEqual(solo.length, 41);
  const [a, b] = splitChunk(chunks[0]);
  assert.strictEqual(a.paragraphs.length + b.paragraphs.length, chunks[0].paragraphs.length);
  assert.strictEqual(a.paragraphs[0].cobolName, chunks[0].paragraphs[0].cobolName);
});

test("planChunks: conserva la sangria original del COBOL dentro de cada parrafo", () => {
  const chunk = planChunks(buildCobolContext(nivel6).program.procedure.paragraphs, 100000)[0];
  assert.match(chunk.text, /^MAIN-PARA\.\n/);
  assert.match(chunk.text, /\n {4}PERFORM UNTIL SALDO <= 0 OR PERIODO >= 12\n {8}PERFORM PROCESAR-PERIODO/);
});

test("renderWs: estructura anidada, tablas y grupos con OCCURS", () => {
  const ws6 = renderWs(buildCobolContext(nivel6).program.variables.roots);
  assert.match(ws6, /"PRESTAMO": \{\n {8}"SALDO": Decimal\("12000\.00"\),/);
  assert.match(ws6, /"SALDO_ED": cobol_edit\(Decimal\("0"\), "ZZ,ZZ9\.99"\),/);
  const ws4 = renderWs(buildCobolContext(read("programs", "nivel4_notas.cbl")).program.variables.roots);
  assert.match(ws4, /"NOTA": \[Decimal\("0"\)\] \* 6,/);
  const ws5 = renderWs(buildCobolContext(nivel5).program.variables.roots);
  assert.match(ws5, /"EMP": \[\{\n[\s\S]*?\} for _ in range\(4\)\],/);
});

test("renderWs: el ws generado por el servidor es IGUAL al escrito a mano en la traduccion de referencia", async (t) => {
  if (!(await havePython())) return t.skip("sin Python");
  const generated = renderWs(buildCobolContext(nivel6).program.variables.roots);
  const handWritten = GOOD6.slice(0, GOOD6.indexOf("def MAIN_PARA"));
  const script = `${PY_RUNTIME_HEADER}
${generated}
a = ws
${handWritten}
print(a == ws, sorted(a.keys()) == sorted(ws.keys()))`;
  const r = await runPy(script);
  assert.strictEqual(r.stderr, "");
  assert.strictEqual(r.stdout.trim(), "True True");
});

// ======================= contexto y prompt por partes =======================

test("contexto por partes: solo los campos que usan los parrafos de la parte (con sus padres)", () => {
  const { program } = buildCobolContext(nivel5);
  const mostrar = program.procedure.paragraphs.filter((p) => p.cobolName === "MOSTRAR-EMP");
  const text = planChunks(mostrar, 100000)[0].text;
  const ctx = buildChunkContext({ variables: program.variables, moves: program.procedure.moves, paragraphs: program.procedure.paragraphs, chunkParagraphs: mostrar, chunkText: text, risks: [] });
  assert.match(ctx, /FUNCTIONS TO WRITE[\s\S]*MOSTRAR-EMP → def MOSTRAR_EMP\(\)/);
  for (const used of ["TABLA-EMP", "EMP-NOMBRE", "EMP-BRUTO", "EMP-NETO", "01 I "]) assert.ok(ctx.includes(used), `debe incluir ${used}`);
  for (const unused of ["EMP-HORAS", "EMP-TARIFA", "BONO", "TASA-IMP", "TOTAL-NETO", "HORAS-EXTRA"]) assert.ok(!ctx.includes(unused), `no debe incluir ${unused}`);
  assert.ok(!ctx.includes("ES-FIJO"));
});

test("contexto por partes: los niveles 88 y los grupos completos se incluyen cuando se mencionan", () => {
  const { program } = buildCobolContext(nivel5);
  const calc = program.procedure.paragraphs.filter((p) => p.cobolName === "CALCULAR-EMP");
  const ctx = buildChunkContext({ variables: program.variables, moves: program.procedure.moves, paragraphs: program.procedure.paragraphs, chunkParagraphs: calc, chunkText: planChunks(calc, 100000)[0].text, risks: [] });
  assert.match(ctx, /88 ES-FIJO: true when EMP-TIPO is cobol_alpha\("F", 1\)/);
  assert.match(ctx, /EMP-TARIFA/);
  assert.match(ctx, /TOTAL-BRUTO/);
});

test("prompt por partes: reglas numericas, funciones a escribir y prohibicion de declarar ws", () => {
  const prompt = generateChunkPrompt({ fileContext: "", context: "## FUNCTIONS TO WRITE (exactly these, in this order)\n  A → def A()\n", chunkText: "A.\n    STOP RUN.", index: 2, total: 5 });
  assert.match(prompt, /PART 2 of 5/);
  assert.match(prompt, /do NOT declare ws/);
  assert.match(prompt, /NEVER use float/);
  assert.match(prompt, /WITHOUT an ON SIZE ERROR clause/);
  assert.match(prompt, /STOP RUN, GOBACK and EXIT PROGRAM become raise SystemExit/);
  assert.ok(!/Start with: ws = \{/.test(prompt));
  assert.match(prompt, /COBOL paragraphs of this part:\nA\.\n {4}STOP RUN\.\n\nPython:$/);
});

// ======================= validador de partes =======================

test("validador de partes: solo funciones de la lista; ws, entrada o funciones ajenas son error", async (t) => {
  if (!(await havePython())) return t.skip("sin Python");
  const chunk = ["A", "B"];
  const ok = 'import sys\n"""doc"""\ndef A():\n    pass\n\ndef B():\n    pass\n';
  assert.deepStrictEqual((await validatePython(ok, { chunk })).issues, []);
  const bad = 'ws = {}\ndef A():\n    pass\ndef C():\n    pass\nA()\nif __name__ == "__main__":\n    A()\n';
  const r = await validatePython(bad, { chunk });
  assert.deepStrictEqual(r.issues.map((i) => [i.code, i.line]), [["CHUNK_TOPLEVEL", 1], ["CHUNK_EXTRA", 4], ["CHUNK_TOPLEVEL", 6], ["CHUNK_TOPLEVEL", 7], ["CHUNK_MISSING", 1]]);
  assert.match(r.issues.at(-1).message, /"B" is missing/);
  assert.deepStrictEqual((await validatePython("x = 1\n", {})).issues, []); // sin `chunk` no se comprueba
});

// ======================= traduccion por partes de punta a punta =======================

test("PARTES nivel 6 (forzado): un parrafo por parte, ws generado por el servidor y salida identica a GnuCOBOL", async (t) => {
  if (!(await havePython())) return t.skip("sin Python");
  const prompts = [];
  const r = await withEnv({ CHUNK_MODE: "always", CHUNK_TARGET_TOKENS: "1" }, () =>
    translateCOBOL(nivel6, "nivel6.cbl", deps(async (messages) => {
      const prompt = promptOf(messages);
      prompts.push(prompt);
      return { content: functionNamesOf(prompt).map((n) => FUNCS6[n]).join("\n\n\n"), model: "fake" };
    })));
  assert.strictEqual(prompts.length, 4); // MAIN-PARA, PROCESAR-PERIODO, MOSTRAR-LINEA, CIERRE
  assert.ok(prompts.every((p) => /PART \d of 4/.test(p)));
  assert.ok(r.code.startsWith(PY_RUNTIME_HEADER));
  assert.match(r.code, /\nws = \{\n {4}"PRESTAMO": \{/);          // lo escribio el servidor
  assert.match(r.code, /if __name__ == "__main__":\n {4}MAIN_PARA\(\)\n$/);
  assert.ok(r.warnings.some((w) => w.code === "CHUNKED" && w.level === "info"));
  assert.strictEqual(r.meta.chunks, 4);
  const run = await runPy(r.code);
  assert.strictEqual(run.stderr, "");
  assert.strictEqual(norm(run.stdout), norm(EXPECTED6));
});

test("PARTES programa grande (modo automatico con Groq): 430 lineas, salida identica a GnuCOBOL", async (t) => {
  if (!(await havePython())) return t.skip("sin Python");
  const prompts = [];
  const r = await withEnv({ PRIMARY_PROVIDER: "groq", CHUNK_MODE: undefined, CHUNK_TARGET_TOKENS: undefined }, () =>
    translateCOBOL(big, "grande.cbl", deps(async (messages) => {
      prompts.push(promptOf(messages));
      return { content: translateSynthetic(chunkTextOf(promptOf(messages))), model: "fake" };
    })));
  assert.strictEqual(prompts.length, 3);
  assert.strictEqual(r.meta.chunks, 3);
  // cada llamada lleva solo parte de la estructura de datos (no los 61 campos)
  assert.ok(prompts.every((p) => (p.match(/→ ws\["CAMPO\d+"\]/g) || []).length < 61));
  const run = await runPy(r.code);
  assert.strictEqual(run.stderr, "");
  assert.strictEqual(norm(run.stdout), norm(EXPECTED_BIG));
});

test("modo automatico: un programa chico sigue yendo en UNA sola llamada, con el prompt de siempre", async (t) => {
  if (!(await havePython())) return t.skip("sin Python");
  const prompts = [];
  const r = await withEnv({ PRIMARY_PROVIDER: "groq", CHUNK_MODE: undefined }, () =>
    translateCOBOL(nivel6, "nivel6.cbl", deps(async (messages) => { prompts.push(promptOf(messages)); return { content: GOOD6, model: "fake" }; })));
  assert.strictEqual(prompts.length, 1);
  assert.match(prompts[0], /### OUTPUT CONTRACT \(MANDATORY\)\nThe output must:/);
  assert.strictEqual(r.meta.chunks, undefined);
  assert.ok(!r.warnings.some((w) => w.code === "CHUNKED"));
  assert.strictEqual(norm((await runPy(r.code)).stdout), norm(EXPECTED6));
});

test("CHUNK_MODE=never y programas con SECTION: no se divide aunque no entre", async () => {
  let calls = 0;
  const counter = deps(async () => { calls++; return { content: "ws = {}\n\ndef MAIN_PARA():\n    pass\n\nif __name__ == \"__main__\":\n    MAIN_PARA()", model: "m" }; });
  await withEnv({ PRIMARY_PROVIDER: "groq", CHUNK_MODE: "never" }, () => translateCOBOL(big, "", counter));
  assert.strictEqual(calls, 1);
  calls = 0;
  const withSection = "       IDENTIFICATION DIVISION.\n       PROGRAM-ID. S.\n       PROCEDURE DIVISION.\n       MAIN-SEC SECTION.\n       P1.\n           DISPLAY \"A\".\n           STOP RUN.\n";
  await withEnv({ CHUNK_MODE: "always" }, () => translateCOBOL(withSection, "", counter));
  assert.strictEqual(calls, 1);
});

test("parte que no entra en el limite del proveedor: se divide en dos hasta que entra", async (t) => {
  if (!(await havePython())) return t.skip("sin Python");
  let calls = 0, splits = 0;
  const prompts = [];
  const r = await withEnv({ CHUNK_MODE: "always", CHUNK_TARGET_TOKENS: "100000" }, () =>
    translateCOBOL(big, "", deps(async (messages) => {
      calls++;
      prompts.push(promptOf(messages));
      const names = functionNamesOf(promptOf(messages));
      if (names.length > 6) { splits++; throw new ProviderError("too large for the free tier", { truncated: true }); }
      return { content: translateSynthetic(chunkTextOf(promptOf(messages))), model: "fake" };
    })));
  assert.ok(splits >= 3 && calls > splits);
  const [, lastIndex, lastTotal] = /PART (\d+) of (\d+)/.exec(prompts.at(-1));
  assert.strictEqual(lastIndex, lastTotal); // la numeración queda coherente tras las divisiones
  assert.strictEqual(norm((await runPy(r.code)).stdout), norm(EXPECTED_BIG));
});

test("parte con una sola funcion que no entra: error claro (no hay mas que dividir)", async () => {
  await assert.rejects(
    withEnv({ CHUNK_MODE: "always", CHUNK_TARGET_TOKENS: "1" }, () =>
      translateCOBOL(nivel6, "", deps(async () => { throw new ProviderError("too large", { truncated: true }); }))),
    (e) => e.truncated === true,
  );
});

test("parte mal formada: se reintenta con el detalle y el aviso lleva el nombre de los parrafos", async (t) => {
  if (!(await havePython())) return t.skip("sin Python");
  const seen = [];
  const r = await withEnv({ CHUNK_MODE: "always", CHUNK_TARGET_TOKENS: "1" }, () =>
    translateCOBOL(nivel6, "", deps(async (messages) => {
      seen.push(messages);
      const names = functionNamesOf(promptOf(messages));
      const good = names.map((n) => FUNCS6[n]).join("\n\n\n");
      // la primera vez que se pide CIERRE, el modelo redeclara ws y escribe un main (lo que no debe)
      if (names[0] === "CIERRE" && messages.length === 1) return { content: `ws = {}\n${good}\nif __name__ == "__main__":\n    CIERRE()`, model: "fake" };
      return { content: good, model: "fake" };
    })));
  const retry = seen.find((m) => m.length === 3);
  assert.ok(retry);
  assert.match(retry[2].content, /only function definitions are allowed at the top level/);
  const w = r.warnings.find((x) => x.code === "SYNTAX_RETRY");
  assert.match(w.message, /^CIERRE: /);
  assert.strictEqual(norm((await runPy(r.code)).stdout), norm(EXPECTED6));
});

test("parte que sigue sin traer sus funciones tras el reintento: error 422 que dice cual", async (t) => {
  if (!(await havePython())) return t.skip("sin Python");
  await assert.rejects(
    withEnv({ CHUNK_MODE: "always", CHUNK_TARGET_TOKENS: "1" }, () =>
      translateCOBOL(nivel6, "", deps(async (messages) => {
        const names = functionNamesOf(promptOf(messages));
        return { content: names[0] === "MOSTRAR_LINEA" ? "def OTRA():\n    pass" : names.map((n) => FUNCS6[n]).join("\n\n"), model: "fake" };
      }))),
    (e) => e instanceof TranslationError && e.status === 422 && /MOSTRAR-LINEA/.test(e.message) && /"MOSTRAR_LINEA" is missing/.test(e.details),
  );
});

test("mergeWarnings: un solo aviso por codigo, con el nivel mas alto y los mensajes unidos", () => {
  const merged = mergeWarnings([
    { level: "info", code: "SYNTAX_RETRY", message: "A: regenerated" },
    { level: "warning", code: "RETRY_FAILED", message: "B: failed" },
    { level: "info", code: "SYNTAX_RETRY", message: "C: regenerated" },
    { level: "info", code: "SYNTAX_RETRY", message: "A: regenerated" },
  ]);
  assert.deepStrictEqual(merged.map((w) => w.code), ["SYNTAX_RETRY", "RETRY_FAILED"]);
  assert.strictEqual(merged[0].message, "A: regenerated | C: regenerated");
});
