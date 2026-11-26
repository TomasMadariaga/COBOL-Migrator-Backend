const { RUNTIME_NAMES } = require("../pythonRuntime");
const { isEditPicSupported } = require("./parsePic");
const { blankLiterals } = require("./normalize");

function describe(node) {
  const parts = [];
  if (node.kind === "numeric") {
    parts.push(`numeric PIC ${node.pic} -> digits=${node.digits} decimals=${node.decimals} signed=${node.signed ? "True" : "False"}`);
  } else if (node.kind === "alpha") {
    parts.push(`alphanumeric length=${node.length}`);
  } else if (node.kind === "edited") {
    parts.push(
      isEditPicSupported(node.pic)
        ? `edited PIC ${node.pic} -> string of length ${node.length}; store a number into it ONLY with cobol_edit(<value>, "${node.pic}"); DISPLAY prints it as it is`
        : `edited PIC ${node.pic} -> string; this PIC has symbols cobol_edit does not support: for any MOVE into it emit raise NotImplementedError`,
    );
  } else {
    parts.push("group");
  }
  if (node.redefines) parts.push(`REDEFINES ${node.redefines}`);
  if (node.usage) parts.push(`USAGE ${node.usage}`);
  if (node.occurs) parts.push(`OCCURS ${node.occurs}`);
  return parts.join(", ");
}

const FIGURATIVE = /^(SPACES?|ZEROS?|ZEROES|HIGH-VALUES?|LOW-VALUES?|QUOTES?)$/;

// Texto del nivel 88 para el modelo. En campos alfanuméricos el valor se muestra ya rellenado
// (el campo vive en ws con espacios al final y comparar contra el literal pelado da siempre falso).
function conditionText(node, c) {
  if (node.kind === "alpha" && node.length) {
    const values = c.values.map((v) => {
      if (/^SPACES?$/.test(v)) return `" " * ${node.length}`;
      if (/^ZEROS?$|^ZEROES$/.test(v)) return `"0" * ${node.length}`;
      if (FIGURATIVE.test(v)) return v;
      return `cobol_alpha(${JSON.stringify(v)}, ${node.length})`;
    });
    return `true when ${node.cobolName} is ${values.length > 1 ? "one of " : ""}${values.join(", ")} (alphanumeric fields are space padded to length ${node.length}: compare against the padded value, never a bare literal)`;
  }
  if (node.kind === "numeric") {
    const values = c.values.map((v) => (/^-?\d+(\.\d+)?$/.test(v) ? `Decimal("${v}")` : JSON.stringify(v)));
    return `true when ${node.cobolName} equals ${values.join(" or ")}`;
  }
  return `true when ${node.cobolName} equals ${c.values.map((v) => JSON.stringify(v)).join(" or ")}`;
}

function renderTree(nodes, basePath, depth, lines) {
  for (const node of nodes) {
    const indent = "  ".repeat(depth);
    const path = `${basePath}["${node.pythonName}"]`;
    const init = node.isGroup
      ? node.occurs ? `list of ${node.occurs} dicts` : "nested dict"
      : node.occurs ? `[${node.defaultValue}] * ${node.occurs}` : node.defaultValue;
    const elemHint = node.occurs && !node.isGroup ? ` (element i → ${path}[i-1])` : "";
    lines.push(`${indent}${String(node.level).padStart(2, "0")} ${node.cobolName} → ${path}  [${describe(node)}]  init=${init}${elemHint}`);

    for (const c of node.conditions) {
      lines.push(`${indent}   88 ${c.name}: ${conditionText(node, c)}`);
    }
    if (node.children.length) {
      renderTree(node.children, node.occurs ? `${path}[i-1]` : path, depth + 1, lines);
    }
  }
}

