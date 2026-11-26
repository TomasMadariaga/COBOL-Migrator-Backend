const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { runVerification, compareOutputs, summarize, discoverPrograms, parseArgs, stripAnsi } = require("../scripts/verify");
const { findPython } = require("../src/validatePython");
const { PY_RUNTIME_HEADER } = require("../src/pythonRuntime");
const { ProviderError } = require("../src/controllers/aiProviders");

const fx = (n) => path.join(__dirname, "fixtures", n);

test("compareOutputs: ignora CRLF y saltos finales, pero no espacios ni diferencias reales", () => {
  assert.ok(compareOutputs("a\nb\n", "a\r\nb").equal);
  assert.ok(!compareOutputs("a  \nb", "a\nb").equal);
  const r = compareOutputs("uno\ndos\ntres", "uno\nDOS");
  assert.deepStrictEqual(r.diffs.map((d) => d.line), [2, 3]);
  assert.strictEqual(r.diffs[1].actual, "(sin línea)");
});

test("parseArgs y descubrimiento de programas con su archivo esperado", () => {
  const o = parseArgs(["--only", "nivel2", "--runs", "3", "--delay", "0"]);
  assert.deepStrictEqual([o.only, o.runs, o.delaySeconds], ["nivel2", 3, 0]);
  assert.throws(() => parseArgs(["--nada"]), /Opción desconocida/);
  const programs = discoverPrograms(path.join(__dirname, "programs"));
  assert.strictEqual(programs.length, 6);
  assert.ok(programs.every((p) => p.expectedFile), "todos los programas deben tener su salida esperada");
});

test("runVerification: PASS, FAIL con diferencia, ERROR de proveedor y reintento ante fallo temporal", async (t) => {
  const python = await findPython();
  if (!python) return t.skip("sin Python");

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "verify-"));
  fs.mkdirSync(path.join(dir, "esperado"));
  fs.copyFileSync(fx("nivel6_prestamo.cbl"), path.join(dir, "nivel6_prestamo.cbl"));
  fs.copyFileSync(fx("nivel6.expected.txt"), path.join(dir, "esperado", "nivel6.txt"));
  for (const n of ["nivel0_suma", "nivel8_rota", "nivel9_lenta"]) fs.copyFileSync(fx("suma.cbl"), path.join(dir, `${n}.cbl`));
  for (const n of ["nivel0", "nivel8", "nivel9"]) fs.writeFileSync(path.join(dir, "esperado", `${n}.txt`), "RESULT: 030\n");

  const good = PY_RUNTIME_HEADER + "\n\n\n" + fs.readFileSync(fx("nivel6_prestamo.translated.py"), "utf8");
  const sumOk = 'print("RESULT: 030")';
  let slowCalls = 0;
  const translate = async (cobol, filename) => {
    if (filename.startsWith("nivel6")) return { code: good, model: "fake", warnings: [{ level: "warning", code: "EDITED_PIC" }, { level: "info", code: "X" }] };
    if (filename.startsWith("nivel0")) return { code: 'print("RESULT: ")', model: "fake", warnings: [] };
    if (filename.startsWith("nivel8")) throw new ProviderError("demasiado grande", { truncated: true });
    slowCalls++;
    if (slowCalls === 1) throw new ProviderError("429", { transient: true });
    return { code: sumOk, model: "fake", warnings: [] };
  };

  const logs = [];
  const results = await runVerification({ dir, translate, python, outDir: path.join(dir, "out"), retryWaitMs: 0, log: (l) => logs.push(l) });
  const by = Object.fromEntries(results.map((r) => [r.name, r]));

  assert.strictEqual(by.nivel6_prestamo.status, "PASS");
  assert.deepStrictEqual(by.nivel6_prestamo.warnings, ["EDITED_PIC"]); // los 'info' no se cuentan
  assert.strictEqual(by.nivel0_suma.status, "FAIL");
  assert.deepStrictEqual(by.nivel0_suma.diffs[0], { line: 1, expected: "RESULT: 030", actual: "RESULT: " });
  assert.strictEqual(by.nivel8_rota.status, "ERROR");
  assert.match(by.nivel8_rota.detail, /demasiado grande/);
  assert.strictEqual(by.nivel9_lenta.status, "PASS");
  assert.strictEqual(slowCalls, 2);
  assert.ok(logs.some((l) => /reintento 1\/3/.test(l)));
  assert.ok(fs.existsSync(path.join(dir, "out", "nivel6_prestamo.run1.py")));

  const s = summarize(results);
  assert.deepStrictEqual([s.passed, s.total, s.failed], [2, 4, true]);
});

test("runVerification: un programa que se detiene con NotImplementedError cuenta como FAIL con el motivo", async (t) => {
  const python = await findPython();
  if (!python) return t.skip("sin Python");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "verify-"));
  fs.mkdirSync(path.join(dir, "esperado"));
  fs.copyFileSync(fx("suma.cbl"), path.join(dir, "nivel1_suma.cbl"));
  fs.writeFileSync(path.join(dir, "esperado", "nivel1.txt"), "RESULT: 030\n");
  const [r] = await runVerification({
    dir, python, outDir: path.join(dir, "out"), log: () => {},
    translate: async () => ({ code: 'print("RESULT: 030")\nraise NotImplementedError("MOVE to edited PIC fields (X)")', model: "m", warnings: [] }),
  });
  assert.strictEqual(r.status, "FAIL");
  assert.match(r.detail, /NotImplementedError: MOVE to edited PIC fields \(X\)/);
});

test("runVerification: programa sin archivo esperado es ERROR, no PASS", async (t) => {
  const python = await findPython();
  if (!python) return t.skip("sin Python");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "verify-"));
  fs.copyFileSync(fx("suma.cbl"), path.join(dir, "solo.cbl"));
  const [r] = await runVerification({ dir, python, outDir: path.join(dir, "out"), log: () => {}, translate: async () => ({ code: "", warnings: [] }) });
  assert.strictEqual(r.status, "ERROR");
  assert.match(r.detail, /falta el archivo/);
});

test("stripAnsi: quita los codigos de color de los errores de Python 3.13+", () => {
  assert.strictEqual(stripAnsi("\x1b[1;35mNotImplementedError\x1b[0m: \x1b[35mmotivo\x1b[0m"), "NotImplementedError: motivo");
  assert.strictEqual(stripAnsi("sin color"), "sin color");
});

test("runVerification: el motivo del error sale limpio aunque Python escriba su traceback en color", async (t) => {
  const python = await findPython();
  if (!python) return t.skip("sin Python");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "verify-"));
  fs.mkdirSync(path.join(dir, "esperado"));
  fs.copyFileSync(fx("suma.cbl"), path.join(dir, "nivel1_suma.cbl"));
  fs.writeFileSync(path.join(dir, "esperado", "nivel1.txt"), "RESULT: 030\n");
  // Simula la salida coloreada de Python 3.13+ escribiendo los codigos ANSI a mano (sirve con cualquier version).
  const code = 'import sys\nprint("RESULT: 030")\nsys.stderr.write("\\x1b[1;35mNotImplementedError\\x1b[0m: \\x1b[35mMOVE to edited PIC fields (X)\\x1b[0m\\n")\nsys.exit(1)';
  const [r] = await runVerification({ dir, python, outDir: path.join(dir, "out"), log: () => {}, translate: async () => ({ code, model: "m", warnings: [] }) });
  assert.strictEqual(r.status, "FAIL");
  assert.strictEqual(r.detail, "el Python terminó con error: NotImplementedError: MOVE to edited PIC fields (X)");
});
