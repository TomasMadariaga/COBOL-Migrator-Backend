const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");
const { buildCobolContext } = require("../src/cobolParser");
const { validatePython, stripPythonComments, findPython } = require("../src/validatePython");
const { translateCOBOL } = require("../src/controllers/translate.controller");
const { generatePrompt } = require("../src/controllers/promptBuilder");
const { PY_RUNTIME_HEADER } = require("../src/pythonRuntime");
const { parseArgs, resolveOutDir, runVerification } = require("../scripts/verify");

const read = (...p) => fs.readFileSync(path.join(__dirname, ...p), "utf8");
const nivel6 = read("programs", "nivel6_prestamo.cbl");
const GOOD6 = read("fixtures", "nivel6_prestamo.translated.py");
const BAD6 = GOOD6.replace('if ws["ESTADO"] == cobol_alpha("LIQUIDADO", 10):', 'if ws["ESTADO"] == "LIQUIDADO":');

const SMALL = `       IDENTIFICATION DIVISION.
       PROGRAM-ID. T.
       DATA DIVISION.
       WORKING-STORAGE SECTION.
       01 CODIGO PIC 9 VALUE 1.
          88 ES-UNO VALUE 1.
          88 ES-OTRO VALUE 2 3.
       01 NOMBRE PIC X(5) VALUE "ANA".
          88 VACIO VALUE SPACES.
       PROCEDURE DIVISION.
       MAIN-PARA.
           STOP RUN.
`;

test("contexto: el nivel 88 de un campo alfanumerico muestra el valor RELLENADO", () => {
  const ctx = buildCobolContext(nivel6).context;
  assert.match(ctx, /88 LIQUIDADO: true when ESTADO is cobol_alpha\("LIQUIDADO", 10\)/);
  assert.match(ctx, /compare against the padded value, never a bare literal/);
  assert.ok(!/equals "LIQUIDADO"/.test(ctx));
});

test("contexto: 88 de campos numericos con Decimal y figurativas SPACES rellenadas", () => {
  const ctx = buildCobolContext(SMALL).context;
  assert.match(ctx, /88 ES-UNO: true when CODIGO equals Decimal\("1"\)/);
  assert.match(ctx, /88 ES-OTRO: true when CODIGO equals Decimal\("2"\) or Decimal\("3"\)/);
  assert.match(ctx, /88 VACIO: true when NOMBRE is " " \* 5/);
});

test("parser: alphaSpecs con la longitud de los campos alfanumericos", () => {
  assert.deepStrictEqual(buildCobolContext(nivel6).alphaSpecs, { ESTADO: 10 });
  assert.deepStrictEqual(buildCobolContext(read("programs", "nivel5_nomina.cbl")).alphaSpecs, { EMP_NOMBRE: 8, EMP_TIPO: 1 });
  const same = SMALL.replace("01 NOMBRE PIC X(5) VALUE \"ANA\".", "01 CODIGO2 PIC X(5).\n       01 NOMBRE PIC 9(3).").replace("88 VACIO VALUE SPACES.", "");
  assert.ok(!("NOMBRE" in buildCobolContext(same).alphaSpecs));
});

test("prompt: incluye la regla de comparar campos alfanumericos contra el valor rellenado", () => {
  const prompt = generatePrompt("", "", "X");
  assert.match(prompt, /NEVER against a bare literal/);
  assert.match(prompt, /ws\["ESTADO"\] == cobol_alpha\("LIQUIDADO", 10\)/);
});

test("validador: comparar un campo alfanumerico con un literal de otra longitud es error", async (t) => {
  if (!(await validatePython("x = 1")).checked) return t.skip("sin Python");
  const alphaSpecs = { ESTADO: 10, TIPO: 1, TABLA: 3 };
  const bad = [
    'if ws["ESTADO"] == "LIQUIDADO":\n    pass',                 // el caso real reportado
    'if ws["ESTADO"] != "LIQUIDADO":\n    pass',
    'if "LIQUIDADO" == ws["ESTADO"]:\n    pass',
    'if ws["TIPO"] in ("F", "TT"):\n    pass',
    'if ws["TABLA"][i - 1] == "AB":\n    pass',
  ];
  for (const code of bad) {
    const r = await validatePython(`i = 1\n${code}\n`, { alphaSpecs });
    assert.deepStrictEqual(r.issues.map((x) => [x.code, x.line]), [["ALPHA_COMPARE", 2]], code);
  }
  const r = await validatePython('i = 1\nif ws["ESTADO"] == "LIQUIDADO":\n    pass\n', { alphaSpecs });
  assert.match(r.issues[0].message, /field "ESTADO" \(length 10\) with the literal "LIQUIDADO" \(length 9\).*cobol_alpha\("LIQUIDADO", 10\)/);
});