// Líneas "PERFORM REFERENCES" de `chunk` (los rangos THRU se resuelven con el orden de `all`).
function performRefs(chunk, all) {
  const names = all.map((p) => p.cobolName.toUpperCase());
  const refs = [];
  for (const p of chunk) {
    if (!p.performs.length && !p.hasLoop) continue;
    const calls = p.performs.map((c) => {
      let text = `PERFORM ${c.cobolName}`;
      if (c.thru) {
        const a = names.indexOf(c.cobolName.toUpperCase());
        const b = names.indexOf(c.thru.toUpperCase());
        const range = a !== -1 && b >= a ? all.slice(a, b + 1).map((x) => x.cobolName).join(", ") : "?";
        text += ` THRU ${c.thru} (= ${range})`;
      }
      return c.loop ? `${text} [repeated: UNTIL/VARYING/TIMES]` : text;
    });
    refs.push(`  ${p.cobolName}: ${calls.join("; ") || "(inline loop)"}${p.hasLoop && !calls.length ? "" : p.hasLoop ? " [also has an inline loop]" : ""}`);
  }
  return refs;
}

function buildContext({ variables = [], moves = [], paragraphs = [], main = null, risks = [] }) {
  const lines = [];
  const roots = variables.roots || variables.filter((v) => v.level === 1 || v.level === 77);

  if (roots.length) {
    lines.push("## DATA STRUCTURE (WORKING-STORAGE)");
    lines.push("Declare ws exactly like this. Group items are nested dicts keyed by the Python names shown.");
    lines.push("Numeric fields are Decimal. Alphanumeric fields are fixed-length, space-padded strings.\n");
    renderTree(roots, "ws", 0, lines);
    lines.push("");
  }

  const initMap = [];
  for (const v of variables.filter((x) => !x.hasValue && x.pic)) {
    for (const a of moves.filter((m) => m.variable === v.pythonName)) {
      initMap.push(`  ${v.pythonName} → keep its default in ws, assign Decimal("${a.value}") inside ${a.pythonParagraph}`);
    }
  }
  if (initMap.length) {
    lines.push("## VARIABLE INITIALIZATION MAP");
    lines.push("These variables have NO VALUE clause: do not initialize them with the MOVE value at the top.\n");
    lines.push(...initMap, "");
  }

  if (paragraphs.length) {
    lines.push("## PARAGRAPH → FUNCTION NAME MAP");
    lines.push("Use these exact Python function names (COBOL names are invalid in Python):\n");
    for (const p of paragraphs) {
      if (p.isSection) {
        lines.push(`  ${p.cobolName} (SECTION) → def ${p.pythonName}()  # performs its paragraphs in order: ${p.members.join(", ") || "(none)"}`);
      } else {
        lines.push(`  ${p.cobolName} → def ${p.pythonName}()`);
      }
    }
    lines.push("");

    const refs = performRefs(paragraphs, paragraphs);
    if (refs.length) {
      lines.push("## PERFORM REFERENCES");
      lines.push("Textual order only. IF/EVALUATE conditions and loops come from the COBOL source and ALWAYS win over this list.\n");
      lines.push(...refs, "");
    }

    if (main) {
      lines.push("## ENTRY POINT");
      lines.push(`Execution starts at paragraph ${main.cobolName} → ${main.pythonName}(). End the file with: if __name__ == "__main__": ${main.pythonName}()`);
      lines.push("");
    }
  }

  if (risks.length) {
    lines.push("## RISK REPORT (known limits of this tool)");
    lines.push('If you cannot translate one of these faithfully, emit raise NotImplementedError("<the COBOL statement>") instead of guessing.\n');
    for (const r of risks) lines.push(`  [${r.level}] ${r.code}: ${r.message}`);
    lines.push("");
  }

  lines.push(`## PROVIDED PYTHON RUNTIME\nAlready defined above your code (do NOT import or redefine): ${RUNTIME_NAMES.join(", ")}\n`);
  return lines.join("\n");
}

// ---- Contexto para traducir por partes: solo lo que usan los párrafos de la parte ----

