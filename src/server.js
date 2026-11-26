require("dotenv").config();
const express = require("express");
const cors = require("cors");
const { translateRoutes } = require("./routes/translate.routes.js");
const { getConfig } = require("./config");

const cfg = getConfig();
const app = express();

if (cfg.trustProxy) app.set("trust proxy", /^\d+$/.test(cfg.trustProxy) ? Number(cfg.trustProxy) : cfg.trustProxy);

app.use(cors({
  origin: ["http://localhost:5173", process.env.CLIENT_URL].filter(Boolean),
  methods: "GET,POST,PATCH,PUT,DELETE",
  allowedHeaders: "Content-Type, Authorization, X-API-Key",
  exposedHeaders: ["Content-Disposition", "X-Translation-Model", "X-Translation-Warnings"],
  credentials: true,
}));
const bodyLimit = cfg.maxFileBytes + 64 * 1024;
app.use(express.json({ limit: bodyLimit }));
app.use(express.urlencoded({ extended: true, limit: bodyLimit }));

app.get("/health", (req, res) => res.json({ ok: true }));

app.use("/", translateRoutes);

// Errores de multer / body-parser con su código HTTP correcto (antes caían en un 500 genérico)
app.use((err, req, res, next) => {
  if (err && err.code === "LIMIT_FILE_SIZE") {
    return res.status(413).json({ error: `File too large (limit: ${cfg.maxFileBytes} bytes)` });
  }
  if (err && err.type === "entity.too.large") {
    return res.status(413).json({ error: `Request too large (limit: ${cfg.maxFileBytes} bytes)` });
  }
  if (err && err.type === "entity.parse.failed") {
    return res.status(400).json({ error: "Malformed JSON body" });
  }
  if (err && err.name === "MulterError") {
    return res.status(400).json({ error: err.message });
  }
  console.error("Unhandled error:", err);
  res.status(500).json({ error: "Internal server error" });
});

if (require.main === module) {
  const server = app.listen(cfg.port, () => {
    console.log(`Server running on port ${cfg.port}${process.env.API_URL ? ` (${process.env.API_URL})` : ""}`);
    if (!process.env.API_ACCESS_KEY) console.warn("⚠️ API_ACCESS_KEY no está definida: la API no requiere autenticación.");
  });
  server.timeout = cfg.serverTimeoutMs;
}

module.exports = { app };
