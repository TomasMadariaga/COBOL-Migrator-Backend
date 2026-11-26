function num(value, fallback) {
  const n = Number(value);
  return value !== undefined && value !== "" && Number.isFinite(n) && n >= 0 ? n : fallback;
}

// Se lee en cada llamada (no al cargar el módulo) para que dotenv y los tests
// puedan cambiar las variables de entorno sin problemas de orden.
function getConfig() {
  const env = process.env;
  const primaryProvider = (env.PRIMARY_PROVIDER || "openrouter").toLowerCase();
  const fallbackProvider = primaryProvider === "groq" ? "openrouter" : "groq";
  const fallbackKey = fallbackProvider === "groq" ? env.GROQ_API_KEY : env.OPENROUTER_API_KEY;
  return {
    primaryProvider,
    fallbackProvider,
    // Traducción por partes: auto (solo si no entra en una llamada), always (siempre) o never.
    chunkMode: (env.CHUNK_MODE || "auto").toLowerCase(),
    chunkTargetTokens: num(env.CHUNK_TARGET_TOKENS, primaryProvider === "groq" ? 1200 : 3000),
    groqTpmLimit: num(env.GROQ_TPM_LIMIT, 8000), // tokens por minuto del plan gratuito de Groq
    // Ante un 429 (límite por minuto) se espera lo que indique el proveedor y se reintenta.
    quotaRetries: num(env.QUOTA_RETRIES, 2),
    quotaMaxWaitMs: num(env.QUOTA_MAX_WAIT_MS, 65_000), // más que esto (p. ej. tope diario) no se espera
    quotaMarginMs: num(env.QUOTA_MARGIN_MS, 500),
    groqReasoningEffort: env.GROQ_REASONING_EFFORT || "low", // solo para modelos gpt-oss
    port: num(env.PORT, 3000),
    maxFileBytes: num(env.MAX_FILE_BYTES, 500_000),
    maxOutputTokens: num(env.MAX_OUTPUT_TOKENS, 8192),
    providerTimeoutMs: num(env.PROVIDER_TIMEOUT_MS, 90_000),
    // Debe ser mayor que (timeout del proveedor x llamadas posibles).
    serverTimeoutMs: num(env.SERVER_TIMEOUT_MS, 900_000),
    openRouterModel: env.OPENROUTER_MODEL || "deepseek/deepseek-v3.2",
    groqModel: env.GROQ_MODEL || "openai/gpt-oss-120b",
    // El respaldo (el otro proveedor) solo se usa si tiene clave y no se desactiva.
    fallbackEnabled: Boolean(fallbackKey) && String(env.FALLBACK_ENABLED ?? "true").toLowerCase() !== "false",
    rateLimitMax: num(env.RATE_LIMIT_MAX, 20), // 0 = desactivado
    rateLimitWindowMs: num(env.RATE_LIMIT_WINDOW_MS, 60_000),
    trustProxy: env.TRUST_PROXY || "",
  };
}

module.exports = { getConfig };
