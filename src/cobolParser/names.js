function toPythonName(name) {
  const base = String(name).replace(/-/g, "_").toUpperCase();
  return /^\d/.test(base) ? `_${base}` : base;
}

module.exports = { toPythonName, cobolToPython: toPythonName, paragraphToPython: toPythonName };
