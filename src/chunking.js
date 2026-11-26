// Traducción por partes: cómo se agrupan los párrafos y cómo se genera `ws` sin pedírselo al modelo.

const estimateTokens = (text) => Math.ceil(String(text).length / 3);

// Relación Python/COBOL en caracteres medida con el nivel 6 (estimación, con margen en el uso).
const OUTPUT_RATIO = 1.29;

function paragraphText(p) {
  return [`${p.cobolName}.`, ...p.raw].join("\n");
}

function makeChunk(paragraphs) {
  const text = paragraphs.map(paragraphText).join("\n");
  return { paragraphs, text, tokens: estimateTokens(text) };
}

// Agrupa párrafos consecutivos hasta ~targetTokens de COBOL por parte. Un párrafo enorme queda solo.
function planChunks(paragraphs, targetTokens) {
  const chunks = [];
  let current = [];
  let tokens = 0;
  for (const p of paragraphs.filter((x) => !x.isSection)) {
    const t = estimateTokens(paragraphText(p));
    if (current.length && tokens + t > targetTokens) {
      chunks.push(makeChunk(current));
      current = [];
      tokens = 0;
    }
    current.push(p);
    tokens += t;
  }
  if (current.length) chunks.push(makeChunk(current));
  return chunks;
}

function splitChunk(chunk) {
  const mid = Math.ceil(chunk.paragraphs.length / 2);
  return [makeChunk(chunk.paragraphs.slice(0, mid)), makeChunk(chunk.paragraphs.slice(mid))];
}

// ¿Entra el programa en una sola llamada? Para Groq cuenta entrada + salida contra el límite por minuto.
function fitsSinglePass({ prompt, cobolCode, cfg }) {
  const inTok = estimateTokens(prompt);
  const outTok = Math.ceil((cobolCode.length * OUTPUT_RATIO) / 3);
  if (cfg.primaryProvider === "groq") return inTok + outTok * 1.2 + 300 <= cfg.groqTpmLimit;
  return outTok * 1.2 <= cfg.maxOutputTokens;
}

// `ws = {...}` generado desde la estructura de datos analizada (el modelo no lo escribe).
function renderWs(roots) {
  const pad = (n) => "    ".repeat(n);

  const renderValue = (node, depth) => {
    let value;
    if (node.isGroup) {
      const inner = node.children.map((c) => `${pad(depth + 1)}${JSON.stringify(c.pythonName)}: ${renderValue(c, depth + 1)},`);
      value = inner.length ? `{\n${inner.join("\n")}\n${pad(depth)}}` : "{}";
      if (node.occurs) value = `[${value} for _ in range(${node.occurs})]`;
    } else {
      value = node.defaultValue;
      if (node.occurs) value = `[${value}] * ${node.occurs}`;
    }
    return value;
  };

  const body = roots.map((r) => `${pad(1)}${JSON.stringify(r.pythonName)}: ${renderValue(r, 1)},`);
  return body.length ? `ws = {\n${body.join("\n")}\n}` : "ws = {}";
}

module.exports = { estimateTokens, planChunks, splitChunk, makeChunk, fitsSinglePass, renderWs, paragraphText, OUTPUT_RATIO };
