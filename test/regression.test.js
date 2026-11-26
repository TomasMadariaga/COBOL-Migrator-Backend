const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");
const { buildCobolContext } = require("../src/cobolParser");
const { validatePython, stripPythonComments, findPython } = require("../src/validatePython");
const { translateCOBOL } = require("../src/controllers/translate.controller");
const { generatePrompt } = require("../src/controllers/promptBuilder");
const { PY_RUNTIME_HEADER } = require("../src/pythonRuntime");

const program = (name) => fs.readFileSync(path.join(__dirname, "programs", name), "utf8");
const nivel2 = program("nivel2_descuentos.cbl");
const nivel6 = program("nivel6_prestamo.cbl");

// Lo que generó el modelo para "ADD 10 TO CONTADOR" (sin ON SIZE ERROR): dejaba el campo en 95 en vez de 05.
const BUGGY = `ws = {"CONTADOR": cobol_store(Decimal("95"), digits=2, decimals=0, signed=False)}

def MAIN_PROGRAM():
    # ADD 10 TO CONTADOR
    try:
        value = ws["CONTADOR"] + Decimal("10")
        size_error = not cobol_fits(value, digits=2, decimals=0, signed=False, rounded=False)
    except ArithmeticError:
        size_error = True
    if not size_error:
        ws["CONTADOR"] = cobol_store(value, digits=2, decimals=0, signed=False, rounded=False)
    print("CONTADOR: ", cobol_display(ws["CONTADOR"], digits=2, decimals=0, signed=False), sep="")

if __name__ == "__main__":
    MAIN_PROGRAM()`;
const FIXED = `ws = {"CONTADOR": cobol_store(Decimal("95"), digits=2, decimals=0, signed=False)}

def MAIN_PROGRAM():
    ws["CONTADOR"] = cobol_store(ws["CONTADOR"] + Decimal("10"), digits=2, decimals=0, signed=False, rounded=False)
    print("CONTADOR: ", cobol_display(ws["CONTADOR"], digits=2, decimals=0, signed=False), sep="")

if __name__ == "__main__":
    MAIN_PROGRAM()`;

test("parser: cuenta las clausulas ON SIZE ERROR del COBOL", () => {
  assert.strictEqual(buildCobolContext(nivel2).sizeErrorClauses, 0);
  assert.strictEqual(buildCobolContext(nivel6).sizeErrorClauses, 2); // ON SIZE ERROR + NOT ON SIZE ERROR
  const literal = nivel2.replace('"CLIENTE:   ["', '"ON SIZE ERROR"');
  assert.strictEqual(buildCobolContext(literal).sizeErrorClauses, 0); // un literal no cuenta
});

test("prompt: el caso normal (sin ON SIZE ERROR) va ANTES que el patron de cobol_fits", () => {
  const prompt = generatePrompt("", "", "X");
  const normal = prompt.indexOf("WITHOUT an ON SIZE ERROR");
  const pattern = prompt.indexOf("ONLY a statement that literally contains");
  assert.ok(normal > -1 && pattern > normal);
  assert.match(prompt, /95 \+ 10 in a 2-digit field becomes 05/);
});

test("validador: cobol_fits sin ON SIZE ERROR en el COBOL es error; con la clausula, no", async (t) => {
  if (!(await validatePython("x = 1")).checked) return t.skip("sin Python");
  const bad = await validatePython(BUGGY, { sizeErrors: 0 });
  assert.deepStrictEqual(bad.issues.map((i) => [i.severity, i.code, i.line]), [["error", "UNNEEDED_SIZE_ERROR", 7]]);
  assert.match(bad.issues[0].message, /0 ON SIZE ERROR clause/);
  assert.deepStrictEqual((await validatePython(BUGGY, { sizeErrors: 1 })).issues, []);
  assert.deepStrictEqual((await validatePython(BUGGY, { sizeErrors: null })).issues, []);
  assert.deepStrictEqual((await validatePython(BUGGY, {})).issues, []);
});

test("REGRESION nivel 2: el patron mal aplicado se corrige solo y el campo queda en 05", async (t) => {
  if (!(await validatePython("x = 1")).checked) return t.skip("sin Python");
  const messages = [];
  const r = await translateCOBOL(nivel2, "nivel2_descuentos.cbl", {
    callPrimary: async (m) => { messages.push(m); return { content: messages.length === 1 ? BUGGY : FIXED, model: "m" }; },
    callFallback: async () => { throw new Error("no"); },
    fallbackEnabled: () => false,
    validatePython,
    stripComments: stripPythonComments,
  });
  assert.strictEqual(messages.length, 2);
  assert.match(messages[1][2].content, /line 7: cobol_fits is used here but the COBOL source has only 0 ON SIZE ERROR/);
  assert.ok(!r.code.slice(PY_RUNTIME_HEADER.length).includes("cobol_fits"));
  const py = await findPython();
  const run = spawnSync(py, ["-c", r.code], { encoding: "utf8" });
  assert.strictEqual(run.stdout.trim(), "CONTADOR: 05");
});

test("comentarios: se quitan los del modelo pero no los '#' de los strings ni los docstrings", async (t) => {
  if (!(await findPython())) return t.skip("sin Python");
  const code = '"""docstring # intacto"""\n# comentario de linea\nx = "a # no es comentario"  # comentario en linea\ny = 1\n    # sangrado\nprint(x, y)';
  const out = await stripPythonComments(code);
  assert.strictEqual(out, '"""docstring # intacto"""\nx = "a # no es comentario"\ny = 1\nprint(x, y)');
  assert.strictEqual(await stripPythonComments("def f(:\n  # roto"), "def f(:\n  # roto"); // si no se puede tokenizar, queda igual
});

test("comentarios: la cabecera del runtime no se toca y el resultado final no trae comentarios del modelo", async (t) => {
  if (!(await findPython())) return t.skip("sin Python");
  const r = await translateCOBOL(nivel2, "", {
    callPrimary: async () => ({ content: FIXED.replace("def MAIN_PROGRAM():", "# traduccion\ndef MAIN_PROGRAM():  # entrada"), model: "m" }),
    callFallback: async () => { throw new Error("no"); },
    fallbackEnabled: () => false,
    validatePython,
    stripComments: stripPythonComments,
  });
  assert.ok(r.code.startsWith(PY_RUNTIME_HEADER));
  assert.ok(!r.code.includes("# traduccion") && !r.code.includes("# entrada"));
});
