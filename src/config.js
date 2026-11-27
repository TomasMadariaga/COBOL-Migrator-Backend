function num(value, fallback) {
  const n = Number(value);
  return value !== undefined && value !== "" && Number.isFinite(n) && n >= 0 ? n : fallback;
}

function getConfig() {
  const env = process.env;
  const primaryProvider = (env.PRIMARY_PROVIDER || "openrouter").toLowerCase();
  const fallbackProvider = primaryProvider === "groq" ? "openrouter" : "groq";
  const fallbackKey = fallbackProvider === "groq" ? env.GROQ_API_KEY : env.OPENROUTER_API_KEY;
  return {
    primaryProvider,
    fallbackProvider,
    chunkMode: (env.CHUNK_MODE || "auto").toLowerCase(),
    chunkTargetTokens: num(env.CHUNK_TARGET_TOKENS, primaryProvider === "groq" ? 1200 : 3000),
    groqTpmLimit: num(env.GROQ_TPM_LIMIT, 8000),
    quotaRetries: num(env.QUOTA_RETRIES, 2),
    quotaMaxWaitMs: num(env.QUOTA_MAX_WAIT_MS, 65_000),
    quotaMarginMs: num(env.QUOTA_MARGIN_MS, 500),
    groqReasoningEffort: env.GROQ_REASONING_EFFORT || "low",
    port: num(env.PORT, 3000),
    maxFileBytes: num(env.MAX_FILE_BYTES, 500_000),
    maxOutputTokens: num(env.MAX_OUTPUT_TOKENS, 8192),
    providerTimeoutMs: num(env.PROVIDER_TIMEOUT_MS, 90_000),
    serverTimeoutMs: num(env.SERVER_TIMEOUT_MS, 900_000),
    openRouterModel: env.OPENROUTER_MODEL || "deepseek/deepseek-v3.2",
    groqModel: env.GROQ_MODEL || "openai/gpt-oss-120b",
    fallbackEnabled: Boolean(fallbackKey) && String(env.FALLBACK_ENABLED ?? "true").toLowerCase() !== "false",
    rateLimitMax: num(env.RATE_LIMIT_MAX, 20),
    rateLimitWindowMs: num(env.RATE_LIMIT_WINDOW_MS, 60_000),
    trustProxy: env.TRUST_PROXY || "",
  };
}

module.exports = { getConfig };
