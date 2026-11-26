// Interpreta una cláusula PIC.
//   numeric : S9(7)V99  -> { kind, digits (total), decimals, signed }
//   alpha   : X(10), A(5), mezcla de 9/X
//   edited  : ZZ9.99, $9,999, -9(5), etc. (campos de edición: se marcan como riesgo)
//   group   : sin PIC
function expandPic(pic) {
  return pic.replace(/(.)\((\d+)\)/g, (_, ch, n) => ch.repeat(Number(n)));
}

function parsePic(picRaw) {
  if (!picRaw) return { kind: "group" };

  const pic = String(picRaw).toUpperCase().replace(/\.$/, "");
  const expanded = expandPic(pic);

  const numeric = /^(S)?(9*)(?:V(9*))?$/.exec(expanded);
  if (numeric && (numeric[2] || numeric[3])) {
    const decimals = (numeric[3] || "").length;
    const digits = numeric[2].length + decimals;
    return { kind: "numeric", digits, decimals, signed: Boolean(numeric[1]), length: digits };
  }

  if (/^[XAN9]+$/.test(expanded) && /[XAN]/.test(expanded)) {
    return { kind: "alpha", length: expanded.length };
  }

  return { kind: "edited", length: expanded.replace(/[VS]/g, "").length, pic: expanded };
}

// Debe coincidir con los PIC que cobol_edit (runtime Python) acepta; si no, cobol_edit lanza NotImplementedError.
function isEditPicSupported(pic) {
  let body = expandPic(String(pic).toUpperCase());
  let trailer = "";
  if (/(CR|DB)$/.test(body)) {
    trailer = body.slice(-2);
    body = body.slice(0, -2);
  } else if (/[+-]$/.test(body)) {
    trailer = body.slice(-1);
    body = body.slice(0, -1);
  }

  let lead = "";
  let zone = 0;
  if (body && "$+-".includes(body[0])) {
    const sign = body[0];
    let j = 0;
    while (j < body.length && (sign + ",B0/").includes(body[j])) j++;
    while (j > 0 && body[j - 1] !== sign) j--;
    if ([...body.slice(0, j)].filter((c) => c === sign).length >= 2) zone = j;
    else {
      lead = sign;
      body = body.slice(1);
    }
  }
  if (lead && "+-".includes(lead) && trailer) return false;
  if (zone && "+-".includes(body[0]) && trailer) return false;

  const rest = body.slice(zone);
  if (!/^[9Z*,.B0/V]*$/.test(rest)) return false;
  const points = (rest.match(/[.V]/g) || []).length;
  if (points > 1) return false;
  if (rest.includes("Z") && rest.includes("*")) return false;
  if (zone && /[Z*]/.test(rest)) return false;
  const afterPoint = points ? rest.slice(rest.search(/[.V]/) + 1) : "";
  if (/[Z*]/.test(afterPoint)) return false;
  return true;
}

module.exports = { parsePic, expandPic, isEditPicSupported };
