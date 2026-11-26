const STRICT_MODE = `## STRICT EXECUTION MODE (MANDATORY)
- Do NOT interpret, simplify, or optimize COBOL logic.
- Do NOT restructure code unless explicitly required by rules.
- Do NOT skip any variable, paragraph, or calculation.
- If unsure, prefer literal translation over simplification.
- If a statement cannot be translated faithfully (see RISK REPORT), emit raise NotImplementedError("<the COBOL statement>"). Never invent behavior.
- The output must be deterministic and consistent.`;

const NUMERIC_RULES = `### NUMERIC SEMANTICS (MANDATORY)
- Numeric fields hold Decimal values. NEVER use float, float() or float literals. Build constants from strings: Decimal("0.05").
- Every store into a numeric field goes through cobol_store. Copy digits, decimals and signed EXACTLY from that field's own line in the DATA STRUCTURE (they differ per field, never reuse another field's values). digits is the TOTAL number of digits, integer plus decimal (PIC 9(5)V99 has digits=7, decimals=2; PIC 9(7)V99 has digits=9, decimals=2):
  ws["X"] = cobol_store(<expression>, digits=<digits of X>, decimals=<decimals of X>, signed=<signed of X>)
  Apply this to MOVE, ADD, SUBTRACT, MULTIPLY, DIVIDE, COMPUTE and loop counters. Never use += on numeric fields.
- COBOL truncates by default. Pass rounded=True only when the statement has ROUNDED.
- Arithmetic statements WITHOUT an ON SIZE ERROR clause (the normal case) ALWAYS store with cobol_store and nothing else: it truncates high-order digits exactly like COBOL (95 + 10 in a 2-digit field becomes 05). Never wrap them in cobol_fits.
- ONLY a statement that literally contains ON SIZE ERROR or NOT ON SIZE ERROR uses cobol_fits. COBOL then runs the SIZE ERROR branch and leaves the target UNCHANGED when the result does not fit the target (after truncation, or after rounding if ROUNDED) or on a division by zero. Pattern, valid for COMPUTE, ADD, SUBTRACT, MULTIPLY and DIVIDE:
  try:
      value = <the arithmetic expression, e.g. ws["X"] + ws["A"] for ADD A TO X>
      size_error = not cobol_fits(value, digits=<digits of X>, decimals=<decimals of X>, signed=<signed of X>, rounded=<True if ROUNDED else False>)
  except ArithmeticError:
      size_error = True
  if size_error:
      <the ON SIZE ERROR statements, or pass>
  else:
      ws["X"] = cobol_store(value, digits=<digits of X>, decimals=<decimals of X>, signed=<signed of X>, rounded=<True if ROUNDED else False>)
      <the NOT ON SIZE ERROR statements, if any>
- Alphanumeric fields are fixed-length and space padded: store with cobol_alpha(value, length).
- Comparing an alphanumeric field (including level 88 condition names) with a literal: ws holds the space-padded value, so compare against cobol_alpha(<literal>, <length of the field>), NEVER against a bare literal. IF ESTADO = "LIQUIDADO" with ESTADO PIC X(10) becomes ws["ESTADO"] == cobol_alpha("LIQUIDADO", 10). For condition names, use the padded values the DATA STRUCTURE shows.
- Numeric-edited fields (marked "edited" in the DATA STRUCTURE, e.g. PIC ZZ,ZZ9.99) hold strings. MOVE a number into one with ws["X"] = cobol_edit(<numeric value>, "<the PIC shown for X>"), copying the PIC string exactly. Never format them by hand. DISPLAY prints them as they are.
- DISPLAY: translate each DISPLAY statement into exactly ONE print() call with all its items and sep="" (COBOL adds no separator, and each DISPLAY ends the line).
- cobol_display(value, digits, decimals, signed) RETURNS a string. Every numeric field shown by DISPLAY MUST be wrapped in it INSIDE the print() call. Never call it as a standalone statement (its result would be thrown away) and never print a numeric field directly (print(ws["X"]) shows "30" where COBOL shows "030").
  DISPLAY "RESULT: " RESULT   ->   print("RESULT: ", cobol_display(ws["RESULT"], digits=<digits of RESULT>, decimals=<decimals of RESULT>, signed=<signed of RESULT>), sep="")
  DISPLAY NAME                ->   print(ws["NAME"], sep="")        (alphanumeric fields are printed as they are)`;

