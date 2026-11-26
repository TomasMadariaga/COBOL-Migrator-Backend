const { spawn } = require("child_process");

// Lee de stdin: primera línea = JSON con los campos numéricos; el resto = el código.
// Salida: "ERR line N: msg" (sintaxis) o "OK" + líneas "ISSUE severidad|linea|CODIGO|mensaje".
const SCRIPT = `
import ast, sys, json

HELPERS = {"cobol_display", "cobol_store", "cobol_alpha", "cobol_edit", "cobol_fits"}
raw = sys.stdin.buffer
meta = json.loads(raw.readline().decode("utf-8") or "{}")
numeric = set(meta.get("fields", []))
specs = meta.get("specs", {})
edits = meta.get("edits", {})
size_errors = meta.get("size_errors")
alphas = meta.get("alphas", {})
chunk = meta.get("chunk")
src = raw.read().decode("utf-8")

try:
    tree = ast.parse(src)
except SyntaxError as e:
    print("ERR line %s: %s" % (e.lineno, e.msg))
    sys.exit(0)

def call_name(node):
    return node.func.id if isinstance(node.func, ast.Name) else None

def last_key(node):
    while isinstance(node, ast.Subscript):
        s = node.slice
        if isinstance(s, ast.Constant) and isinstance(s.value, str):
            return s.value
        node = node.value
    return None

def root_name(node):
    while isinstance(node, (ast.Subscript, ast.Attribute)):
        node = node.value
    return node.id if isinstance(node, ast.Name) else None

def pic_args(call):
    names = ["digits", "decimals", "signed"]
    given = dict(zip(names, call.args[1:4]))
    for kw in call.keywords:
        if kw.arg in names:
            given[kw.arg] = kw.value
    out = {}
    for n, default in (("digits", None), ("decimals", 0), ("signed", False)):
        if n in given:
            out[n] = given[n].value if isinstance(given[n], ast.Constant) else "?"
        else:
            out[n] = default
    return out

def check_pic(call, key, line):
    spec = specs.get(key)
    if not spec:
        return
    got = pic_args(call)
    exp = dict(zip(["digits", "decimals", "signed"], spec))
    if any(got[n] != "?" and got[n] != exp[n] for n in exp):
        issues.append(("error", line, "PIC_MISMATCH",
            '%s() for "%s" uses digits=%s, decimals=%s, signed=%s but that field needs digits=%s, decimals=%s, signed=%s (digits counts integer AND decimal digits)'
            % (call.func.id, key, got["digits"], got["decimals"], got["signed"], exp["digits"], exp["decimals"], exp["signed"])))

def check_edit(node, key):
    pic = edits.get(key)
    if pic is None:
        return
    call = node.value
    if not (isinstance(call, ast.Call) and call_name(call) == "cobol_edit"):
        issues.append(("error", node.lineno, "EDITED_MOVE",
            'edited field "%s" must be assigned with cobol_edit(<value>, "%s")' % (key, pic)))
        return
    given = call.args[1] if len(call.args) > 1 else None
    for kw in call.keywords:
        if kw.arg == "pic":
            given = kw.value
    if isinstance(given, ast.Constant) and str(given.value).upper() != pic.upper():
        issues.append(("error", node.lineno, "EDITED_PIC_MISMATCH",
            'cobol_edit for "%s" uses the picture "%s" but the field is declared as "%s"' % (key, given.value, pic)))

def check_alpha_compare(a, b, line):
    for field, other in ((a, b), (b, a)):
        key = last_key(field) if isinstance(field, ast.Subscript) else None
        if key is None or key not in alphas:
            continue
        length = alphas[key]
        literals = []
        if isinstance(other, ast.Constant) and isinstance(other.value, str):
            literals = [other.value]
        elif isinstance(other, (ast.Tuple, ast.List, ast.Set)):
            literals = [e.value for e in other.elts if isinstance(e, ast.Constant) and isinstance(e.value, str)]
        for text in literals:
            if len(text) != length:
                issues.append(("error", line, "ALPHA_COMPARE",
                    'comparing the alphanumeric field "%s" (length %d) with the literal "%s" (length %d): COBOL pads with spaces, so compare against cobol_alpha("%s", %d)'
                    % (key, length, text, len(text), text.rstrip(), length)))

issues = []
for node in ast.walk(tree):
    if isinstance(node, ast.Compare):
        left = node.left
        for op, comp in zip(node.ops, node.comparators):
            if isinstance(op, (ast.Eq, ast.NotEq, ast.In, ast.NotIn)):
                check_alpha_compare(left, comp, node.lineno)
            left = comp
    if isinstance(node, ast.Assign) and len(node.targets) == 1 and isinstance(node.targets[0], ast.Subscript):
        key = last_key(node.targets[0])
        if key is not None:
            check_edit(node, key)
    if isinstance(node, ast.Assign) and isinstance(node.value, ast.Call) and call_name(node.value) == "cobol_store" and len(node.targets) == 1:
        key = last_key(node.targets[0])
        if key is not None:
            check_pic(node.value, key, node.lineno)
    if isinstance(node, ast.Call) and call_name(node) == "cobol_display" and node.args:
        key = last_key(node.args[0])
        if key is not None:
            check_pic(node, key, node.lineno)
    if isinstance(node, ast.Expr) and isinstance(node.value, ast.Call) and call_name(node.value) in HELPERS:
        issues.append(("error", node.lineno, "DISCARDED_RESULT",
            "%s() returns a value that is never used (wrap it inside print(...) or assign it)" % call_name(node.value)))
    if isinstance(node, ast.Call) and call_name(node) == "print":
        for a in node.args:
            k = last_key(a)
            if k is not None and k in numeric:
                issues.append(("error", a.lineno, "RAW_NUMERIC_PRINT",
                    'print() receives the numeric field "%s" directly; wrap it in cobol_display(...) to format it like COBOL DISPLAY' % k))
    if isinstance(node, ast.AugAssign) and root_name(node.target) == "ws":
        issues.append(("warning", node.lineno, "AUG_ASSIGN",
            "augmented assignment on a ws field skips COBOL truncation/overflow; use cobol_store(...)"))

if chunk is not None:
    defined = []
    for stmt in tree.body:
        if isinstance(stmt, ast.FunctionDef):
            defined.append(stmt.name)
            if stmt.name not in chunk:
                issues.append(("error", stmt.lineno, "CHUNK_EXTRA",
                    'the function "%s" is not one of the paragraphs listed for this part: write only the listed functions' % stmt.name))
        elif isinstance(stmt, (ast.Import, ast.ImportFrom)) or (isinstance(stmt, ast.Expr) and isinstance(stmt.value, ast.Constant) and isinstance(stmt.value.value, str)):
            continue
        else:
            issues.append(("error", stmt.lineno, "CHUNK_TOPLEVEL",
                "only function definitions are allowed at the top level of this part (no ws declaration, no entry point, no loose statements)"))
    for name in chunk:
        if name not in defined:
            issues.append(("error", 1, "CHUNK_MISSING", 'the function "%s" is missing' % name))

fits_lines = sorted(n.lineno for n in ast.walk(tree) if isinstance(n, ast.Call) and call_name(n) == "cobol_fits")
if size_errors is not None and len(fits_lines) > size_errors:
    for line in fits_lines[size_errors:]:
        issues.append(("error", line, "UNNEEDED_SIZE_ERROR",
            "cobol_fits is used here but the COBOL source has only %d ON SIZE ERROR clause(s). A statement WITHOUT ON SIZE ERROR must just store with cobol_store, which truncates like COBOL (e.g. 95 + 10 in a 2-digit field becomes 05)" % size_errors))

print("OK")
for sev, line, code, msg in issues:
    print("ISSUE %s|%s|%s|%s" % (sev, line, code, msg))
`;

