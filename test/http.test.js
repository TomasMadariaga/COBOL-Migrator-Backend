const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");

// Config del entorno ANTES de cargar la app
process.env.MAX_FILE_BYTES = "20000";
process.env.RATE_LIMIT_MAX = "6";
process.env.API_ACCESS_KEY = "secreto-de-prueba";
// Vacías (no borradas): dotenv no pisa variables ya definidas, así el .env real no se cuela en el test.
process.env.OPENROUTER_API_KEY = "";
process.env.GROQ_API_KEY = "";
process.env.PRIMARY_PROVIDER = "openrouter";

const { app } = require("../src/server");
const payroll = fs.readFileSync(path.join(__dirname, "fixtures", "payroll.cbl"), "utf8");

let server;
let base;
test.before(async () => {
  await new Promise((resolve) => { server = app.listen(0, resolve); });
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => server.close());

const post = (url, body, headers = {}) =>
  fetch(base + url, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) });
const KEY = { "x-api-key": "secreto-de-prueba" };

test("/health no pide clave", async () => {
  const r = await fetch(base + "/health");
  assert.strictEqual(r.status, 200);
});

test("sin API key: 401", async () => {
  const r = await post("/text", { code: payroll });
  assert.strictEqual(r.status, 401);
});

test("con API key y texto que no es COBOL: 400 con motivo", async () => {
  const r = await post("/text", { code: "const a = 1;" }, KEY);
  assert.strictEqual(r.status, 400);
  assert.match((await r.json()).error, /another programming language/);
});

test("codigo demasiado grande: 413", async () => {
  const r = await post("/text", { code: "A".repeat(21000) }, KEY);
  assert.strictEqual(r.status, 413);
});

test("JSON malformado: 400", async () => {
  const r = await fetch(base + "/text", { method: "POST", headers: { "Content-Type": "application/json", ...KEY }, body: "{no-json" });
  assert.strictEqual(r.status, 400);
});

test("archivo mayor al limite de multer: 413", async () => {
  const form = new FormData();
  form.append("file", new Blob(["A".repeat(25000)]), "big.cbl");
  const r = await fetch(base + "/file", { method: "POST", headers: KEY, body: form });
  assert.strictEqual(r.status, 413);
});

test("sin archivo: 400", async () => {
  const r = await fetch(base + "/file", { method: "POST", headers: KEY, body: new FormData() });
  assert.strictEqual(r.status, 400);
});

test("COBOL valido sin clave de proveedor: error controlado, sin filtrar detalles", async () => {
  const r = await post("/text", { code: payroll }, KEY);
  assert.strictEqual(r.status, 500);
  assert.deepStrictEqual(await r.json(), { error: "Error translating" });
});

test("rate limit: tras superar el maximo responde 429", async () => {
  const statuses = [];
  for (let i = 0; i < 6; i++) statuses.push((await post("/text", { code: "x" }, KEY)).status);
  assert.ok(statuses.includes(429), `statuses: ${statuses}`);
});
