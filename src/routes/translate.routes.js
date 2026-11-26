const { Router } = require("express");
const multer = require("multer");
const { translateFile, translateText } = require("../controllers/translate.controller");
const { requireApiKey, rateLimit } = require("../middleware/security");
const { getConfig } = require("../config");

const translateRoutes = Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: getConfig().maxFileBytes, files: 1 },
});

translateRoutes.use(requireApiKey, rateLimit());

translateRoutes.post("/file", upload.single("file"), translateFile);

translateRoutes.post("/text", translateText);

module.exports = { translateRoutes };