let resolvedCommand; // undefined = sin probar, null = no hay Python

function run(cmd, args, input, timeoutMs = 10_000) {
  return new Promise((resolve) => {
    let out = "";
    let settled = false;
    const finish = (value) => {
      if (!settled) {
        settled = true;
        resolve(value);
      }
    };
    let child;
    try {
      child = spawn(cmd, args, { stdio: ["pipe", "pipe", "ignore"], env: { ...process.env, PYTHONIOENCODING: "utf-8" } });
    } catch {
      return finish(null);
    }
    const timer = setTimeout(() => {
      child.kill();
      finish(null);
    }, timeoutMs);
    child.on("error", () => {
      clearTimeout(timer);
      finish(null);
    });
    child.stdout.on("data", (d) => (out += d));
    child.on("close", () => {
      clearTimeout(timer);
      finish(out.trim());
    });
    child.stdin.on("error", () => {});
    child.stdin.end(input);
  });
}

async function findPython() {
  if (resolvedCommand !== undefined) return resolvedCommand;
  const candidates = [process.env.PYTHON_BIN, ...(process.platform === "win32" ? ["python", "py", "python3"] : ["python3", "python"])].filter(Boolean);
  for (const cmd of candidates) {
    const probe = await run(cmd, ["-c", "print('ok')"], "", 5_000);
    if (probe === "ok") {
      resolvedCommand = cmd;
      return cmd;
    }
  }
  resolvedCommand = null;
  return null;
}

