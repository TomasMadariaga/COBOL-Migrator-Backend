const { parsePic, isEditPicSupported } = require("./parsePic");
const { toPythonName, cobolToPython } = require("./names");

const CLAUSE_WORDS = new Set([
  "PIC", "PICTURE", "VALUE", "VALUES", "OCCURS", "REDEFINES", "USAGE", "COMP", "COMP-1", "COMP-2",
  "COMP-3", "COMP-4", "COMP-5", "COMPUTATIONAL", "COMPUTATIONAL-3", "BINARY", "PACKED-DECIMAL",
  "DISPLAY", "SIGN", "SYNC", "SYNCHRONIZED", "JUST", "JUSTIFIED", "BLANK", "INDEXED", "EXTERNAL",
  "GLOBAL", "RENAMES", "ASCENDING", "DESCENDING", "DEPENDING",
]);
const USAGE_WORDS = new Set([
  "COMP", "COMP-1", "COMP-2", "COMP-3", "COMP-4", "COMP-5", "COMPUTATIONAL", "COMPUTATIONAL-3",
  "BINARY", "PACKED-DECIMAL",
]);
const FIGURATIVE = /^(ZERO|ZEROS|ZEROES|SPACE|SPACES|HIGH-VALUE|HIGH-VALUES|LOW-VALUE|LOW-VALUES|QUOTE|QUOTES)$/i;
const NUMBER = /^[+-]?\d*\.?\d+$/;

// Una "sentencia" de datos termina en un punto seguido de espacio/fin de línea.
// Así soporta entradas en varias líneas y no confunde el punto de PIC 9.99 o VALUE 1.5.
function splitSentences(text) {
  const out = [];
  let cur = "";
  let quote = null;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      cur += c;
      if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'") {
      quote = c;
      cur += c;
      continue;
    }
    if (c === "." && (i + 1 >= text.length || /\s/.test(text[i + 1]))) {
      if (cur.trim()) out.push(cur.trim());
      cur = "";
      continue;
    }
    cur += c;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

