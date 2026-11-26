#!/usr/bin/env node
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");
const { findPython } = require("../src/validatePython");

const HELP = `Uso: npm run verify -- [opciones]

Traduce cada programa COBOL de una carpeta con tu backend (mismo proveedor y modelo que el .env),
ejecuta el Python generado y compara su salida con la esperada.

  --dir <carpeta>   Carpeta con los .cbl y esperado/nivelN.txt   (por defecto: test/programs)
  --only <texto>    Solo los programas cuyo nombre contenga <texto> (p. ej. --only nivel2)
  --runs <n>        Repite cada programa n veces para medir estabilidad (por defecto: 1)
  --delay <seg>     Espera entre traducciones, por el límite por minuto de Groq (por defecto: 45)
  --out <carpeta>   Carpeta base para guardar el Python generado y su salida (por defecto: ./verify-output).
                    Cada corrida crea una subcarpeta con fecha y hora, así no se pierde la anterior.
                    Si indicás --out, se usa esa carpeta tal cual.

El archivo esperado de nivel1_factura.cbl se busca en esperado/nivel1_factura.txt o esperado/nivel1.txt.
Código de salida: 0 si todo coincide, 1 si algo falla.`;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function parseArgs(argv) {
  const opts = { dir: path.join(__dirname, "..", "test", "programs"), only: null, runs: 1, delaySeconds: 45, out: path.resolve("verify-output"), outGiven: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--dir") opts.dir = path.resolve(argv[++i]);
    else if (a === "--only") opts.only = argv[++i];
    else if (a === "--runs") opts.runs = Math.max(1, parseInt(argv[++i], 10) || 1);
    else if (a === "--delay") opts.delaySeconds = Math.max(0, Number(argv[++i]) || 0);
    else if (a === "--out") {
      opts.out = path.resolve(argv[++i]);
      opts.outGiven = true;
    }
    else if (a === "--help" || a === "-h") opts.help = true;
    else throw new Error(`Opción desconocida: ${a}`);
  }
  return opts;
}

// Sin --out cada corrida va a su propia subcarpeta con fecha (verify-output/2026-11-15_143005).
function resolveOutDir(opts, now = new Date()) {
  if (opts.outGiven) return opts.out;
  const pad = (n) => String(n).padStart(2, "0");
  const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  return path.join(opts.out, stamp);
}

function discoverPrograms(dir, only = null) {
  const programs = [];
  for (const file of fs.readdirSync(dir).filter((f) => /\.(cbl|cob|cobol)$/i.test(f)).sort()) {
    const name = file.replace(/\.[^.]+$/, "");
    if (only && !name.includes(only)) continue;
    const candidates = [
      path.join(dir, "esperado", `${name}.txt`),
      path.join(dir, "esperado", `${name.split("_")[0]}.txt`),
      path.join(dir, `${name}.expected.txt`),
    ];
    programs.push({ name, file: path.join(dir, file), expectedFile: candidates.find((c) => fs.existsSync(c)) || null });
  }
  return programs;
}

const normalizeOutput = (text) => String(text).replace(/\r\n/g, "\n").replace(/\n+$/, "");

function compareOutputs(expected, actual) {
  const e = normalizeOutput(expected).split("\n");
  const a = normalizeOutput(actual).split("\n");
  const diffs = [];
  for (let i = 0; i < Math.max(e.length, a.length); i++) {
    if (e[i] !== a[i]) diffs.push({ line: i + 1, expected: e[i] ?? "(sin línea)", actual: a[i] ?? "(sin línea)" });
  }
  return { equal: diffs.length === 0, diffs };
}

async function translateWithRetry(translate, cobol, filename, { attempts = 4, waitMs = 20000, log }) {
  for (let n = 1; ; n++) {
    try {
      return await translate(cobol, filename);
    } catch (err) {
      if (!(err && err.transient) || n >= attempts) throw err;
      log(`    … proveedor ocupado (${err.message}); reintento ${n}/${attempts - 1} en ${Math.round((waitMs * n) / 1000)} s`);
      await sleep(waitMs * n);
    }
  }
}

