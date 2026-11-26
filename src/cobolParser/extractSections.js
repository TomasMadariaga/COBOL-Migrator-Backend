const { normalizeSource } = require("./normalize");

const NEXT_SECTION =
  /\b(?:LOCAL-STORAGE|LINKAGE|SCREEN|REPORT)\s+SECTION\b|\bPROCEDURE\s+DIVISION\b/i;

function extractSections(cobolCode) {
  const { text, format } = normalizeSource(cobolCode);

  const flags = {
    hasFileSection: /\bFILE\s+SECTION\s*\./i.test(text),
    hasLinkage: /\bLINKAGE\s+SECTION\s*\./i.test(text),
    hasLocalStorage: /\bLOCAL-STORAGE\s+SECTION\s*\./i.test(text),
    programCount: (text.match(/\bPROGRAM-ID\b/gi) || []).length,
  };

  const procMatch = /\bPROCEDURE\s+DIVISION\b/i.exec(text);
  if (!procMatch) {
    return { workingStorage: "", procedureDivision: "", normalized: text, format, flags };
  }

  // WORKING-STORAGE: desde su encabezado hasta la siguiente sección o la PROCEDURE DIVISION
  let workingStorage = "";
  const wsMatch = /\bWORKING-STORAGE\s+SECTION\s*\./i.exec(text);
  if (wsMatch && wsMatch.index < procMatch.index) {
    const start = wsMatch.index + wsMatch[0].length;
    const rest = text.slice(start);
    const end = rest.search(NEXT_SECTION);
    workingStorage = (end === -1 ? rest : rest.slice(0, end)).trim();
  }

  // PROCEDURE DIVISION: sin el encabezado (que puede traer USING/RETURNING) y hasta END PROGRAM
  let procedure = text.slice(procMatch.index);
  const endProgram = /\bEND\s+PROGRAM\b/i.exec(procedure);
  if (endProgram) procedure = procedure.slice(0, endProgram.index);
  procedure = procedure.replace(/^PROCEDURE\s+DIVISION[^.]*\.\s*/i, "").trim();

  return { workingStorage, procedureDivision: procedure, normalized: text, format, flags };
}

module.exports = { extractSections };