function tokenize(sentence) {
  const tokens = sentence.match(/"(?:[^"]|"")*"|'(?:[^']|'')*'|\S+/g) || [];
  return tokens.map((t) => (/^["']/.test(t) ? t : t.replace(/[,;]+$/, "")));
}

function unquote(token) {
  const q = token[0];
  return token.slice(1, -1).split(q + q).join(q);
}

function readValue(tokens, j) {
  const t = tokens[j];
  if (t === undefined) return { value: null, kind: "none", next: j };
  if (/^["']/.test(t)) return { value: unquote(t), kind: "string", next: j + 1 };
  if (NUMBER.test(t)) return { value: t.replace(/^\+/, ""), kind: "number", next: j + 1 };
  if ((t === "-" || t === "+") && NUMBER.test(tokens[j + 1] || "")) {
    return { value: (t === "-" ? "-" : "") + tokens[j + 1], kind: "number", next: j + 2 };
  }
  if (t.toUpperCase() === "ALL" && /^["']/.test(tokens[j + 1] || "")) {
    return { value: unquote(tokens[j + 1]), kind: "all", next: j + 2 };
  }
  if (FIGURATIVE.test(t)) return { value: t.toUpperCase(), kind: "figurative", next: j + 1 };
  return { value: t, kind: "other", next: j + 1 };
}

function consumeNames(tokens, i) {
  const names = [];
  while (i < tokens.length && !CLAUSE_WORDS.has(tokens[i].toUpperCase())) {
    const u = tokens[i].toUpperCase();
    if (u !== "BY" && u !== "KEY" && u !== "IS" && u !== "ON") names.push(tokens[i]);
    i++;
  }
  return { names, next: i };
}

function parseEntry(sentence) {
  const tokens = tokenize(sentence);
  if (!tokens.length || !/^\d{1,2}$/.test(tokens[0])) return null;

  const entry = {
    level: parseInt(tokens[0], 10),
    cobolName: "FILLER",
    pic: null,
    value: null,
    valueKind: null,
    occurs: null,
    occursDepending: null,
    redefines: null,
    usage: null,
    signSeparate: false,
    indexedBy: [],
    values88: [],
  };

  let i = 1;
  if (tokens[1] && !CLAUSE_WORDS.has(tokens[1].toUpperCase())) {
    entry.cobolName = tokens[1];
    i = 2;
  }

  if (entry.level === 88) {
    // 88 NOMBRE VALUE[S] [IS|ARE] v1 v2 ...
    let j = i;
    while (j < tokens.length && /^(VALUES?|IS|ARE)$/i.test(tokens[j])) j++;
    while (j < tokens.length) {
      const v = readValue(tokens, j);
      entry.values88.push(v.kind === "none" ? "" : v.value);
      j = v.next;
    }
    return entry;
  }
  if (entry.level === 66) return entry;

  while (i < tokens.length) {
    const t = tokens[i];
    if (/^["']/.test(t)) {
      i++;
      continue;
    }
    const up = t.toUpperCase();

    if (up === "PIC" || up === "PICTURE") {
      let j = i + 1;
      if ((tokens[j] || "").toUpperCase() === "IS") j++;
      entry.pic = (tokens[j] || "").toUpperCase().replace(/\.$/, "") || null;
      i = j + 1;
    } else if (up === "VALUE" || up === "VALUES") {
      let j = i + 1;
      while (/^(IS|ARE)$/i.test(tokens[j] || "")) j++;
      const v = readValue(tokens, j);
      entry.value = v.value;
      entry.valueKind = v.kind;
      i = v.next;
    } else if (up === "OCCURS") {
      const first = parseInt(tokens[i + 1], 10);
      let j = i + 2;
      let max = first;
      if ((tokens[j] || "").toUpperCase() === "TO") {
        max = parseInt(tokens[j + 1], 10);
        j += 2;
      }
      entry.occurs = Number.isFinite(max) ? max : null;
      i = j;
    } else if (up === "DEPENDING") {
      const { names, next } = consumeNames(tokens, i + 1);
      entry.occursDepending = names[0] || true;
      i = next;
    } else if (up === "INDEXED") {
      const { names, next } = consumeNames(tokens, i + 1);
      entry.indexedBy.push(...names);
      i = next;
    } else if (up === "ASCENDING" || up === "DESCENDING") {
      i = consumeNames(tokens, i + 1).next;
    } else if (up === "REDEFINES") {
      entry.redefines = tokens[i + 1] || null;
      i += 2;
    } else if (up === "USAGE") {
      let j = i + 1;
      if ((tokens[j] || "").toUpperCase() === "IS") j++;
      entry.usage = (tokens[j] || "").toUpperCase() || null;
      i = j + 1;
    } else if (USAGE_WORDS.has(up)) {
      entry.usage = up;
      i++;
    } else if (up === "SEPARATE") {
      entry.signSeparate = true;
      i++;
    } else {
      i++;
    }
  }
  return entry;
}

function defaultFor(node) {
  const len = node.length || 0;
  const v = node.initialValue;
  const kind = node.valueKind;

  if (node.kind === "numeric") {
    if (kind === "number") return `Decimal("${v}")`;
    return 'Decimal("0")';
  }
  if (node.kind === "edited" && isEditPicSupported(node.pic)) {
    // GnuCOBOL inicializa los campos numéricos editados con el cero ya editado (p. ej. "     0.00")
    const initial = kind === "number" ? `Decimal("${v}")` : 'Decimal("0")';
    return `cobol_edit(${initial}, ${JSON.stringify(node.pic)})`;
  }
  if (node.kind === "alpha" || node.kind === "edited") {
    if (kind === "string") return JSON.stringify(String(v).padEnd(len).slice(0, len));
    if (kind === "all") return `(${JSON.stringify(v)} * ${len})[:${len}]`;
    if (kind === "figurative") {
      if (/^ZERO/.test(v)) return `"0" * ${len}`;
      if (/^HIGH-VALUE/.test(v)) return `"\\xff" * ${len}`;
      if (/^LOW-VALUE/.test(v)) return `"\\x00" * ${len}`;
      if (/^QUOTE/.test(v)) return `'"' * ${len}`;
    }
    return `" " * ${len}`;
  }
  return null;
}

// Devuelve la lista plana de variables (en orden de aparición). Cada nodo
// conoce a su padre y a sus hijos, y los 88 quedan colgados de su variable.
function parseWorkingStorage(wsText) {
  const variables = [];
  const roots = [];
  const stack = [];
  const unsupported = [];
  let last = null;
  let fillerCount = 0;

  for (const sentence of splitSentences(wsText || "")) {
    if (/^WORKING-STORAGE\s+SECTION$/i.test(sentence)) continue;
    const e = parseEntry(sentence);
    if (!e) continue;

    if (e.level === 88) {
      if (last) last.conditions.push({ name: e.cobolName, pythonName: toPythonName(e.cobolName), values: e.values88 });
      continue;
    }
    if (e.level === 66) {
      unsupported.push({ code: "RENAMES", name: e.cobolName });
      continue;
    }

    const pic = parsePic(e.pic);
    if (e.cobolName === "FILLER" && e.pic) continue; // relleno elemental: no aporta datos
    const cobolName = e.cobolName === "FILLER" ? `FILLER-${++fillerCount}` : e.cobolName;

    const node = {
      level: e.level,
      cobolName,
      pythonName: toPythonName(cobolName),
      pic: e.pic,
      kind: pic.kind,
      digits: pic.digits ?? null,
      decimals: pic.decimals ?? null,
      signed: pic.signed ?? false,
      length: pic.length ?? null,
      hasValue: e.value !== null,
      initialValue: e.value,
      valueKind: e.valueKind,
      occurs: e.occurs,
      occursDepending: e.occursDepending,
      redefines: e.redefines,
      usage: e.usage,
      indexedBy: e.indexedBy,
      conditions: [],
      isGroup: !e.pic,
      children: [],
      parent: null,
    };
    node.defaultValue = defaultFor(node);

    if (e.level === 1 || e.level === 77) {
      stack.length = 0;
      roots.push(node);
    } else {
      while (stack.length && stack[stack.length - 1].level >= e.level) stack.pop();
      const parent = stack[stack.length - 1] || null;
      if (parent) {
        node.parent = parent.cobolName;
        parent.children.push(node);
      } else {
        roots.push(node);
      }
    }
    stack.push(node);
    variables.push(node);
    last = node;
  }

  variables.roots = roots;
  variables.unsupported = unsupported;
  return variables;
}

module.exports = { parseWorkingStorage, cobolToPython, splitSentences, tokenize };
