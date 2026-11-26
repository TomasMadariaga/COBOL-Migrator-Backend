const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const { isValidCOBOL, validateCOBOL } = require("../src/isValidCobol");
const { cleanPythonCode } = require("../src/cleanCode");
const { validatePython } = require("../src/validatePython");

const payroll = fs.readFileSync(path.join(__dirname, "fixtures", "payroll.cbl"), "utf8");

test("isValidCOBOL: acepta COBOL real", () => {
  assert.ok(isValidCOBOL(payroll));
});

test("isValidCOBOL: rechaza texto en ingles, JS y Python", () => {
  assert.ok(!isValidCOBOL("If you read the file and add the numbers, open the door. Then write it down."));
  assert.ok(!isValidCOBOL("const x = 1;\nconsole.log(x);"));
  assert.ok(!isValidCOBOL("def main():\n    print('hola')\n"));
  assert.ok(!isValidCOBOL(""));
  assert.ok(!isValidCOBOL(null));
});

test("isValidCOBOL: un fragmento de verbos en mayusculas es valido", () => {
  assert.ok(isValidCOBOL('    MOVE 1 TO A.\n    ADD A TO B.\n    DISPLAY B.\n'));
});

test("validateCOBOL: estructura sin PROCEDURE DIVISION se rechaza con motivo", () => {
  const r = validateCOBOL("IDENTIFICATION DIVISION.\nPROGRAM-ID. X.\n");
  assert.strictEqual(r.valid, false);
  assert.match(r.reason, /PROCEDURE DIVISION/);
});

test("cleanPythonCode: quita fences y <think> pero conserva comentarios y strings", () => {
  const raw = '<think>pensando</think>Aqui va:\n```python\nx = """texto\n# no es comentario\n"""\n# comentario real\nprint(x)\n```\nListo.';
  const out = cleanPythonCode(raw);
  assert.ok(out.includes('"""texto'));
  assert.ok(out.includes("# no es comentario"));
  assert.ok(out.includes("# comentario real"));
  assert.ok(!out.includes("pensando") && !out.includes("Listo"));
});

test("cleanPythonCode: bloque sin cerrar (respuesta cortada)", () => {
  assert.strictEqual(cleanPythonCode("```python\nx = 1"), "x = 1");
});

test("validatePython: detecta errores de sintaxis", async () => {
  const good = await validatePython("x = 1\n");
  if (!good.checked) return; // sin Python en la maquina
  assert.strictEqual(good.ok, true);
  const bad = await validatePython("def f(:\n  pass");
  assert.strictEqual(bad.ok, false);
  assert.match(bad.error, /line 1/);
});

// ---- Comprobaciones semánticas del runtime (caso real: DISPLAY que descartaba el valor) ----
const needsPython = async (t) => (await validatePython("x = 1")).checked ? false : "sin Python";

test("validatePython: cobol_display() usado como sentencia se marca como error", async (t) => {
  if (await needsPython()) return t.skip();
  const code = 'ws = {"RESULT": 1}\ndef M():\n    print("RESULT: ", end="")\n    cobol_display(ws["RESULT"], digits=3)\n';
  const r = await validatePython(code, { numericFields: ["RESULT"] });
  assert.strictEqual(r.ok, true);
  assert.deepStrictEqual(r.issues.map((i) => [i.severity, i.code, i.line]), [["error", "DISCARDED_RESULT", 4]]);
});

test("validatePython: print() de un campo numerico sin cobol_display es error", async (t) => {
  if (await needsPython()) return t.skip();
  const code = 'ws = {"G": {"TOTAL": 1}, "T": [1]}\nprint(ws["G"]["TOTAL"])\nprint(ws["T"][0])\n';
  const r = await validatePython(code, { numericFields: ["TOTAL", "T"] });
  assert.deepStrictEqual(r.issues.map((i) => i.code), ["RAW_NUMERIC_PRINT", "RAW_NUMERIC_PRINT"]);
});

test("validatePython: la forma correcta no genera problemas; += en ws es solo aviso", async (t) => {
  if (await needsPython()) return t.skip();
  const good = 'ws = {"RESULT": 1, "NAME": "X"}\nprint("RESULT: ", cobol_display(ws["RESULT"], digits=3), ws["NAME"], sep="")\n';
  assert.deepStrictEqual((await validatePython(good, { numericFields: ["RESULT"] })).issues, []);
  const aug = (await validatePython('ws = {"C": 1}\nws["C"] += 1\n', { numericFields: ["C"] })).issues;
  assert.deepStrictEqual(aug.map((i) => [i.severity, i.code]), [["warning", "AUG_ASSIGN"]]);
});
