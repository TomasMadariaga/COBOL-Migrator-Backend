const { normalizeSource } = require("./cobolParser/normalize");

const kw = (word) => new RegExp(`(?<![\\w-])${word}(?![\\w-])`);

const STRUCTURE = [
  /(?<![\w-])IDENTIFICATION\s+DIVISION(?![\w-])/i,
  /(?<![\w-])ID\s+DIVISION(?![\w-])/i,
  /(?<![\w-])PROGRAM-ID(?![\w-])/i,
  /(?<![\w-])ENVIRONMENT\s+DIVISION(?![\w-])/i,
  /(?<![\w-])DATA\s+DIVISION(?![\w-])/i,
  /(?<![\w-])WORKING-STORAGE\s+SECTION(?![\w-])/i,
  /(?<![\w-])PROCEDURE\s+DIVISION(?![\w-])/i,
];

// Para fragmentos sin cabeceras: verbos COBOL en MAYÚSCULAS y como palabra completa
// (así "if you read and add" en un texto en inglés no cuenta).
const VERBS = [
  "DISPLAY", "ACCEPT", "MOVE", "COMPUTE", "ADD", "SUBTRACT", "MULTIPLY", "DIVIDE", "IF", "ELSE",
  "PERFORM", "EVALUATE", "STOP\\s+RUN", "GOBACK", "INITIALIZE", "OPEN", "CLOSE", "READ", "WRITE",
  "END-IF", "END-PERFORM", "END-EVALUATE", "UNTIL", "VARYING", "THRU",
].map((v) => kw(v));

const NON_COBOL = [
  /<html/i,
  /<script/i,
  /<\/?div/i,
  /\bconsole\.log\b/,
  /^\s*import\s+[\w{*].*\bfrom\b/m,
  /\bexport\s+default\b/,
  /^\s*(?:const|let|var)\s+\w+\s*=/m,
  /^\s*def\s+\w+\s*\(.*\)\s*:/m,
  /^\s*#include\b/m,
  /^\s*(?:public\s+)?class\s+\w+\s*[{:]/m,
  /=>\s*[{(]/,
];

function validateCOBOL(code) {
  if (!code || typeof code !== "string" || !code.trim()) {
    return { valid: false, reason: "No code was received" };
  }

  const { text } = normalizeSource(code);
  if (!text.trim()) return { valid: false, reason: "The source has no code (only comments or blank lines)" };

  if (NON_COBOL.some((re) => re.test(text))) {
    return { valid: false, reason: "The content looks like another programming language, not COBOL" };
  }

  const structure = STRUCTURE.filter((re) => re.test(text)).length;
  if (structure > 0) {
    if (!/(?<![\w-])PROCEDURE\s+DIVISION(?![\w-])/i.test(text)) {
      return { valid: false, reason: "COBOL structure found but there is no PROCEDURE DIVISION to translate" };
    }
    return { valid: true };
  }

  const verbs = VERBS.filter((re) => re.test(text)).length;
  if (verbs >= 3 && /\.\s*$/m.test(text)) return { valid: true };

  return { valid: false, reason: "No COBOL divisions or statements were recognized" };
}

const isValidCOBOL = (code) => validateCOBOL(code).valid;

module.exports = { isValidCOBOL, validateCOBOL };
