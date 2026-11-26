const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const { translateCOBOL, outputFilename } = require("../src/controllers/translate.controller");
const { ProviderError } = require("../src/controllers/aiProviders");

const payroll = fs.readFileSync(path.join(__dirname, "fixtures", "payroll.cbl"), "utf8");
const GOOD = 'ws = {"A": Decimal("0")}\n\ndef MAIN_PARA():\n    ws["A"] = cobol_store(1, 1)\n\nif __name__ == "__main__":\n    MAIN_PARA()';

const okValidator = async () => ({ ok: true, checked: true });
const mkDeps = (over = {}) => ({
  callPrimary: async () => ({ content: "```python\n" + GOOD + "\n```", model: "primary-model" }),
  callFallback: async () => ({ content: GOOD, model: "fallback-model" }),
  fallbackEnabled: () => true,
  validatePython: okValidator,
  ...over,
});

test("camino feliz: antepone el runtime y devuelve el modelo usado", async () => {
  const r = await translateCOBOL(payroll, "payroll.cbl", mkDeps());
  assert.ok(r.code.startsWith("from decimal import"));
  assert.ok(r.code.includes("def cobol_store"));
  assert.ok(r.code.includes("def MAIN_PARA"));
  assert.strictEqual(r.model, "primary-model");
  assert.ok(!r.warnings.some((w) => w.code === "FALLBACK_MODEL"));
});

test("el prompt incluye reglas de Decimal y el reporte de riesgos", async () => {
  let prompt;
  await translateCOBOL(payroll, "payroll.cbl", mkDeps({
    callPrimary: async (m) => { prompt = m[0].content; return { content: GOOD, model: "m" }; },
  }));
  assert.match(prompt, /NEVER use float/);
  assert.match(prompt, /cobol_store/);
  assert.match(prompt, /RISK REPORT/);
  assert.match(prompt, /DATA STRUCTURE/);
});

test("fallback solo ante fallos temporales y queda avisado", async () => {
  const r = await translateCOBOL(payroll, "", mkDeps({
    callPrimary: async () => { throw new ProviderError("OpenRouter timed out", { transient: true }); },
  }));
  assert.strictEqual(r.model, "fallback-model");
  assert.ok(r.warnings.some((w) => w.code === "FALLBACK_MODEL"));
});

test("sin fallback para errores no temporales (p. ej. clave invalida)", async () => {
  await assert.rejects(
    translateCOBOL(payroll, "", mkDeps({
      callPrimary: async () => { throw new ProviderError("OpenRouter: invalid key", { status: 401 }); },
    })),
    /invalid key/,
  );
});

test("fallback desactivado por configuracion", async () => {
  await assert.rejects(
    translateCOBOL(payroll, "", mkDeps({
      fallbackEnabled: () => false,
      callPrimary: async () => { throw new ProviderError("down", { transient: true }); },
    })),
    /down/,
  );
});

test("respuesta truncada: error explicito, no codigo corrupto", async () => {
  await assert.rejects(
    translateCOBOL(payroll, "", mkDeps({
      callPrimary: async () => { throw new ProviderError("cut off", { truncated: true }); },
    })),
    (e) => e.truncated === true,
  );
});

test("sintaxis invalida: reintenta una vez con el error y acepta la correccion", async () => {
  let calls = 0;
  let secondPrompt;
  const r = await translateCOBOL(payroll, "", mkDeps({
    callPrimary: async (messages) => {
      calls++;
      if (calls === 2) secondPrompt = messages;
      return { content: calls === 1 ? "def f(:" : GOOD, model: "m" };
    },
    validatePython: async (code) => (code.startsWith("def f(") ? { ok: false, error: "line 1: invalid syntax" } : { ok: true, checked: true }),
  }));
  assert.strictEqual(calls, 2);
  assert.strictEqual(secondPrompt.length, 3);
  assert.match(secondPrompt[2].content, /line 1: invalid syntax/);
  assert.ok(r.warnings.some((w) => w.code === "SYNTAX_RETRY"));
});

