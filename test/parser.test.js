const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const { parsePic } = require("../src/cobolParser/parsePic");
const { parseWorkingStorage } = require("../src/cobolParser/parseWorkingStorage");
const { extractSections } = require("../src/cobolParser/extractSections");
const { parseProcedureDivision } = require("../src/cobolParser/parseProcedureDivision");
const { buildCobolContext } = require("../src/cobolParser");
const { normalizeSource } = require("../src/cobolParser/normalize");

const payroll = fs.readFileSync(path.join(__dirname, "fixtures", "payroll.cbl"), "utf8");

test("parsePic: numericos, alfanumericos y editados", () => {
  assert.deepStrictEqual(
    (({ kind, digits, decimals, signed }) => ({ kind, digits, decimals, signed }))(parsePic("S9(7)V99")),
    { kind: "numeric", digits: 9, decimals: 2, signed: true },
  );
  assert.strictEqual(parsePic("9(5).").digits, 5); // el punto final ya no se pega al PIC
  assert.strictEqual(parsePic("9(5).").decimals, 0);
  assert.strictEqual(parsePic("X(10)").length, 10);
  assert.strictEqual(parsePic("ZZ9.99").kind, "edited");
  assert.strictEqual(parsePic(null).kind, "group");
});

test("normalizeSource: quita secuencia, comentarios y une continuaciones", () => {
  const src = [
    "000100 IDENTIFICATION DIVISION.",
    "000200* comentario",
    '000300     DISPLAY "AAA',
    '000400-    "BBB".',
  ].join("\n");
  const { lines, format } = normalizeSource(src);
  assert.strictEqual(format, "fixed");
  assert.strictEqual(lines.length, 2);
  assert.ok(lines[1].includes('"AAABBB"'));
});

test("WORKING-STORAGE: valores con espacios, negativos y varias lineas", () => {
  const vars = parseWorkingStorage(extractSections(payroll).workingStorage);
  const by = Object.fromEntries(vars.map((v) => [v.cobolName, v]));
  assert.strictEqual(by["GREETING"].defaultValue, '"HELLO WORLD "');
  assert.strictEqual(by["ADJUSTMENT"].defaultValue, 'Decimal("-5.25")');
  assert.strictEqual(by["EMP-HOURS"].defaultValue, 'Decimal("0")'); // VALUE ZERO en la linea siguiente
  assert.strictEqual(by["EMP-HOURS"].digits, 4);
  assert.strictEqual(by["RATE-ENTRY"].occurs, 5);
});

test("WORKING-STORAGE: jerarquia de grupos y niveles 88", () => {
  const vars = parseWorkingStorage(extractSections(payroll).workingStorage);
  const rec = vars.find((v) => v.cobolName === "EMPLOYEE-REC");
  assert.deepStrictEqual(rec.children.map((c) => c.cobolName), ["EMP-NAME", "EMP-HOURS", "EMP-RATE", "EMP-GROSS", "EMP-STATUS"]);
  const status = vars.find((v) => v.cobolName === "EMP-STATUS");
  assert.deepStrictEqual(status.conditions.map((c) => [c.name, c.values]), [["IS-ACTIVE", ["A"]], ["IS-RETIRED", ["R", "X"]]]);
});

test("PROCEDURE: GOBACK/EXIT no son parrafos y los PERFORM THRU se resuelven", () => {
  const s = extractSections(payroll);
  const vars = parseWorkingStorage(s.workingStorage);
  const p = parseProcedureDivision(s.procedureDivision, { variables: vars, format: s.format });
  assert.deepStrictEqual(p.paragraphs.map((x) => x.cobolName), ["MAIN-PARA", "INIT-PARA", "CALC-PARA", "REPORT-PARA"]);
  const main = p.paragraphs[0];
  assert.strictEqual(main.performs[1].thru, "REPORT-PARA");
  assert.ok(main.hasLoop); // VARYING y PERFORM n TIMES
});

test("MOVE se detecta con cualquier nombre (no solo WS-)", () => {
  const s = extractSections(payroll);
  const vars = parseWorkingStorage(s.workingStorage);
  const p = parseProcedureDivision(s.procedureDivision, { variables: vars, format: s.format });
  assert.ok(p.moves.some((m) => m.variable === "EMP_RATE" && m.value === "15.5" && m.pythonParagraph === "INIT_PARA"));
});

test("un operando en la linea de continuacion no se toma como parrafo", () => {
  const src = [
    "       IDENTIFICATION DIVISION.",
    "       PROGRAM-ID. T.",
    "       DATA DIVISION.",
    "       WORKING-STORAGE SECTION.",
    "       01 WS-A PIC 9.",
    "       PROCEDURE DIVISION.",
    "       MAIN-PARA.",
    "           MOVE 1 TO",
    "               WS-A.",
    "           STOP RUN.",
  ].join("\n");
  const s = extractSections(src);
  const p = parseProcedureDivision(s.procedureDivision, { variables: parseWorkingStorage(s.workingStorage), format: s.format });
  assert.deepStrictEqual(p.paragraphs.map((x) => x.cobolName), ["MAIN-PARA"]);
});

test("programa sin parrafos: se crea un parrafo implicito", () => {
  const src = "       IDENTIFICATION DIVISION.\n       PROGRAM-ID. T.\n       PROCEDURE DIVISION.\n           DISPLAY \"HI\"\n           STOP RUN.\n";
  const r = buildCobolContext(src);
  assert.ok(r.context.includes("MAIN-PROGRAM"));
});

test("riesgos: GO TO real si, GO TO dentro de un literal no", () => {
  const r = buildCobolContext(payroll);
  assert.ok(!r.warnings.some((w) => w.code === "GO_TO"));
  const withGoTo = payroll.replace("EXIT.", "GO TO MAIN-PARA.");
  assert.ok(buildCobolContext(withGoTo).warnings.some((w) => w.code === "GO_TO"));
});

test("riesgos: REDEFINES y COPY se avisan", () => {
  const src = [
    "       IDENTIFICATION DIVISION.",
    "       PROGRAM-ID. T.",
    "       DATA DIVISION.",
    "       WORKING-STORAGE SECTION.",
    "       COPY CUSTREC.",
    "       01 A PIC 9(4).",
    "       01 B REDEFINES A PIC X(4).",
    "       PROCEDURE DIVISION.",
    "       MAIN-PARA.",
    "           STOP RUN.",
  ].join("\n");
  const codes = buildCobolContext(src).warnings.map((w) => w.code);
  assert.ok(codes.includes("REDEFINES"));
  assert.ok(codes.includes("COPY"));
});

test("numericFields: lista los campos numericos (sin grupos ni alfanumericos)", () => {
  const r = buildCobolContext(payroll);
  assert.ok(r.numericFields.includes("EMP_HOURS") && r.numericFields.includes("TOTAL_GROSS"));
  assert.ok(!r.numericFields.includes("EMPLOYEE_REC") && !r.numericFields.includes("GREETING"));
});