// Nodos de WORKING-STORAGE que menciona el texto, con sus ancestros y (si son grupos) sus descendientes.
function referencedNodes(roots, text) {
  const tokens = new Set((blankLiterals(text).toUpperCase().match(/[A-Z0-9][A-Z0-9-]*/g) || []));
  const keep = new Set();
  const addAll = (node) => {
    keep.add(node);
    node.children.forEach(addAll);
  };
  const walk = (node, ancestors) => {
    const mentioned = tokens.has(node.cobolName.toUpperCase()) || node.conditions.some((c) => tokens.has(c.name.toUpperCase()));
    if (mentioned) {
      ancestors.forEach((a) => keep.add(a));
      addAll(node);
    }
    node.children.forEach((child) => walk(child, [...ancestors, node]));
  };
  roots.forEach((r) => walk(r, []));
  return keep;
}

function pruneTree(nodes, keep) {
  return nodes.filter((n) => keep.has(n)).map((n) => ({ ...n, children: pruneTree(n.children, keep) }));
}

function buildChunkContext({ variables = [], moves = [], paragraphs = [], chunkParagraphs = [], chunkText = "", risks = [] }) {
  const lines = [];
  const roots = variables.roots || variables.filter((v) => v.level === 1 || v.level === 77);
  const keep = referencedNodes(roots, chunkText);
  const pruned = pruneTree(roots, keep);

  lines.push("## FUNCTIONS TO WRITE (exactly these, in this order)");
  for (const p of chunkParagraphs) lines.push(`  ${p.cobolName} → def ${p.pythonName}()`);
  lines.push("");

  const tokens = new Set(blankLiterals(chunkText).toUpperCase().match(/[A-Z0-9][A-Z0-9-]*/g) || []);
  const chunkNames = new Set(chunkParagraphs.map((p) => p.cobolName.toUpperCase()));
  const others = paragraphs.filter((p) => !p.isSection && !chunkNames.has(p.cobolName.toUpperCase()) && tokens.has(p.cobolName.toUpperCase()));
  if (others.length) {
    lines.push("## OTHER PARAGRAPHS YOU MAY CALL (written elsewhere; do NOT define them)");
    for (const p of others) lines.push(`  ${p.cobolName} → ${p.pythonName}()`);
    lines.push("");
  }

  if (pruned.length) {
    lines.push("## DATA STRUCTURE (only the fields these paragraphs use)");
    lines.push("ws is already declared by the tool with exactly this structure. Group items are nested dicts keyed by the Python names shown.");
    lines.push("Numeric fields are Decimal. Alphanumeric fields are fixed-length, space-padded strings.\n");
    renderTree(pruned, "ws", 0, lines);
    lines.push("");
  }

  const keptVars = new Set([...keep].map((n) => n.pythonName));
  const initMap = [];
  for (const v of variables.filter((x) => !x.hasValue && x.pic && keptVars.has(x.pythonName))) {
    for (const a of moves.filter((m) => m.variable === v.pythonName && chunkNames.has(m.paragraph.toUpperCase()))) {
      initMap.push(`  ${v.pythonName} → keep its default in ws, assign Decimal("${a.value}") inside ${a.pythonParagraph}`);
    }
  }
  if (initMap.length) {
    lines.push("## VARIABLE INITIALIZATION MAP");
    lines.push("These variables have NO VALUE clause: their default is already in ws.\n");
    lines.push(...initMap, "");
  }

  const refs = performRefs(chunkParagraphs, paragraphs);
  if (refs.length) {
    lines.push("## PERFORM REFERENCES");
    lines.push("Textual order only. IF/EVALUATE conditions and loops come from the COBOL source and ALWAYS win over this list.\n");
    lines.push(...refs, "");
  }

  if (risks.length) {
    lines.push("## RISK REPORT (known limits of this tool)");
    lines.push('If you cannot translate one of these faithfully, emit raise NotImplementedError("<the COBOL statement>") instead of guessing.\n');
    for (const r of risks) lines.push(`  [${r.level}] ${r.code}: ${r.message}`);
    lines.push("");
  }

  lines.push(`## PROVIDED PYTHON RUNTIME\nAlready defined above your code (do NOT import or redefine): ${RUNTIME_NAMES.join(", ")}\n`);
  return lines.join("\n");
}

module.exports = { buildContext, buildChunkContext };