test("sintaxis invalida dos veces: 422 con el detalle", async () => {
  await assert.rejects(
    translateCOBOL(payroll, "", mkDeps({
      callPrimary: async () => ({ content: "def f(:", model: "m" }),
      validatePython: async () => ({ ok: false, error: "line 1: invalid syntax" }),
    })),
    (e) => e.status === 422 && e.details === "line 1: invalid syntax",
  );
});

test("avisa si el modelo usa float", async () => {
  const r = await translateCOBOL(payroll, "", mkDeps({
    callPrimary: async () => ({ content: GOOD + "\nrate = 0.05", model: "m" }),
  }));
  assert.ok(r.warnings.some((w) => w.code === "FLOAT_USAGE"));
});

test("nombre del archivo de salida", () => {
  assert.strictEqual(outputFilename("payroll.cbl"), "payroll.py");
  assert.strictEqual(outputFilename("PAYROLL.COBOL"), "PAYROLL.py");
  assert.strictEqual(outputFilename("raro.txt"), "raro.txt.py");
  assert.strictEqual(outputFilename('..\\..\\x"y.cob'), "x_y.py");
});

// ---- Caso real reportado: el modelo llamo a cobol_display() y descarto el resultado ----
const { validatePython } = require("../src/validatePython");
const suma = fs.readFileSync(path.join(__dirname, "fixtures", "suma.cbl"), "utf8");

const BUGGY = `ws = {"A": Decimal("10"), "B": Decimal("20"), "RESULT": Decimal("0")}

def MAIN_PROGRAM():
    ws["RESULT"] = cobol_store(ws["A"] + ws["B"], digits=3, decimals=0, signed=False)
    print("RESULT: ", end="")
    cobol_display(ws["RESULT"], digits=3, decimals=0, signed=False)
    print()

if __name__ == "__main__":
    MAIN_PROGRAM()`;
const FIXED = BUGGY.replace(
  /    print\("RESULT: ", end=""\)\n    cobol_display\(.*\)\n    print\(\)/,
  '    print("RESULT: ", cobol_display(ws["RESULT"], digits=3, decimals=0, signed=False), sep="")',
);

test("DISPLAY descartado: reintenta con el problema concreto y acepta la correccion", async (t) => {
  if (!(await validatePython("x=1")).checked) return t.skip("sin Python");
  const prompts = [];
  const r = await translateCOBOL(suma, "", {
    callPrimary: async (messages) => { prompts.push(messages); return { content: prompts.length === 1 ? BUGGY : FIXED, model: "m" }; },
    callFallback: async () => { throw new Error("no deberia llamarse"); },
    fallbackEnabled: () => false,
    validatePython,
  });
  assert.strictEqual(prompts.length, 2);
  assert.match(prompts[1][2].content, /cobol_display\(\) returns a value that is never used/);
  assert.ok(r.code.includes('print("RESULT: ", cobol_display('));
  assert.ok(r.warnings.some((w) => w.code === "SYNTAX_RETRY"));
  assert.ok(!r.warnings.some((w) => w.code === "DISCARDED_RESULT"));
});

test("si el problema persiste tras el reintento: se entrega pero con aviso", async (t) => {
  if (!(await validatePython("x=1")).checked) return t.skip("sin Python");
  let calls = 0;
  const r = await translateCOBOL(suma, "", {
    callPrimary: async () => { calls++; return { content: BUGGY, model: "m" }; },
    callFallback: async () => { throw new Error("no"); },
    fallbackEnabled: () => false,
    validatePython,
  });
  assert.strictEqual(calls, 2); // un solo reintento, no un bucle
  const w = r.warnings.find((x) => x.code === "DISCARDED_RESULT");
  assert.ok(w && /Line 6/.test(w.message), JSON.stringify(r.warnings));
});

test("el controlador le pasa al validador los campos numericos", async () => {
  let received;
  await translateCOBOL(suma, "", mkDeps({
    validatePython: async (code, opts) => { received = opts; return { ok: true, checked: true, issues: [] }; },
  }));
  assert.deepStrictEqual(received.numericFields.sort(), ["A", "B", "RESULT"]);
});
