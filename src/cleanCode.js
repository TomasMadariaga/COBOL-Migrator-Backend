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