const TAIL_RULES = `### OCCURS
Follow the DATA STRUCTURE above: tables are lists with the declared number of elements.
COBOL indexing starts at 1, so element i is at position i-1.

### Constants
Every variable with a VALUE clause in WORKING-STORAGE must be accessed from ws, never hardcoded inline.

### Cross-function variables
Any variable calculated inside a function that is read by another function MUST be stored in ws, not as a local variable.

### Calculations
Reproduce COBOL formulas exactly.
Each ADD/SUBTRACT/MULTIPLY/DIVIDE is one separate statement.

### print() rule
Inside print() the only operation allowed is wrapping a numeric field with cobol_display(...).
Never compute or combine values there. Only print variables already stored in ws or passed as parameters.`;

function generatePrompt(fileContext, context, cobolCode) {
  return `You are a COBOL-to-Python migration engine. Output only valid Python code. No comments, no explanations, no markdown.

${fileContext}${context}

## TASK
Translate the COBOL program below into Python preserving exact behavior and output.

${STRICT_MODE}

## RULES

### Shared state
Use one dictionary named "ws" for all variables that persist across functions.
Declare ws exactly as in the DATA STRUCTURE above, using the init expressions shown, before any function.
Group items (01/05/10 levels) MUST be nested dictionaries. Do NOT flatten them.

${NUMERIC_RULES}

### Variable initialization
Follow the VARIABLE INITIALIZATION MAP above exactly.
NEVER substitute a missing variable with an existing ws key that looks similar.
If a variable is not defined in COBOL, do NOT create it.

### Paragraph mapping
Use the PARAGRAPH → FUNCTION NAME MAP above for all function names.
Control flow (IF, EVALUATE, loops, PERFORM order) comes from the COBOL source below. PERFORM REFERENCES only lists what each paragraph calls.

${TAIL_RULES}

### OUTPUT CONTRACT (MANDATORY)
The output must:
1. Start with: ws = { ... } containing ALL variables (imports and helpers are already provided above your code)
2. Contain one function per COBOL paragraph
3. Contain no extra functions
4. End with: if __name__ == "__main__": calling the main paragraph

COBOL:
${cobolCode}

Python:`;
}


function generateChunkPrompt({ fileContext, context, chunkText, index, total }) {
  return `You are a COBOL-to-Python migration engine. Output only valid Python code. No comments, no explanations, no markdown.

${fileContext}${context}

## TASK
You are translating PART ${index} of ${total} of a larger COBOL program. Translate ONLY the COBOL paragraphs given below into Python functions that preserve exact behavior and output. The shared dictionary ws (already declared), the other parts and the program entry point are produced by the tool: do NOT declare ws, do NOT write imports, do NOT write an entry point, and do NOT define any function that is not listed under FUNCTIONS TO WRITE.

${STRICT_MODE}

## RULES

### Shared state
All variables live in the dictionary ws, already declared by the tool exactly as in the DATA STRUCTURE above. Use ws["NAME"] for every COBOL field. NEVER create a variable that is not in the DATA STRUCTURE and never substitute a missing one with a similar key.

${NUMERIC_RULES}

### Control flow
- PERFORM X becomes a call X() (use the function names in this prompt). PERFORM X THRU Y calls every paragraph of the range in source order (see PERFORM REFERENCES). Loops (UNTIL, VARYING, TIMES) keep the exact COBOL condition.
- STOP RUN, GOBACK and EXIT PROGRAM become raise SystemExit. EXIT and CONTINUE become pass.

${TAIL_RULES}

### OUTPUT CONTRACT (MANDATORY)
Output exactly one Python function per paragraph listed under FUNCTIONS TO WRITE, with the listed names, in that order, and nothing else (no ws declaration, no imports, no entry point).

COBOL paragraphs of this part:
${chunkText}

Python:`;
}

module.exports = { generatePrompt, generateChunkPrompt };
