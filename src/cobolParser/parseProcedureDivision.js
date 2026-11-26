const { blankLiterals } = require("./normalize");
const { paragraphToPython } = require("./names");

const RESERVED_SINGLE = new Set(["EXIT", "GOBACK", "CONTINUE", "ELSE", "NEXT", "SENTENCE"]);
const NUMBER = /^[+-]?\d+(?:\.\d+)?$/;

function isReservedWord(word) {
  const up = word.toUpperCase();
  return RESERVED_SINGLE.has(up) || up.startsWith("END-");
}

function bodyTokens(body) {
  return blankLiterals(body)
    .split(/\s+/)
    .filter(Boolean)
    .map((t) => t.replace(/[.,;]+$/, ""));
}

// Divide el procedimiento en párrafos/secciones. Un encabezado es una sola palabra
// seguida de punto, en el área A (o con la sangría mínima del procedimiento).
function splitParagraphs(procText, format) {
  const lines = procText.split("\n");
  const indents = lines.filter((l) => l.trim()).map((l) => l.match(/^\s*/)[0].length);
  const minIndent = indents.length ? Math.min(...indents) : 0;
  const limit = format === "fixed" ? (minIndent < 4 ? 3 : minIndent) : minIndent;

  const sectionRegex = /^\s*([A-Za-z0-9][\w-]*)\s+SECTION(?:\s+\d+)?\s*\.\s*$/i;
  const paraRegex = /^\s*([A-Za-z0-9][\w-]*)\s*\.(?:\s+(\S.*))?$/;

  const paragraphs = [];
  let current = null;
  let currentSection = null;

  const open = (cobolName, extra = {}) => {
    current = { cobolName, pythonName: paragraphToPython(cobolName), body: [], raw: [], section: currentSection, ...extra };
    paragraphs.push(current);
  };

  for (const line of lines) {
    if (!line.trim()) continue;
    const indent = line.match(/^\s*/)[0].length;

    const sec = line.match(sectionRegex);
    if (sec && indent <= limit) {
      currentSection = sec[1];
      open(sec[1], { isSection: true, section: null });
      continue;
    }

    const para = line.match(paraRegex);
    if (para && indent <= limit && !isReservedWord(para[1])) {
      open(para[1]);
      if (para[2]) {
        current.body.push(para[2]);
        current.raw.push(para[2]);
      }
      continue;
    }

    if (!current) open("MAIN-PROGRAM", { implicit: true });
    current.body.push(line.trim());
    current.raw.push(line);
  }
  return paragraphs;
}

function analyzeParagraph(p, paragraphSet, variableByName) {
  const tokens = bodyTokens(p.body.join(" "));
  const upper = tokens.map((t) => t.toUpperCase());

  const moves = [];
  const performs = [];
  const unresolved = [];
  const goTos = [];
  let hasLoop = false;

  for (let k = 0; k < tokens.length; k++) {
    const word = upper[k];

    if (word === "MOVE" && upper[k + 2] === "TO") {
      const raw = tokens[k + 1];
      const value = /^ZEROS?$|^ZEROES$/.test(upper[k + 1]) ? "0" : NUMBER.test(raw) ? raw.replace(/^\+/, "") : null;
      if (value !== null) {
        for (let m = k + 3; m < tokens.length; m++) {
          const v = variableByName.get(upper[m]);
          if (!v) break;
          moves.push({
            paragraph: p.cobolName,
            pythonParagraph: p.pythonName,
            variable: v.pythonName,
            value,
          });
        }
      }
    }

    if (word === "PERFORM" && tokens[k + 1] !== undefined) {
      const target = tokens[k + 1];
      const tUp = upper[k + 1];
      if (paragraphSet.has(tUp)) {
        let j = k + 2;
        let thru = null;
        if (upper[j] === "THRU" || upper[j] === "THROUGH") {
          thru = tokens[j + 1] || null;
          j += 2;
        }
        const loop = upper[j] === "UNTIL" || upper[j] === "VARYING" || upper[j] === "WITH" || upper[j + 1] === "TIMES";
        if (loop) hasLoop = true;
        performs.push({ cobolName: target, pythonName: paragraphToPython(target), thru, loop });
      } else if (["UNTIL", "VARYING", "WITH", "FOREVER", "TEST"].includes(tUp) || /^\d+$/.test(target) || upper[k + 2] === "TIMES") {
        hasLoop = true; // PERFORM en línea (cuerpo hasta END-PERFORM)
      } else {
        unresolved.push(target);
      }
    }

    if (word === "GO" && upper[k + 1] === "TO") goTos.push(tokens[k + 2] || "?");
    else if (word === "GOTO") goTos.push(tokens[k + 1] || "?");
  }

  return { moves, performs, unresolved, goTos, hasLoop };
}

function parseProcedureDivision(procText, { variables = [], format = "fixed" } = {}) {
  const paragraphs = splitParagraphs(procText || "", format);
  const paragraphSet = new Set(paragraphs.map((p) => p.cobolName.toUpperCase()));
  const variableByName = new Map(
    variables.filter((v) => !v.isGroup).map((v) => [v.cobolName.toUpperCase(), v]),
  );

  const moves = [];
  const unresolvedPerforms = [];
  const goTos = [];

  for (const p of paragraphs) {
    const info = analyzeParagraph(p, paragraphSet, variableByName);
    p.moves = info.moves;
    p.performs = info.performs;
    p.hasLoop = info.hasLoop;
    moves.push(...info.moves);
    unresolvedPerforms.push(...info.unresolved);
    goTos.push(...info.goTos);
  }

  // Miembros de cada SECTION (los párrafos que la siguen hasta la próxima sección)
  for (const s of paragraphs.filter((p) => p.isSection)) {
    s.members = paragraphs.filter((p) => !p.isSection && p.section === s.cobolName).map((p) => p.cobolName);
  }

  const main = paragraphs.find((p) => !p.isSection) || paragraphs[0] || null;
  return { paragraphs, moves, main, unresolvedPerforms, goTos };
}

module.exports = { parseProcedureDivision, paragraphToPython };
