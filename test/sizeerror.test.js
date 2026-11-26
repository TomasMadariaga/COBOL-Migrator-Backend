const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");
const { PY_RUNTIME_HEADER } = require("../src/pythonRuntime");
const { validatePython } = require("../src/validatePython");

function findPython() {
  for (const cmd of [process.env.PYTHON_BIN, "python3", "python", "py"].filter(Boolean)) {
    try {
      const r = spawnSync(cmd, ["--version"], { encoding: "utf8" });
      if (r.status === 0 && /Python/.test(r.stdout + r.stderr)) return cmd;
    } catch { /* siguiente */ }
  }
  return null;
}
const PY = findPython();

function picParams(pic) {
  const expanded = pic.replace(/(.)\((\d+)\)/g, (_, c, n) => c.repeat(Number(n)));
  const [int = "", dec = ""] = expanded.replace("S", "").split("V");
  return { signed: pic.startsWith("S"), digits: int.length + dec.length, decimals: dec.length };
}

const cases = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures", "sizeerror_cases.json"), "utf8"))
  .map((c) => ({ ...c, ...picParams(c.pic) }));

// Aplica EXACTAMENTE el patrón que el prompt le pide al modelo para ON SIZE ERROR.
const SCRIPT = `${PY_RUNTIME_HEADER}
import json, sys
results = []
for c in json.loads(sys.stdin.read()):
    ws = {"T": Decimal(c["init"]), "A": Decimal(c["a"]), "B": Decimal(c["b"] or "0")}
    d, dec, s, r = c["digits"], c["decimals"], c["signed"], c["rounded"]
    try:
        if c["stmt"] == "compute":
            value = {"+": lambda: ws["A"] + ws["B"], "-": lambda: ws["A"] - ws["B"], "*": lambda: ws["A"] * ws["B"], "/": lambda: ws["A"] / ws["B"]}[c["op"]]()
        elif c["stmt"] == "add":
            value = ws["T"] + ws["A"]
        else:
            value = ws["T"] - ws["A"]
        size_error = not cobol_fits(value, digits=d, decimals=dec, signed=s, rounded=r)
    except ArithmeticError:
        size_error = True
    if not size_error:
        ws["T"] = cobol_store(value, digits=d, decimals=dec, signed=s, rounded=r)
    results.append({"status": "ERROR" if size_error else "OK", "target": cobol_display(ws["T"], d, dec, s)})
print(json.dumps(results))`;

test("ON SIZE ERROR: patron cobol_fits + cobol_store == GnuCOBOL (33 casos guardados)", { skip: !PY }, () => {
  const r = spawnSync(PY, ["-c", SCRIPT], { input: JSON.stringify(cases), encoding: "utf8" });
  assert.strictEqual(r.status, 0, r.stderr);
  const got = JSON.parse(r.stdout);
  const bad = cases
    .map((c, i) => ({ c, got: got[i] }))
    .filter((x) => x.got.status !== x.c.expected.status || x.got.target !== x.c.expected.target)
    .map((x) => `${x.c.stmt} ${x.c.a}${x.c.op ? " " + x.c.op + " " + x.c.b : ""} -> ${x.c.pic}${x.c.rounded ? " ROUNDED" : ""}: COBOL=${JSON.stringify(x.c.expected)} PY=${JSON.stringify(x.got)}`);
  assert.deepStrictEqual(bad, []);
  assert.ok(cases.some((c) => c.expected.status === "ERROR") && cases.some((c) => c.expected.status === "OK"));
});

test("cobol_fits: valores gigantes no revientan, devuelven False", { skip: !PY }, () => {
  const r = spawnSync(PY, ["-c", `${PY_RUNTIME_HEADER}\nprint(cobol_fits(Decimal(10) ** 80, 3), cobol_fits(Decimal("12.5"), 3, 1), cobol_fits(-5, 3, 0, False))`], { encoding: "utf8" });
  assert.strictEqual(r.stdout.trim(), "False True True");
});

test("validador: cobol_fits / cobol_edit usados como sentencia (resultado descartado) son error", async (t) => {
  if (!(await validatePython("x = 1")).checked) return t.skip("sin Python");
  const code = 'value = 5\ncobol_fits(value, digits=3)\ncobol_edit(value, "ZZ9")\nok = cobol_fits(value, digits=3)\n';
  const r = await validatePython(code);
  assert.deepStrictEqual(r.issues.map((i) => [i.code, i.line]), [["DISCARDED_RESULT", 2], ["DISCARDED_RESULT", 3]]);
});