test("validador: las comparaciones correctas no generan problemas", async (t) => {
  if (!(await validatePython("x = 1")).checked) return t.skip("sin Python");
  const alphaSpecs = { ESTADO: 10, TIPO: 1 };
  const ok = [
    'if ws["ESTADO"] == cobol_alpha("LIQUIDADO", 10):\n    pass',
    'if ws["ESTADO"] == "LIQUIDADO ":\n    pass',                   // ya rellenado: 10 caracteres
    'if ws["ESTADO"].strip() == "LIQUIDADO":\n    pass',
    'if ws["TIPO"] == "F":\n    pass',                              // campo de 1 caracter
    'if ws["TIPO"] in ("F", "T"):\n    pass',
    'if ws["OTRO"] == "XYZ":\n    pass',                            // campo que no es alfanumerico conocido
    'if ws["CONTADOR"] == 5:\n    pass',
  ];
  for (const code of ok) assert.deepStrictEqual((await validatePython(`i = 1\n${code}\n`, { alphaSpecs })).issues, [], code);
  assert.deepStrictEqual((await validatePython('if ws["ESTADO"] == "LIQUIDADO":\n    pass\n', {})).issues, []); // sin especificaciones, no se comprueba
});

test("REGRESION nivel 6: la comparacion sin rellenar se corrige sola y la salida es identica a GnuCOBOL", async (t) => {
  if (!(await validatePython("x = 1")).checked) return t.skip("sin Python");
  const messages = [];
  const r = await translateCOBOL(nivel6, "nivel6_prestamo.cbl", {
    callPrimary: async (m) => { messages.push(m); return { content: messages.length === 1 ? BAD6 : GOOD6, model: "m" }; },
    callFallback: async () => { throw new Error("no"); },
    fallbackEnabled: () => false,
    validatePython,
    stripComments: stripPythonComments,
  });
  assert.strictEqual(messages.length, 2);
  assert.match(messages[1][2].content, /comparing the alphanumeric field "ESTADO" \(length 10\)/);
  assert.match(messages[1][2].content, /cobol_alpha\("LIQUIDADO", 10\)/);
  assert.ok(!r.warnings.some((w) => w.code === "ALPHA_COMPARE"));

  const run = spawnSync(await findPython(), ["-c", r.code], { encoding: "utf8" });
  assert.strictEqual(run.stdout.replace(/\r/g, "").trimEnd(), read("fixtures", "nivel6.expected.txt").replace(/\r/g, "").trimEnd());
  assert.ok(run.stdout.includes("PRESTAMO LIQUIDADO EN 06 PERIODOS"));
  assert.ok(r.code.startsWith(PY_RUNTIME_HEADER));
});

test("REGRESION nivel 6: si el modelo no lo corrige tras el reintento, se entrega con aviso ALPHA_COMPARE", async (t) => {
  if (!(await validatePython("x = 1")).checked) return t.skip("sin Python");
  const r = await translateCOBOL(nivel6, "", {
    callPrimary: async () => ({ content: BAD6, model: "m" }),
    callFallback: async () => { throw new Error("no"); },
    fallbackEnabled: () => false,
    validatePython,
  });
  const w = r.warnings.find((x) => x.code === "ALPHA_COMPARE");
  assert.ok(w && /Line/.test(w.message), JSON.stringify(r.warnings));
});

test("verify: --delay por defecto 45 s y carpeta con fecha por corrida", () => {
  const o = parseArgs([]);
  assert.strictEqual(o.delaySeconds, 45);
  assert.strictEqual(o.outGiven, false);
  assert.strictEqual(resolveOutDir({ out: path.join("x", "verify-output"), outGiven: false }, new Date(2026, 10, 15, 14, 30, 5)), path.join("x", "verify-output", "2026-11-15_143005"));
  assert.strictEqual(resolveOutDir(parseArgs(["--out", "mi-carpeta"])), path.resolve("mi-carpeta"));
});

test("verify: guarda resultados.json con el detalle de cada traduccion", async (t) => {
  const python = await findPython();
  if (!python) return t.skip("sin Python");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "verify-"));
  fs.mkdirSync(path.join(dir, "esperado"));
  fs.copyFileSync(path.join(__dirname, "fixtures", "suma.cbl"), path.join(dir, "nivel1_suma.cbl"));
  fs.writeFileSync(path.join(dir, "esperado", "nivel1.txt"), "RESULT: 030\n");
  const outDir = path.join(dir, "out");
  await runVerification({ dir, python, outDir, log: () => {}, translate: async () => ({ code: 'print("RESULT: ")', model: "m", warnings: [] }) });
  const saved = JSON.parse(fs.readFileSync(path.join(outDir, "resultados.json"), "utf8"));
  assert.strictEqual(saved.length, 1);
  assert.strictEqual(saved[0].status, "FAIL");
  assert.strictEqual(saved[0].diffs[0].expected, "RESULT: 030");
});
