// Extrae el código Python de la respuesta del modelo.
// Solo quita lo que NO es código (bloques ```, <think>, prosa fuera del bloque).
// Ya no borra comentarios, líneas en blanco ni triple comillas: eso podía
// destruir strings válidos del programa y dejar el código roto.
function cleanPythonCode(rawCode) {
  if (!rawCode) return "";
  let text = String(rawCode).replace(/\r\n/g, "\n").replace(/<think>[\s\S]*?<\/think>/gi, "");

  const blocks = [...text.matchAll(/```[ \t]*(?:python|py)?[ \t]*\n([\s\S]*?)\n?```/gi)].map((m) => m[1]);
  if (blocks.length) {
    text = blocks.reduce((a, b) => (b.length > a.length ? b : a));
  } else {
    text = text.replace(/^\s*```[ \t]*(?:python|py)?[ \t]*\n?/i, "").replace(/\n?```\s*$/, "");
  }
  return text.trim();
}

module.exports = { cleanPythonCode };
