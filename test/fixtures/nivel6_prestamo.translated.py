ws = {
    "PRESTAMO": {
        "SALDO": Decimal("12000.00"),
        "TASA_MENSUAL": Decimal("0.0100"),
        "CUOTA": Decimal("2100.00"),
    },
    "PERIODO": Decimal("0"),
    "INTERES": Decimal("0"),
    "AMORTIZACION": Decimal("0"),
    "PAGO_REAL": Decimal("0"),
    "TOTAL_INTERES": Decimal("0"),
    "TOTAL_PAGADO": Decimal("0"),
    "SALDO_ED": cobol_edit(Decimal("0"), "ZZ,ZZ9.99"),
    "INTERES_ED": cobol_edit(Decimal("0"), "ZZ,ZZ9.99"),
    "PAGO_ED": cobol_edit(Decimal("0"), "ZZ,ZZ9.99"),
    "ESTADO": " " * 10,
    "RIESGO": Decimal("0"),
}


def MAIN_PARA():
    while not (ws["PRESTAMO"]["SALDO"] <= 0 or ws["PERIODO"] >= 12):
        PROCESAR_PERIODO()
        MOSTRAR_LINEA()
    CIERRE()


def PROCESAR_PERIODO():
    ws["PERIODO"] = cobol_store(ws["PERIODO"] + 1, digits=2, decimals=0, signed=False)
    ws["INTERES"] = cobol_store(ws["PRESTAMO"]["SALDO"] * ws["PRESTAMO"]["TASA_MENSUAL"], digits=7, decimals=2, signed=False, rounded=True)
    if ws["PRESTAMO"]["SALDO"] + ws["INTERES"] <= ws["PRESTAMO"]["CUOTA"]:
        ws["PAGO_REAL"] = cobol_store(ws["PRESTAMO"]["SALDO"] + ws["INTERES"], digits=9, decimals=2, signed=False)
    else:
        ws["PAGO_REAL"] = cobol_store(ws["PRESTAMO"]["CUOTA"], digits=9, decimals=2, signed=False)
    ws["AMORTIZACION"] = cobol_store(ws["PAGO_REAL"] - ws["INTERES"], digits=9, decimals=2, signed=True)
    ws["PRESTAMO"]["SALDO"] = cobol_store(ws["PRESTAMO"]["SALDO"] - ws["AMORTIZACION"], digits=9, decimals=2, signed=True)
    ws["TOTAL_INTERES"] = cobol_store(ws["TOTAL_INTERES"] + ws["INTERES"], digits=9, decimals=2, signed=False)
    ws["TOTAL_PAGADO"] = cobol_store(ws["TOTAL_PAGADO"] + ws["PAGO_REAL"], digits=9, decimals=2, signed=False)


def MOSTRAR_LINEA():
    ws["PAGO_ED"] = cobol_edit(ws["PAGO_REAL"], "ZZ,ZZ9.99")
    ws["INTERES_ED"] = cobol_edit(ws["INTERES"], "ZZ,ZZ9.99")
    ws["SALDO_ED"] = cobol_edit(ws["PRESTAMO"]["SALDO"], "ZZ,ZZ9.99")
    print("PERIODO ", cobol_display(ws["PERIODO"], digits=2, decimals=0, signed=False), " PAGO ", ws["PAGO_ED"], " INT ", ws["INTERES_ED"], " SALDO ", ws["SALDO_ED"], sep="")


def CIERRE():
    if ws["PRESTAMO"]["SALDO"] == 0:
        ws["ESTADO"] = cobol_alpha("LIQUIDADO", 10)
    else:
        ws["ESTADO"] = cobol_alpha("PENDIENTE", 10)
    if ws["ESTADO"] == cobol_alpha("LIQUIDADO", 10):
        print("PRESTAMO LIQUIDADO EN ", cobol_display(ws["PERIODO"], digits=2, decimals=0, signed=False), " PERIODOS", sep="")
    else:
        print("PRESTAMO PENDIENTE")
    print("TOTAL INTERES: ", cobol_display(ws["TOTAL_INTERES"], digits=9, decimals=2, signed=False), sep="")
    print("TOTAL PAGADO:  ", cobol_display(ws["TOTAL_PAGADO"], digits=9, decimals=2, signed=False), sep="")
    try:
        value = ws["TOTAL_INTERES"] * 10
        size_error = not cobol_fits(value, digits=3, decimals=0, signed=False, rounded=False)
    except ArithmeticError:
        size_error = True
    if size_error:
        print("RIESGO: DESBORDE")
    else:
        ws["RIESGO"] = cobol_store(value, digits=3, decimals=0, signed=False, rounded=False)
        print("RIESGO: ", cobol_display(ws["RIESGO"], digits=3, decimals=0, signed=False), sep="")


if __name__ == "__main__":
    MAIN_PARA()
