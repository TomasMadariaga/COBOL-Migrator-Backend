const { blankLiterals } = require("./normalize");
const { isEditPicSupported } = require("./parsePic");

// \b no sirve en COBOL porque "-" es parte de los nombres (WS-STRING no es STRING).
const kw = (words) => new RegExp(`(?<![\\w-])(?:${words})(?![\\w-])`, "gi");
const count = (re, text) => (text.match(re) || []).length;

function detectRisks({ normalized, variables = [], procedure = {}, flags = {} }) {
  const text = blankLiterals(normalized || "");
  const risks = [];
  const add = (level, code, message, n) => risks.push({ level, code, message, count: n });

  const goTo = count(kw("GO\\s+TO|GOTO"), text);
  if (goTo) add("warning", "GO_TO", `GO TO used ${goTo}x: control flow must be reproduced exactly; do not restructure it.`, goTo);

  const alter = count(kw("ALTER"), text);
  if (alter) add("warning", "ALTER", "ALTER rewrites GO TO targets at runtime; it has no safe Python equivalent.", alter);

  const copy = count(/^\s*COPY\s+[\w-]+/gim, text);
  if (copy) add("warning", "COPY", "COPY books are not resolved: fields they define are missing from the DATA STRUCTURE.", copy);

  const fileIo = count(kw("FILE-CONTROL|FD|OPEN\\s+(?:INPUT|OUTPUT|I-O|EXTEND)"), text);
  if (fileIo || flags.hasFileSection) add("warning", "FILE_IO", "File I/O detected (FD/SELECT/OPEN): record layouts and file status handling are not modeled.", fileIo || 1);

  const sql = count(kw("EXEC\\s+(?:SQL|CICS)"), text);
  if (sql) add("warning", "EXEC_SQL_CICS", "EXEC SQL / EXEC CICS blocks cannot be translated without the target environment.", sql);

  const call = count(kw("CALL"), text);
  if (call) add("warning", "CALL", "CALL to external programs: the callee and its parameter passing are unknown.", call);

  const str = count(kw("STRING|UNSTRING|INSPECT"), text);
  if (str) add("warning", "STRING_OPS", "STRING/UNSTRING/INSPECT have subtle semantics (pointers, tallying); verify them manually.", str);

  const sortMerge = count(kw("SORT|MERGE|SEARCH"), text);
  if (sortMerge) add("warning", "SORT_SEARCH", "SORT/MERGE/SEARCH used; verify the translation manually.", sortMerge);

  const redefines = variables.filter((v) => v.redefines);
  if (redefines.length) add("warning", "REDEFINES", `REDEFINES on ${redefines.map((v) => v.cobolName).join(", ")}: two names share the same bytes and a dict cannot alias them.`, redefines.length);

  const depending = variables.filter((v) => v.occursDepending);
  if (depending.length) add("warning", "OCCURS_DEPENDING", `OCCURS DEPENDING ON on ${depending.map((v) => v.cobolName).join(", ")}: variable-length table.`, depending.length);

  const edited = variables.filter((v) => v.kind === "edited");
  const unsupportedEdit = edited.filter((v) => !isEditPicSupported(v.pic));
  const supportedEdit = edited.filter((v) => isEditPicSupported(v.pic));
  if (unsupportedEdit.length) {
    add("warning", "EDITED_PIC", `Edited PIC fields with unsupported symbols (${unsupportedEdit.map((v) => v.cobolName).join(", ")}): a MOVE into them will stop with NotImplementedError.`, unsupportedEdit.length);
  }
  if (supportedEdit.length) {
    add("info", "EDITED_PIC_OK", `Edited PIC fields (${supportedEdit.map((v) => v.cobolName).join(", ")}) are formatted with cobol_edit.`, supportedEdit.length);
  }

  if ((variables.unsupported || []).length) add("warning", "RENAMES", "Level 66 RENAMES is not supported.", variables.unsupported.length);
  if (flags.hasLinkage) add("warning", "LINKAGE", "LINKAGE SECTION present: parameters come from the caller and are not modeled.", 1);
  if (flags.programCount > 1) add("warning", "MULTIPLE_PROGRAMS", "Several PROGRAM-IDs in one file: only a single program is supported.", flags.programCount);

  if ((procedure.unresolvedPerforms || []).length) {
    add("warning", "UNRESOLVED_PERFORM", `PERFORM of unknown paragraph(s): ${[...new Set(procedure.unresolvedPerforms)].join(", ")}.`, procedure.unresolvedPerforms.length);
  }

  const accept = count(kw("ACCEPT"), text);
  if (accept) add("info", "ACCEPT", "ACCEPT reads stdin/date/time: tests need controlled input.", accept);

  const packed = variables.filter((v) => v.usage && /COMP|BINARY|PACKED/.test(v.usage));
  if (packed.length) add("info", "USAGE_COMP", "COMP/COMP-3/BINARY fields are modeled as Decimal values; their byte layout is not preserved.", packed.length);

  const thru = count(kw("THRU|THROUGH"), text);
  if (thru) add("info", "PERFORM_THRU", "PERFORM ... THRU runs every paragraph in the range, in source order.", thru);

  const sections = (procedure.paragraphs || []).filter((p) => p.isSection).length;
  if (sections) add("info", "SECTIONS", "SECTIONs in PROCEDURE DIVISION: PERFORM of a section runs all its paragraphs.", sections);

  const rounded = count(kw("ROUNDED"), text);
  if (rounded) add("info", "ROUNDED", "ROUNDED present: translated with rounded=True (round half away from zero).", rounded);

  return risks;
}

module.exports = { detectRisks };
