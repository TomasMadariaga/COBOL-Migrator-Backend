// Compara el runtime de Python (cobol_store / cobol_display) con GnuCOBOL real.
// Se omite automaticamente si no hay `cobc` o `python3` instalados.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");
const { PY_RUNTIME_HEADER } = require("../src/pythonRuntime");

const has = (cmd, args) => { try { return spawnSync(cmd, args, { stdio: "ignore" }).status === 0; } catch { return false; } };
const COBC = has("cobc", ["--version"]);
const PY = has("python3", ["--version"]) ? "python3" : null;

// [a, op, b, PIC, rounded]
const CASES = [
  ["12345", null, null, "9(3)", false],        // desborde: se pierden los digitos altos
  ["3.678", null, null, "99V99", false],       // truncado
  ["3.675", null, null, "99V99", true],        // redondeo
  ["-7", "/", "2", "S9(3)", false],            // truncado hacia cero
  ["-7", "/", "2", "S9(3)", true],             // redondeo lejos de cero
  ["10", "/", "3", "9(3)V99", false],
  ["-5", null, null, "9(3)", false],           // sin signo guarda el valor absoluto
  ["0.005", "*", "3", "9V99", false],
  ["2.5", "+", "2.5", "9V9", false],
  ["-0.4", null, null, "S9", false],           // no debe quedar -0
  ["-0.5", null, null, "S9", true],
  ["999", "+", "1", "9(3)", false],
  ["1", "/", "3", "V999", false],              // PIC sin parte entera
  ["99.99", "*", "99.99", "9(3)V99", false],
  ["1234.56", null, null, "S9(7)V99", false],
  ["-1234.565", null, null, "S9(7)V99", true],
  ["100", "-", "250.75", "S9(5)V99", false],
  ["0.1", "+", "0.2", "9V9", false],           // el clasico 0.1+0.2: con Decimal es exacto
];

function picParams(pic) {
  const m = /^(S)?(?:9(?:\((\d+)\))?|9+)?/.exec(pic);
  const signed = pic.startsWith("S");
  const expand = pic.replace(/(.)\((\d+)\)/g, (_, c, n) => c.repeat(Number(n)));
  const [intPart, decPart = ""] = expand.replace("S", "").split("V");
  return { signed, digits: intPart.length + decPart.length, decimals: decPart.length };
}

test("runtime Python == GnuCOBOL (truncado, redondeo, desborde, signo, DISPLAY)", { skip: !COBC || !PY }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "eq-"));

  const decl = CASES.map((c, i) => `       01 V${i} PIC ${c[3]} VALUE 0.`).join("\n");
  const body = CASES.map((c, i) => {
    const expr = c[1] ? `${c[0]} ${c[1]} ${c[2]}` : c[0];
    return `           COMPUTE V${i}${c[4] ? " ROUNDED" : ""} = ${expr}\n           DISPLAY V${i}`;
  }).join("\n");
  const cobol = `       IDENTIFICATION DIVISION.\n       PROGRAM-ID. EQ.\n       DATA DIVISION.\n       WORKING-STORAGE SECTION.\n${decl}\n       PROCEDURE DIVISION.\n${body}\n           STOP RUN.\n`;
  fs.writeFileSync(path.join(dir, "eq.cbl"), cobol);

  const build = spawnSync("cobc", ["-x", "-free", "-o", path.join(dir, "eq"), path.join(dir, "eq.cbl")], { encoding: "utf8" });
  assert.strictEqual(build.status, 0, build.stderr);
  const expected = spawnSync(path.join(dir, "eq"), { encoding: "utf8" }).stdout.trim().split("\n");

  const py = [PY_RUNTIME_HEADER, ""];
  CASES.forEach((c, i) => {
    const { signed, digits, decimals } = picParams(c[3]);
    const expr = c[1] ? `Decimal("${c[0]}") ${c[1]} Decimal("${c[2]}")` : `Decimal("${c[0]}")`;
    py.push(`v = cobol_store(${expr}, ${digits}, ${decimals}, ${signed ? "True" : "False"}, ${c[4] ? "True" : "False"})`);
    py.push(`print(cobol_display(v, ${digits}, ${decimals}, ${signed ? "True" : "False"}))`);
  });
  const run = spawnSync(PY, ["-c", py.join("\n")], { encoding: "utf8" });
  assert.strictEqual(run.status, 0, run.stderr);
  const actual = run.stdout.trim().split("\n");

  assert.strictEqual(actual.length, expected.length);
  CASES.forEach((c, i) => {
    assert.strictEqual(actual[i], expected[i], `caso ${i} (${c.join(" ")}): Python=${actual[i]} COBOL=${expected[i]}`);
  });
});


// ---- Caso real: el COBOL de ejemplo de la interfaz vs el Python que genero el modelo ----
test("caso SUMA: la forma correcta imprime lo mismo que GnuCOBOL; la forma con el bug NO", { skip: !COBC || !PY }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "suma-"));
  fs.copyFileSync(path.join(__dirname, "fixtures", "suma.cbl"), path.join(dir, "suma.cbl"));
  const build = spawnSync("cobc", ["-x", "-free", "-o", path.join(dir, "suma"), path.join(dir, "suma.cbl")], { encoding: "utf8" });
  assert.strictEqual(build.status, 0, build.stderr);
  const expected = spawnSync(path.join(dir, "suma"), { encoding: "utf8" }).stdout;
  assert.strictEqual(expected.trim(), "RESULT: 030");

  const body = (display) => `${PY_RUNTIME_HEADER}

ws = {"A": Decimal("10"), "B": Decimal("20"), "RESULT": Decimal("0")}

def MAIN_PROGRAM():
    ws["RESULT"] = cobol_store(ws["A"] + ws["B"], digits=3, decimals=0, signed=False)
${display}

if __name__ == "__main__":
    MAIN_PROGRAM()
`;
  const run = (code) => spawnSync(PY, ["-c", code], { encoding: "utf8" }).stdout;

  const correct = run(body('    print("RESULT: ", cobol_display(ws["RESULT"], digits=3, decimals=0, signed=False), sep="")'));
  assert.strictEqual(correct, expected);

  const buggy = run(body('    print("RESULT: ", end="")\n    cobol_display(ws["RESULT"], digits=3, decimals=0, signed=False)\n    print()'));
  assert.notStrictEqual(buggy, expected); // el bug reportado: imprime "RESULT: " sin el numero
});
