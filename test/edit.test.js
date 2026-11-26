const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");
const { PY_RUNTIME_HEADER } = require("../src/pythonRuntime");
const { isEditPicSupported } = require("../src/cobolParser/parsePic");
const { buildCobolContext } = require("../src/cobolParser");
const { validatePython } = require("../src/validatePython");
const { translateCOBOL } = require("../src/controllers/translate.controller");

const fixture = (name) => path.join(__dirname, "fixtures", name);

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
const runPython = (code, input = "") => spawnSync(PY, ["-c", code], { input, encoding: "utf8" });

const cases = JSON.parse(fs.readFileSync(fixture("edit_cases.json"), "utf8"));

test("cobol_edit == GnuCOBOL (salidas reales guardadas en edit_cases.json)", { skip: !PY }, () => {
  const script = `${PY_RUNTIME_HEADER}
import json, sys
out = []
for c in json.loads(sys.stdin.read()):
    try:
        out.append(cobol_edit(Decimal(c["value"]), c["pic"]))
    except NotImplementedError:
        out.append("NotImplementedError")
print(json.dumps(out))`;
  const r = runPython(script, JSON.stringify(cases));
  assert.strictEqual(r.status, 0, r.stderr);
  const got = JSON.parse(r.stdout);
  const bad = cases
    .map((c, i) => ({ c, got: got[i] }))
    .filter((x) => x.got !== x.c.expected)
    .map((x) => `${x.c.pic} ${x.c.value}: COBOL=[${x.c.expected}] PY=[${x.got}]`);
  assert.deepStrictEqual(bad, []);
  assert.ok(cases.length >= 70);
});

test("isEditPicSupported coincide con lo que cobol_edit acepta de verdad", { skip: !PY }, () => {
  const pics = [
    "ZZ,ZZ9.99", "ZZZ9", "9(5).99", "$ZZ,ZZ9.99", "$$,$$9.99", "---,--9.99", "+++,++9.99", "ZZ9.99-", "ZZ9.99+",
    "ZZ9.99CR", "ZZ9.99DB", "-ZZ9.99", "+ZZ9.99", "**,**9.99", "99/99/9999", "999B999", "9(3)0", "ZZ9V99", "$(4)9", "-(5)9.99",
    "$$$,$$9.99-", "-ZZ9.99-", "---9.99-", "ZZZ.ZZ", "Z*9", "$$Z9", "99.99.99", "XXBXX", "9P9", "ZZ9.99CR+",
  ];
  const script = `${PY_RUNTIME_HEADER}
import json, sys
out = []
for p in json.loads(sys.stdin.read()):
    try:
        cobol_edit(Decimal("0"), p)
        out.append(True)
    except NotImplementedError:
        out.append(False)
    except Exception:
        out.append("error")
print(json.dumps(out))`;
  const r = runPython(script, JSON.stringify(pics));
  assert.strictEqual(r.status, 0, r.stderr);
  const python = JSON.parse(r.stdout);
  const disagree = pics.filter((p, i) => python[i] !== isEditPicSupported(p)).map((p) => `${p}: JS=${isEditPicSupported(p)} PY=${python[pics.indexOf(p)]}`);
  assert.deepStrictEqual(disagree, []);
});

test("nivel 6 completo (traduccion tipo modelo + runtime) == salida de GnuCOBOL", { skip: !PY }, () => {
  const program = PY_RUNTIME_HEADER + "\n\n\n" + fs.readFileSync(fixture("nivel6_prestamo.translated.py"), "utf8");
  const r = runPython(program);
  assert.strictEqual(r.status, 0, r.stderr);
  assert.strictEqual(r.stdout.replace(/\r/g, ""), fs.readFileSync(fixture("nivel6.expected.txt"), "utf8").replace(/\r/g, ""));
});

const nivel6 = fs.readFileSync(fixture("nivel6_prestamo.cbl"), "utf8");

test("parser: campos editados con valor inicial editado, PIC exacto y sin aviso al usuario", () => {
  const r = buildCobolContext(nivel6);
  assert.match(r.context, /PAGO-ED[^\n]*cobol_edit\(<value>, "ZZ,ZZ9\.99"\)/);
  assert.match(r.context, /init=cobol_edit\(Decimal\("0"\), "ZZ,ZZ9\.99"\)/);
  assert.deepStrictEqual(r.editSpecs, { SALDO_ED: "ZZ,ZZ9.99", INTERES_ED: "ZZ,ZZ9.99", PAGO_ED: "ZZ,ZZ9.99" });
  assert.ok(!r.warnings.some((w) => w.level === "warning" && w.code === "EDITED_PIC"));
  assert.ok(r.warnings.some((w) => w.code === "EDITED_PIC_OK" && w.level === "info"));
});

test("parser: un PIC editado no soportado se avisa y el modelo debe frenarse", () => {
  const src = nivel6.replaceAll("PIC ZZ,ZZ9.99.", "PIC ZZZ.ZZ.");
  const r = buildCobolContext(src);
  assert.ok(r.warnings.some((w) => w.code === "EDITED_PIC" && w.level === "warning"));
  assert.match(r.context, /does not support: for any MOVE into it emit raise NotImplementedError/);
  assert.ok(Object.keys(r.editSpecs).length === 0);
});

test("validador: MOVE a campo editado sin cobol_edit, o con otro PIC, es error", async (t) => {
  if (!(await validatePython("x = 1")).checked) return t.skip("sin Python");
  const editSpecs = { PAGO_ED: "ZZ,ZZ9.99" };
  const bad = 'ws = {}\nws["PAGO_ED"] = ws["PAGO_REAL"]\nws["PAGO_ED"] = cobol_edit(ws["X"], "ZZZ9")\nws["PAGO_ED"] = cobol_edit(ws["X"], "zz,zz9.99")\n';
  const r = await validatePython(bad, { editSpecs });
  assert.deepStrictEqual(r.issues.map((i) => [i.code, i.line]), [["EDITED_MOVE", 2], ["EDITED_PIC_MISMATCH", 3]]);
  const good = 'ws = {"PAGO_ED": cobol_edit(Decimal("0"), "ZZ,ZZ9.99")}\nws["PAGO_ED"] = cobol_edit(ws["PAGO_REAL"], "ZZ,ZZ9.99")\n';
  assert.deepStrictEqual((await validatePython(good, { editSpecs })).issues, []);
});

test("controlador: NotImplementedError del modelo se convierte en aviso NOT_TRANSLATED con el motivo", async () => {
  const model = 'ws = {}\n\ndef MAIN_PARA():\n    raise NotImplementedError("MOVE to edited PIC fields (PAGO-ED)")\n    raise NotImplementedError(\'REDEFINES of A\')\n\nif __name__ == "__main__":\n    MAIN_PARA()';
  const r = await translateCOBOL(nivel6, "", {
    callPrimary: async () => ({ content: model, model: "m" }),
    callFallback: async () => { throw new Error("no"); },
    fallbackEnabled: () => false,
    validatePython: async () => ({ ok: true, checked: true, issues: [] }),
  });
  const w = r.warnings.find((x) => x.code === "NOT_TRANSLATED");
  assert.ok(w, JSON.stringify(r.warnings));
  assert.match(w.message, /MOVE to edited PIC fields \(PAGO-ED\); REDEFINES of A/);
});
