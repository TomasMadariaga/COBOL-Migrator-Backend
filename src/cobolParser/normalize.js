// Convierte el fuente COBOL (formato fijo o libre) en líneas limpias:
//  - sin área de secuencia (cols 1-6) ni área de identificación (cols 73+)
//  - sin comentarios (indicador * o /, líneas de depuración D, y *> en línea)
//  - con las líneas de continuación (indicador "-") unidas a la anterior
// Después de esto el resto del parser ya no depende de columnas.

const FIXED_LINE = /^[\d ]{6}[ *\/\-Dd]/;

function hasOpenLiteral(text) {
  let quote = null;
  for (const c of text) {
    if (quote) {
      if (c === quote) quote = null;
    } else if (c === '"' || c === "'") {
      quote = c;
    }
  }
  return quote !== null;
}

function stripInlineComment(text) {
  let quote = null;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'") {
      quote = c;
      continue;
    }
    if (c === "*" && text[i + 1] === ">") return text.slice(0, i);
  }
  return text;
}

function detectFormat(rawLines) {
  const nonBlank = rawLines.filter((l) => l.trim());
  if (nonBlank.length === 0) return "free";
  const fixedHits = nonBlank.filter((l) => FIXED_LINE.test(l)).length;
  return fixedHits / nonBlank.length >= 0.6 ? "fixed" : "free";
}

function normalizeSource(code) {
  const rawLines = String(code ?? "").replace(/\r\n?/g, "\n").split("\n");
  const format = detectFormat(rawLines);
  const out = [];

  for (const raw of rawLines) {
    let text;
    let continuation = false;

    if (format === "fixed") {
      if (raw.length < 7) continue;
      const indicator = raw[6];
      if (indicator === "*" || indicator === "/" || indicator === "D" || indicator === "d") continue;
      continuation = indicator === "-";
      text = raw.slice(7, 72);
    } else {
      if (raw.trimStart().startsWith("*")) continue;
      text = raw;
    }

    text = stripInlineComment(text).trimEnd();
    if (!text.trim()) continue;

    if (continuation && out.length) {
      const cont = text.trimStart();
      const prev = out[out.length - 1];
      if (hasOpenLiteral(prev) && /^["']/.test(cont)) {
        out[out.length - 1] = prev + cont.slice(1);
      } else {
        out[out.length - 1] = prev + " " + cont;
      }
      continue;
    }

    out.push(text);
  }

  return { format, lines: out, text: out.join("\n") };
}

// Reemplaza el contenido de los literales por "_" para poder buscar palabras
// clave sin falsos positivos (p. ej. DISPLAY "GO TO MENU").
function blankLiterals(text) {
  return text.replace(/"(?:[^"]|"")*"|'(?:[^']|'')*'/g, (m) => m[0] + "_".repeat(Math.max(m.length - 2, 0)) + m[0]);
}

module.exports = { normalizeSource, blankLiterals, hasOpenLiteral };
