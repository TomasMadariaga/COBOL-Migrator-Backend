// Cabecera fija que se antepone a todo el Python generado.
//
// La aritmética de COBOL (decimales de precisión fija, truncamiento, redondeo,
// desborde de PIC) vive aquí, escrita una sola vez y probada contra GnuCOBOL,
// en lugar de pedirle al modelo que la reinvente en cada traducción.
const PY_RUNTIME_HEADER = `from decimal import Decimal, ROUND_DOWN, ROUND_HALF_UP, getcontext

getcontext().prec = 64


def cobol_store(value, digits, decimals=0, signed=False, rounded=False):
    """Guarda un valor en un campo numerico PIC como lo hace COBOL."""
    if isinstance(value, float):
        value = Decimal(repr(value))
    elif not isinstance(value, Decimal):
        value = Decimal(value)
    rounding = ROUND_HALF_UP if rounded else ROUND_DOWN
    value = value.quantize(Decimal(1).scaleb(-decimals), rounding=rounding)
    magnitude = abs(value) % (Decimal(10) ** (digits - decimals))
    if signed and value < 0 and magnitude != 0:
        return -magnitude
    return magnitude


def cobol_fits(value, digits, decimals=0, signed=False, rounded=False):
    if isinstance(value, float):
        value = Decimal(repr(value))
    elif not isinstance(value, Decimal):
        value = Decimal(value)
    rounding = ROUND_HALF_UP if rounded else ROUND_DOWN
    try:
        value = value.quantize(Decimal(1).scaleb(-decimals), rounding=rounding)
    except ArithmeticError:
        return False
    return abs(value) < Decimal(10) ** (digits - decimals)


def cobol_alpha(value, length):
    """Campo alfanumerico: longitud fija, relleno con espacios."""
    return str(value)[:length].ljust(length)


def cobol_display(value, digits, decimals=0, signed=False):
    """Formato de DISPLAY de un campo numerico (comportamiento de GnuCOBOL)."""
    value = cobol_store(value, digits, decimals, signed)
    int_digits = digits - decimals
    text = format(abs(value).quantize(Decimal(1).scaleb(-decimals)), "f")
    int_part, _, frac = text.partition(".")
    int_part = int_part.rjust(int_digits, "0") if int_digits > 0 else ""
    out = int_part + ("." + frac if decimals else "")
    if signed:
        out = ("-" if value < 0 else "+") + out
    return out


def cobol_edit(value, pic):
    if isinstance(value, float):
        value = Decimal(repr(value))
    elif not isinstance(value, Decimal):
        value = Decimal(value)
    text = str(pic).upper()
    expanded = ""
    i = 0
    while i < len(text):
        if i + 1 < len(text) and text[i + 1] == "(":
            close = text.index(")", i)
            expanded += text[i] * int(text[i + 2:close])
            i = close + 1
        else:
            expanded += text[i]
            i += 1
    body = expanded
    trailer = ""
    if body.endswith("CR") or body.endswith("DB"):
        trailer, body = body[-2:], body[:-2]
    elif body.endswith("+") or body.endswith("-"):
        trailer, body = body[-1], body[:-1]
    lead = ""
    zone = 0
    if body and body[0] in "$+-":
        sign = body[0]
        j = 0
        while j < len(body) and body[j] in sign + ",B0/":
            j += 1
        while j > 0 and body[j - 1] != sign:
            j -= 1
        if body[:j].count(sign) >= 2:
            zone = j
        else:
            lead, body = sign, body[1:]
    if lead in "+-" and lead and trailer:
        raise NotImplementedError("PIC with leading and trailing sign: " + str(pic))
    if zone and body[0] in "+-" and trailer:
        raise NotImplementedError("PIC with floating and trailing sign: " + str(pic))
    cells = []
    marker = body[0] if zone else None
    for n, ch in enumerate(body[:zone]):
        if n == 0:
            cells.append(("M", ch))
        elif ch == marker:
            cells.append(("FD", ch))
        else:
            cells.append(("INS", ch))
    for ch in body[zone:]:
        if ch == "9":
            cells.append(("9", ch))
        elif ch in "Z*":
            cells.append(("Z", ch))
        elif ch in ",B0/":
            cells.append(("INS", ch))
        elif ch == ".":
            cells.append(("DP", ch))
        elif ch == "V":
            cells.append(("V", ""))
        else:
            raise NotImplementedError("PIC symbol " + ch + " in " + str(pic))
    kinds = [kind for kind, _ in cells]
    symbols = body[zone:]
    if kinds.count("DP") + kinds.count("V") > 1:
        raise NotImplementedError("PIC with several decimal points: " + str(pic))
    if "Z" in symbols and "*" in symbols:
        raise NotImplementedError("PIC mixing Z and *: " + str(pic))
    if zone and ("Z" in symbols or "*" in symbols):
        raise NotImplementedError("PIC mixing floating symbols and Z/*: " + str(pic))
    n_int = n_dec = 0
    after_point = False
    for kind, _ in cells:
        if kind in ("DP", "V"):
            after_point = True
        elif kind in ("FD", "Z", "9"):
            if after_point:
                if kind == "Z":
                    raise NotImplementedError("Z or * after the decimal point: " + str(pic))
                n_dec += 1
            else:
                n_int += 1
    pad = "*" if "*" in symbols else " "
    scaled = abs(value).quantize(Decimal(1).scaleb(-n_dec), rounding=ROUND_DOWN)
    int_text, _, frac_text = format(scaled, "f").partition(".")
    ints = int_text.rjust(n_int, "0")[-n_int:] if n_int else ""
    decs = frac_text.ljust(n_dec, "0")[:n_dec]
    negative = value < 0 and scaled != 0
    first_digit = next((kind for kind in kinds if kind in ("FD", "Z", "9")), None)
    suppress = first_digit in ("FD", "Z")
    out = []
    k = m = 0
    after_point = False
    for kind, ch in cells:
        if kind == "M":
            out.append(" ")
        elif kind in ("FD", "Z", "9"):
            if after_point:
                out.append(decs[m])
                m += 1
            else:
                digit = ints[k]
                k += 1
                if kind != "9" and suppress and digit == "0":
                    out.append(pad)
                else:
                    suppress = False
                    out.append(digit)
        elif kind == "INS":
            out.append(pad if suppress else (" " if ch == "B" else ch))
        else:
            after_point = True
            suppress = False
            out.append(ch)
    if zone:
        mark = "$" if marker == "$" else ("-" if negative else ("+" if marker == "+" else " "))
        shown = [idx for idx in range(1, zone) if cells[idx][0] == "FD" and out[idx].isdigit()]
        fds = [idx for idx in range(1, zone) if cells[idx][0] == "FD"]
        out[(shown[0] - 1) if shown else fds[-1]] = mark
    prefix = ""
    if lead == "$":
        prefix = "$"
    elif lead == "+":
        prefix = "-" if negative else "+"
    elif lead == "-":
        prefix = "-" if negative else " "
    suffix = ""
    if trailer in ("CR", "DB"):
        suffix = trailer if negative else "  "
    elif trailer == "+":
        suffix = "-" if negative else "+"
    elif trailer == "-":
        suffix = "-" if negative else " "
    return prefix + "".join(out) + suffix`;

// Nombres que el modelo puede usar sin importarlos ni redefinirlos.
const RUNTIME_NAMES = ["Decimal", "ROUND_DOWN", "ROUND_HALF_UP", "cobol_store", "cobol_alpha", "cobol_display", "cobol_edit", "cobol_fits"];

module.exports = { PY_RUNTIME_HEADER, RUNTIME_NAMES };