// Comprueba sintaxis y mal uso de los helpers del runtime.
//   { ok: false, error }                          -> error de sintaxis
//   { ok: true, checked: true, issues: [...] }    -> sintaxis válida (issues puede traer problemas semánticos)
//   { ok: true, checked: false, issues: [] }      -> no hay Python: no se pudo comprobar
// numericFields: nombres Python de los campos numéricos (para detectar print() sin cobol_display).
async function validatePython(code, { numericFields = [], numericSpecs = {}, editSpecs = {}, alphaSpecs = {}, sizeErrors = null, chunk = null } = {}) {
  const cmd = await findPython();
  if (!cmd) return { ok: true, checked: false, issues: [] };

  const result = await run(cmd, ["-c", SCRIPT], `${JSON.stringify({ fields: numericFields, specs: numericSpecs, edits: editSpecs, alphas: alphaSpecs, size_errors: sizeErrors, chunk })}\n${code}`);
  if (result === null) return { ok: true, checked: false, issues: [] };

  const lines = result.split("\n").map((l) => l.trim());
  if (lines[0]?.startsWith("ERR")) return { ok: false, error: lines[0].slice(4).trim() };
  if (lines[0] !== "OK") return { ok: true, checked: false, issues: [] };

  const issues = lines
    .filter((l) => l.startsWith("ISSUE "))
    .map((l) => {
      const [severity, line, issueCode, ...msg] = l.slice(6).split("|");
      return { severity, line: Number(line), code: issueCode, message: msg.join("|") };
    });
  return { ok: true, checked: true, issues };
}

// Quita los comentarios con el tokenizador de Python (no toca strings ni docstrings).
const STRIP_SCRIPT = `
import sys, tokenize, io
src = sys.stdin.buffer.read().decode("utf-8")
cuts = {}
for tok in tokenize.generate_tokens(io.StringIO(src).readline):
    if tok.type == tokenize.COMMENT:
        cuts[tok.start[0]] = tok.start[1]
out = []
for i, line in enumerate(src.split("\\n"), 1):
    if i in cuts:
        line = line[:cuts[i]].rstrip()
        if not line.strip():
            continue
    out.append(line)
sys.stdout.buffer.write("\\n".join(out).encode("utf-8"))
`;

async function stripPythonComments(code) {
  const cmd = await findPython();
  if (!cmd) return code;
  const result = await run(cmd, ["-c", STRIP_SCRIPT], code);
  return result ? result : code;
}

module.exports = { validatePython, stripPythonComments, findPython };
