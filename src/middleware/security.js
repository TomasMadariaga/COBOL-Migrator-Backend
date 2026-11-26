const crypto = require("crypto");
const { getConfig } = require("../config");

// Si API_ACCESS_KEY está definida, exige el header X-API-Key (o Authorization: Bearer).
// Sin la variable, no hace nada (desarrollo local).
function requireApiKey(req, res, next) {
  const expected = process.env.API_ACCESS_KEY;
  if (!expected) return next();

  const provided = req.get("x-api-key") || (req.get("authorization") || "").replace(/^Bearer\s+/i, "");
  const a = crypto.createHash("sha256").update(String(provided)).digest();
  const b = crypto.createHash("sha256").update(expected).digest();
  if (crypto.timingSafeEqual(a, b)) return next();

  return res.status(401).json({ error: "Invalid or missing API key" });
}

// Límite simple en memoria por IP (RATE_LIMIT_MAX peticiones por ventana; 0 = desactivado).
function rateLimit() {
  const { rateLimitMax: max, rateLimitWindowMs: windowMs } = getConfig();
  if (!max) return (req, res, next) => next();

  const hits = new Map();
  setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of hits) if (entry.reset <= now) hits.delete(key);
  }, windowMs).unref();

  return (req, res, next) => {
    const key = req.ip;
    const now = Date.now();
    let entry = hits.get(key);
    if (!entry || entry.reset <= now) {
      entry = { count: 0, reset: now + windowMs };
      hits.set(key, entry);
    }
    entry.count++;
    if (entry.count > max) {
      res.set("Retry-After", String(Math.ceil((entry.reset - now) / 1000)));
      return res.status(429).json({ error: "Too many requests, try again later" });
    }
    next();
  };
}

module.exports = { requireApiKey, rateLimit };