// Python 3.13+ colorea los errores si ve FORCE_COLOR (node --test lo define): se quitan los códigos ANSI.
const stripAnsi = (text) => String(text || "").replace(/\x1b\[[0-9;]*[A-Za-z]/g, "");
const lastLine = (text) => stripAnsi(text).trim().split("\n").filter(Boolean).pop() || "";

function pythonEnv() {
  const env = { ...process.env, PYTHONIOENCODING: "utf-8", PYTHON_COLORS: "0", NO_COLOR: "1" };
  delete env.FORCE_COLOR;
  return env;
}

function formatResult(r) {
  const head = `${r.status === "PASS" ? "✅" : r.status === "FAIL" ? "❌" : "⛔"} ${r.name} (corrida ${r.run})`;
  const extra = [r.model, r.warnings.length ? `avisos: ${r.warnings.join(",")}` : ""].filter(Boolean).join(" | ");
  const lines = [`${head}${extra ? "  — " + extra : ""}`];
  if (r.detail) lines.push(`    ${r.detail}`);
  for (const d of r.diffs || []) lines.push(`    línea ${d.line}: esperado [${d.expected}] | obtenido [${d.actual}]`);
  return lines.join("\n");
}

async function runVerification({ dir, only = null, runs = 1, delayMs = 0, retryWaitMs = 20000, outDir, translate, python, log = console.log }) {
  const programs = discoverPrograms(dir, only);
  fs.mkdirSync(outDir, { recursive: true });
  const results = [];
  let first = true;

  for (let run = 1; run <= runs; run++) {
    for (const p of programs) {
      if (!first && delayMs) await sleep(delayMs);
      first = false;

      const res = { name: p.name, run, status: "ERROR", detail: "", model: null, warnings: [], diffs: [] };
      try {
        if (!p.expectedFile) throw new Error("falta el archivo con la salida esperada (esperado/...)");
        const t = await translateWithRetry(translate, fs.readFileSync(p.file, "utf8"), path.basename(p.file), { waitMs: retryWaitMs, log });
        res.model = t.model || null;
        res.warnings = (t.warnings || []).filter((w) => w.level !== "info").map((w) => w.code);

        const pyFile = path.join(outDir, `${p.name}.run${run}.py`);
        fs.writeFileSync(pyFile, t.code);
        const exec = spawnSync(python, [pyFile], { encoding: "utf8", timeout: 20000, env: pythonEnv() });
        const actual = exec.stdout || "";
        fs.writeFileSync(path.join(outDir, `${p.name}.run${run}.out.txt`), actual);

        const cmp = compareOutputs(fs.readFileSync(p.expectedFile, "utf8"), actual);
        if (cmp.equal && exec.status === 0) {
          res.status = "PASS";
        } else {
          res.status = "FAIL";
          res.diffs = cmp.diffs.slice(0, 5);
          if (exec.status !== 0) res.detail = `el Python terminó con error: ${lastLine(exec.stderr)}`;
        }
      } catch (err) {
        res.status = "ERROR";
        res.detail = err.message;
      }
      results.push(res);
      log(formatResult(res));
    }
  }
  fs.writeFileSync(path.join(outDir, "resultados.json"), JSON.stringify(results, null, 2));
  return results;
}

function summarize(results) {
  const byName = new Map();
  for (const r of results) {
    if (!byName.has(r.name)) byName.set(r.name, { runs: 0, passed: 0, warnings: new Set() });
    const s = byName.get(r.name);
    s.runs++;
    if (r.status === "PASS") s.passed++;
    r.warnings.forEach((w) => s.warnings.add(w));
  }
  const lines = ["", "Resumen:"];
  for (const [name, s] of byName) {
    lines.push(`  ${s.passed === s.runs ? "✅" : "❌"} ${name.padEnd(24)} ${s.passed}/${s.runs}${s.warnings.size ? "   avisos: " + [...s.warnings].join(",") : ""}`);
  }
  const total = results.length;
  const passed = results.filter((r) => r.status === "PASS").length;
  lines.push(`  Total: ${passed}/${total} traducciones con salida idéntica a la esperada`);
  return { lines, passed, total, failed: passed !== total };
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    console.log(HELP);
    return 0;
  }
  const python = await findPython();
  if (!python) {
    console.error("No se encontró Python. Instalalo o definí PYTHON_BIN en el .env.");
    return 2;
  }
  const { translateCOBOL } = require("../src/controllers/translate.controller");
  const { getConfig } = require("../src/config");
  const cfg = getConfig();
  console.log(`Proveedor: ${cfg.primaryProvider} | carpeta: ${opts.dir} | corridas: ${opts.runs}\n`);

  const outDir = resolveOutDir(opts);
  const results = await runVerification({
    dir: opts.dir,
    only: opts.only,
    runs: opts.runs,
    delayMs: opts.delaySeconds * 1000,
    outDir,
    translate: (cobol, filename) => translateCOBOL(cobol, filename),
    python,
  });
  const summary = summarize(results);
  console.log(summary.lines.join("\n"));
  console.log(`\nPython generado, su salida y resultados.json guardados en: ${outDir}`);
  return summary.failed ? 1 : 0;
}

if (require.main === module) {
  main().then((code) => process.exit(code)).catch((err) => {
    console.error(err);
    process.exit(2);
  });
}

module.exports = { parseArgs, resolveOutDir, discoverPrograms, compareOutputs, normalizeOutput, runVerification, summarize, stripAnsi };
