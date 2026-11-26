// Variables ANTES de cargar los modulos: Groq como principal, sin respaldo, sin margen de espera.
process.env.PRIMARY_PROVIDER = "groq";
process.env.GROQ_API_KEY = "gsk_test";
process.env.OPENROUTER_API_KEY = "";
process.env.FALLBACK_ENABLED = "false";
process.env.QUOTA_MARGIN_MS = "0";

const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const { callGroq, ProviderError, parseRetryAfterMs } = require("../src/controllers/aiProviders");
const { translateCOBOL } = require("../src/controllers/translate.controller");
const { validatePython } = require("../src/validatePython");

const nivel2 = fs.readFileSync(path.join(__dirname, "programs", "nivel2_descuentos.cbl"), "utf8");

// Lo que genero el modelo en el nivel 4: el patron de ON SIZE ERROR en una sentencia que no lo tiene.
const BUGGY = `ws = {"CONTADOR": cobol_store(Decimal("95"), digits=2, decimals=0, signed=False)}

def MAIN_PROGRAM():
    try:
        value = ws["CONTADOR"] + Decimal("10")
        size_error = not cobol_fits(value, digits=2, decimals=0, signed=False, rounded=False)
    except ArithmeticError:
        size_error = True
    if not size_error:
        ws["CONTADOR"] = cobol_store(value, digits=2, decimals=0, signed=False, rounded=False)
    print("CONTADOR: ", cobol_display(ws["CONTADOR"], digits=2, decimals=0, signed=False), sep="")

if __name__ == "__main__":
    MAIN_PROGRAM()`;
const FIXED = `ws = {"CONTADOR": cobol_store(Decimal("95"), digits=2, decimals=0, signed=False)}

def MAIN_PROGRAM():
    ws["CONTADOR"] = cobol_store(ws["CONTADOR"] + Decimal("10"), digits=2, decimals=0, signed=False, rounded=False)
    print("CONTADOR: ", cobol_display(ws["CONTADOR"], digits=2, decimals=0, signed=False), sep="")

if __name__ == "__main__":
    MAIN_PROGRAM()`;

const ok = (content) => ({ status: 200, body: { model: "openai/gpt-oss-120b", choices: [{ finish_reason: "stop", message: { content } }] } });
const limit = (message, headers = {}) => ({ status: 429, headers, body: { error: { message } } });

const realFetch = global.fetch;
function stubFetch(responses) {
  const calls = [];
  global.fetch = async (url, init) => {
    calls.push(JSON.parse(init.body));
    const r = responses.shift();
    assert.ok(r, "el codigo hizo mas llamadas de las esperadas");
    return new Response(JSON.stringify(r.body), { status: r.status, headers: r.headers || {} });
  };
  return calls;
}
test.afterEach(() => { global.fetch = realFetch; });

test("parseRetryAfterMs: header Retry-After y los formatos de tiempo del mensaje de Groq", () => {
  const h = (v) => ({ get: () => v });
  assert.strictEqual(parseRetryAfterMs(h("23"), "x"), 23000);
  assert.strictEqual(parseRetryAfterMs(h("0"), "x"), 0);
  assert.strictEqual(parseRetryAfterMs(h(null), "Limit 8000. Please try again in 22.5s. Need more?"), 22500);
  assert.strictEqual(parseRetryAfterMs(h(null), "try again in 6.2475s"), 6248);
  assert.strictEqual(parseRetryAfterMs(h(null), "try again in 1m30.5s"), 90500);
  assert.strictEqual(parseRetryAfterMs(h(null), "try again in 14m22.368s"), 862368);
  assert.strictEqual(parseRetryAfterMs(h(null), "try again in 250ms"), 250);
  assert.strictEqual(parseRetryAfterMs(h(null), "sin informacion"), null);
  assert.strictEqual(parseRetryAfterMs(undefined, undefined), null);
});

