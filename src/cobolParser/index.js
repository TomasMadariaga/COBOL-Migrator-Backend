const { extractSections } = require("./extractSections");
const { parseWorkingStorage } = require("./parseWorkingStorage");
const { parseProcedureDivision } = require("./parseProcedureDivision");
const { detectRisks } = require("./risks");
const { buildContext } = require("./buildContext");
const { isEditPicSupported } = require("./parsePic");
const { blankLiterals } = require("./normalize");

// { NOMBRE: [digits, decimals, signed] } -- se omiten los nombres repetidos con PIC distintos
function numericSpecs(variables) {
  const specs = {};
  const ambiguous = new Set();
  for (const v of variables.filter((x) => x.kind === "numeric")) {
    const spec = [v.digits, v.decimals, Boolean(v.signed)];
    if (specs[v.pythonName] && JSON.stringify(specs[v.pythonName]) !== JSON.stringify(spec)) ambiguous.add(v.pythonName);
    specs[v.pythonName] = spec;
  }
  for (const name of ambiguous) delete specs[name];
  return specs;
}

// { NOMBRE: longitud } de los campos alfanuméricos; se omiten los nombres repetidos con otra longitud o tipo
function alphaSpecs(variables) {
  const specs = {};
  const ambiguous = new Set();
  for (const v of variables) {
    const isAlpha = v.kind === "alpha" && v.length;
    if (!isAlpha) {
      if (!v.isGroup) ambiguous.add(v.pythonName);
      continue;
    }
    if (specs[v.pythonName] !== undefined && specs[v.pythonName] !== v.length) ambiguous.add(v.pythonName);
    specs[v.pythonName] = v.length;
  }
  for (const name of ambiguous) delete specs[name];
  return specs;
}

function buildCobolContext(cobolCode) {
  try {
    const sections = extractSections(cobolCode);

    if (!sections.procedureDivision) {
      return { context: "", warnings: [], error: "No PROCEDURE DIVISION found: the program could not be analyzed" };
    }

    const variables = parseWorkingStorage(sections.workingStorage);
    const procedure = parseProcedureDivision(sections.procedureDivision, { variables, format: sections.format });
    const risks = detectRisks({ normalized: sections.normalized, variables, procedure, flags: sections.flags });

    const context = buildContext({
      variables,
      moves: procedure.moves,
      paragraphs: procedure.paragraphs,
      main: procedure.main,
      risks,
    });

    return {
      context,
      warnings: risks,
      numericFields: variables.filter((v) => v.kind === "numeric").map((v) => v.pythonName),
      program: { variables, procedure, risks, format: sections.format },
      numericSpecs: numericSpecs(variables),
      alphaSpecs: alphaSpecs(variables),
      sizeErrorClauses: (blankLiterals(sections.normalized).match(/(?<![\w-])ON\s+SIZE\s+ERROR(?![\w-])/gi) || []).length,
      editSpecs: Object.fromEntries(
        variables.filter((v) => v.kind === "edited" && isEditPicSupported(v.pic)).map((v) => [v.pythonName, v.pic]),
      ),
      meta: {
        format: sections.format,
        totalVariables: variables.length,
        variablesWithoutValue: variables.filter((v) => !v.hasValue && v.pic).length,
        totalParagraphs: procedure.paragraphs.length,
        movesDetected: procedure.moves.length,
        risks: risks.length,
      },
    };
  } catch (err) {
    console.error("Error en pre-procesador COBOL:", err);
    return { context: "", warnings: [], error: err.message };
  }
}

module.exports = { buildCobolContext };
