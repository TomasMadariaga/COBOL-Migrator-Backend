require("dotenv").config();
const { getConfig } = require("../config");

class ProviderError extends Error {
  constructor(message, { status = null, transient = false, truncated = false, retryAfterMs = null } = {}) {
    super(message);
    this.name = "ProviderError";
    this.status = status;
    this.transient = transient; // fallo temporal: tiene sentido probar otro proveedor
    this.truncated = truncated; // la respuesta se cortó por max_tokens
    this.retryAfterMs = retryAfterMs; // en un 429: cuánto pide esperar el proveedor
  }
}

function toMessages(input) {
  return Array.isArray(input) ? input : [{ role: "user", content: input }];
}

async function attemptChatCompletion({ name, url, apiKey, model, input, maxTokens, tokenField = "max_tokens", extraBody = {} }) {
  const cfg = getConfig();
  if (!apiKey) throw new ProviderError(`${name}: API key is not configured`);

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), cfg.providerTimeoutMs);

  try {
    let response;
    try {
      response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
        signal: controller.signal,
        body: JSON.stringify({
          model,
          messages: toMessages(input),
          temperature: 0,
          [tokenField]: maxTokens ?? cfg.maxOutputTokens,
          ...extraBody,
        }),
      });
    } catch (err) {
      const reason = err.name === "AbortError" ? "timed out" : `network error (${err.message})`;
      throw new ProviderError(`${name} ${reason}`, { transient: true });
    }

    const data = await response.json().catch(() => ({}));

    if (!response.ok || data.error) {
      const status = response.status;
      const message = data.error?.message || `HTTP ${status}`;
      throw new ProviderError(`${name}: ${message}`, {
        status,
        transient: status === 429 || status >= 500 || (response.ok && Boolean(data.error)),
        retryAfterMs: status === 429 ? parseRetryAfterMs(response.headers, message) : null,
      });
    }

    const choice = data.choices?.[0];
    const content = choice?.message?.content;

    // Primero "cortado por longitud": con modelos que razonan, el límite se puede agotar
    // pensando y la respuesta llega vacía con finish_reason "length".
    if (choice?.finish_reason === "length") {
      throw new ProviderError(
        `${name}: the translation was cut off at ${maxTokens ?? cfg.maxOutputTokens} tokens (program too large for a single pass)`,
        { truncated: true },
      );
    }
    if (!content) {
      console.warn(`${name}: respuesta vacía (finish_reason=${choice?.finish_reason}, usage=${JSON.stringify(data.usage)})`);
      throw new ProviderError(`${name} returned an empty response`, { transient: true });
    }

    return { content, model: data.model || model, finishReason: choice.finish_reason };
  } finally {
    clearTimeout(timeout);
  }
}

// Tiempo de espera que pide el proveedor: header Retry-After (segundos) o "try again in 1m30.5s" en el mensaje.
function parseRetryAfterMs(headers, message) {
  const header = headers && typeof headers.get === "function" ? headers.get("retry-after") : null;
  if (header !== null && header !== "" && Number.isFinite(Number(header))) return Math.ceil(Number(header) * 1000);

  const found = /try again in\s+((?:\d+(?:\.\d+)?(?:ms|h|m|s)\s*)+)/i.exec(message || "");
  if (!found) return null;
  const units = { h: 3_600_000, m: 60_000, s: 1000, ms: 1 };
  let total = 0;
  for (const [, amount, unit] of found[1].matchAll(/(\d+(?:\.\d+)?)(ms|h|m|s)/gi)) total += Number(amount) * units[unit.toLowerCase()];
  return Math.ceil(total);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Con el plan gratuito de Groq (8000 tokens por minuto), un pedido pegado al anterior suele chocar con el límite
// aunque el servicio esté bien. Se espera lo que indica el proveedor y se reintenta (con tope).
async function callChatCompletion(args) {
  const cfg = getConfig();
  for (let attempt = 0; ; attempt++) {
    try {
      return await attemptChatCompletion(args);
    } catch (err) {
      const wait = err instanceof ProviderError && err.status === 429 ? err.retryAfterMs : null;
      if (wait === null || attempt >= cfg.quotaRetries || wait > cfg.quotaMaxWaitMs) throw err;
      const pause = wait + cfg.quotaMarginMs;
      console.warn(`⏳ ${args.name}: límite de tokens por minuto; espero ${(pause / 1000).toFixed(1)} s y reintento (${attempt + 1}/${cfg.quotaRetries})`);
      await sleep(pause);
    }
  }
}

// `input` puede ser un string (prompt) o un arreglo de mensajes (para reintentos).
function callOpenRouter(input) {
  const cfg = getConfig();
  return callChatCompletion({
    name: "OpenRouter",
    url: "https://openrouter.ai/api/v1/chat/completions",
    apiKey: process.env.OPENROUTER_API_KEY,
    model: cfg.openRouterModel,
    input,
  });
}

// Estimación conservadora: el código y el texto en español rinden ~3 caracteres por token.
function estimateTokens(input) {
  return Math.ceil(toMessages(input).reduce((n, m) => n + String(m.content).length, 0) / 3);
}

function callGroq(input) {
  const cfg = getConfig();

  // Groq descuenta del límite por minuto la ENTRADA más la SALIDA MÁXIMA pedida.
  // Con 8000 tokens por minuto, pedir 8192 de salida haría fallar todas las llamadas.
  const room = cfg.groqTpmLimit - estimateTokens(input) - 300;
  const maxTokens = Math.min(cfg.maxOutputTokens, room);
  if (maxTokens < 1000) {
    throw new ProviderError(
      `The program is too large for Groq's free tier (${cfg.groqTpmLimit} tokens per minute): only ~${Math.max(room, 0)} tokens are left for the answer`,
      { truncated: true },
    );
  }

  return callChatCompletion({
    name: "Groq",
    url: "https://api.groq.com/openai/v1/chat/completions",
    apiKey: process.env.GROQ_API_KEY,
    model: cfg.groqModel,
    input,
    maxTokens,
    tokenField: "max_completion_tokens",
    extraBody: /gpt-oss/.test(cfg.groqModel) ? { reasoning_effort: cfg.groqReasoningEffort } : {},
  });
}

module.exports = { callGroq, callOpenRouter, ProviderError, parseRetryAfterMs };