test("429 por tokens por minuto: espera lo indicado y reintenta hasta que funciona", async () => {
  const calls = stubFetch([limit("Limit 8000, Used 5945. Please try again in 0.02s."), limit("try again in 0.01s"), ok("x = 1")]);
  const r = await callGroq("hola");
  assert.strictEqual(r.content, "x = 1");
  assert.strictEqual(calls.length, 3);
  assert.deepStrictEqual(calls[0], calls[2]); // se reenvia exactamente el mismo pedido
});

test("429 que no se resuelve: tras 2 reintentos falla como error temporal", async () => {
  const calls = stubFetch([1, 2, 3].map(() => limit("try again in 0.01s")));
  await assert.rejects(callGroq("hola"), (e) => e instanceof ProviderError && e.status === 429 && e.transient === true);
  assert.strictEqual(calls.length, 3);
});

test("tope diario (esperas de minutos): no espera, falla enseguida con el tiempo indicado", async () => {
  const calls = stubFetch([limit("tokens per day (TPD): Limit 200000. Please try again in 14m22.368s.")]);
  const started = Date.now();
  await assert.rejects(callGroq("hola"), (e) => e.status === 429 && e.retryAfterMs === 862368);
  assert.strictEqual(calls.length, 1);
  assert.ok(Date.now() - started < 1000);
});

test("otros errores no se reintentan: clave invalida (401) y 429 sin tiempo indicado", async () => {
  let calls = stubFetch([{ status: 401, body: { error: { message: "Invalid API Key" } } }]);
  await assert.rejects(callGroq("hola"), (e) => e.status === 401 && e.transient === false);
  assert.strictEqual(calls.length, 1);
  calls = stubFetch([limit("Rate limit reached")]);
  await assert.rejects(callGroq("hola"), (e) => e.status === 429 && e.retryAfterMs === null);
  assert.strictEqual(calls.length, 1);
});

test("CASO NIVEL 4: si el reintento falla por un error temporal, se entrega el primer resultado con RETRY_FAILED y el aviso original", async (t) => {
  if (!(await validatePython("x = 1")).checked) return t.skip("sin Python");
  let calls = 0;
  const r = await translateCOBOL(nivel2, "", {
    callPrimary: async () => { calls++; if (calls === 2) throw new ProviderError("Groq: Rate limit reached", { status: 429, transient: true }); return { content: BUGGY, model: "m" }; },
    callFallback: async () => { throw new Error("no"); },
    fallbackEnabled: () => false,
    validatePython,
  });
  const codes = r.warnings.map((w) => w.code);
  assert.ok(codes.includes("RETRY_FAILED") && codes.includes("UNNEEDED_SIZE_ERROR"), codes.join(","));
  assert.ok(r.code.includes("cobol_fits(value"));
});

test("MEJORA: con el mismo caso, el reintento espera el limite por minuto y la correccion se completa", async (t) => {
  if (!(await validatePython("x = 1")).checked) return t.skip("sin Python");
  const calls = stubFetch([
    ok(BUGGY),                                                       // 1ª llamada: patron mal aplicado
    limit("Limit 8000, Used 5945, Requested 7700. Please try again in 0.02s.", { "retry-after": "0" }), // el reintento choca con el limite
    ok(FIXED),                                                       // tras esperar, el reintento funciona
  ]);
  const r = await translateCOBOL(nivel2, "nivel2.cbl"); // dependencias reales: Groq como principal
  const codes = r.warnings.map((w) => w.code);
  assert.strictEqual(calls.length, 3);
  assert.ok(!codes.includes("RETRY_FAILED") && !codes.includes("UNNEEDED_SIZE_ERROR"), codes.join(","));
  assert.ok(codes.includes("SYNTAX_RETRY"));
  assert.ok(!r.code.slice(r.code.indexOf("ws = {")).includes("cobol_fits"));
  assert.match(calls[2].messages[2].content, /cobol_fits is used here but the COBOL source has only 0 ON SIZE ERROR/);
});
