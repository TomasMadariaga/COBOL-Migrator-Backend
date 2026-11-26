       IDENTIFICATION DIVISION.
       PROGRAM-ID. GRANDE.
       DATA DIVISION.
       WORKING-STORAGE SECTION.
       01 CAMPO1  PIC 9(7)V99 VALUE 3.
       01 CAMPO2  PIC 9(7)V99 VALUE 6.
       01 CAMPO3  PIC 9(7)V99 VALUE 9.
       01 CAMPO4  PIC 9(7)V99 VALUE 12.
       01 CAMPO5  PIC 9(7)V99 VALUE 15.
       01 CAMPO6  PIC 9(7)V99 VALUE 18.
       01 CAMPO7  PIC 9(7)V99 VALUE 21.
       01 CAMPO8  PIC 9(7)V99 VALUE 24.
       01 CAMPO9  PIC 9(7)V99 VALUE 27.
       01 CAMPO10  PIC 9(7)V99 VALUE 30.
       01 CAMPO11  PIC 9(7)V99 VALUE 33.
       01 CAMPO12  PIC 9(7)V99 VALUE 36.
       01 CAMPO13  PIC 9(7)V99 VALUE 39.
       01 CAMPO14  PIC 9(7)V99 VALUE 42.
       01 CAMPO15  PIC 9(7)V99 VALUE 45.
       01 CAMPO16  PIC 9(7)V99 VALUE 48.
       01 CAMPO17  PIC 9(7)V99 VALUE 51.
       01 CAMPO18  PIC 9(7)V99 VALUE 54.
       01 CAMPO19  PIC 9(7)V99 VALUE 57.
       01 CAMPO20  PIC 9(7)V99 VALUE 60.
       01 CAMPO21  PIC 9(7)V99 VALUE 63.
       01 CAMPO22  PIC 9(7)V99 VALUE 66.
       01 CAMPO23  PIC 9(7)V99 VALUE 69.
       01 CAMPO24  PIC 9(7)V99 VALUE 72.
       01 CAMPO25  PIC 9(7)V99 VALUE 75.
       01 CAMPO26  PIC 9(7)V99 VALUE 78.
       01 CAMPO27  PIC 9(7)V99 VALUE 81.
       01 CAMPO28  PIC 9(7)V99 VALUE 84.
       01 CAMPO29  PIC 9(7)V99 VALUE 87.
       01 CAMPO30  PIC 9(7)V99 VALUE 90.
       01 CAMPO31  PIC 9(7)V99 VALUE 93.
       01 CAMPO32  PIC 9(7)V99 VALUE 96.
       01 CAMPO33  PIC 9(7)V99 VALUE 99.
       01 CAMPO34  PIC 9(7)V99 VALUE 102.
       01 CAMPO35  PIC 9(7)V99 VALUE 105.
       01 CAMPO36  PIC 9(7)V99 VALUE 108.
       01 CAMPO37  PIC 9(7)V99 VALUE 111.
       01 CAMPO38  PIC 9(7)V99 VALUE 114.
       01 CAMPO39  PIC 9(7)V99 VALUE 117.
       01 CAMPO40  PIC 9(7)V99 VALUE 120.
       01 CAMPO41  PIC 9(7)V99 VALUE 123.
       01 CAMPO42  PIC 9(7)V99 VALUE 126.
       01 CAMPO43  PIC 9(7)V99 VALUE 129.
       01 CAMPO44  PIC 9(7)V99 VALUE 132.
       01 CAMPO45  PIC 9(7)V99 VALUE 135.
       01 CAMPO46  PIC 9(7)V99 VALUE 138.
       01 CAMPO47  PIC 9(7)V99 VALUE 141.
       01 CAMPO48  PIC 9(7)V99 VALUE 144.
       01 CAMPO49  PIC 9(7)V99 VALUE 147.
       01 CAMPO50  PIC 9(7)V99 VALUE 150.
       01 CAMPO51  PIC 9(7)V99 VALUE 153.
       01 CAMPO52  PIC 9(7)V99 VALUE 156.
       01 CAMPO53  PIC 9(7)V99 VALUE 159.
       01 CAMPO54  PIC 9(7)V99 VALUE 162.
       01 CAMPO55  PIC 9(7)V99 VALUE 165.
       01 CAMPO56  PIC 9(7)V99 VALUE 168.
       01 CAMPO57  PIC 9(7)V99 VALUE 171.
       01 CAMPO58  PIC 9(7)V99 VALUE 174.
       01 CAMPO59  PIC 9(7)V99 VALUE 177.
       01 CAMPO60  PIC 9(7)V99 VALUE 180.
       01 CONTADOR PIC 99 VALUE 0.
       PROCEDURE DIVISION.
       MAIN-PARA.
           PERFORM PARRAFO1.
           PERFORM PARRAFO2.
           PERFORM PARRAFO3.
           PERFORM PARRAFO4.
           PERFORM PARRAFO5.
           PERFORM PARRAFO6.
           PERFORM PARRAFO7.
           PERFORM PARRAFO8.
           PERFORM PARRAFO9.
           PERFORM PARRAFO10.
           PERFORM PARRAFO11.
           PERFORM PARRAFO12.
           PERFORM PARRAFO13.
           PERFORM PARRAFO14.
           PERFORM PARRAFO15.
           PERFORM PARRAFO16.
           PERFORM PARRAFO17.
           PERFORM PARRAFO18.
           PERFORM PARRAFO19.
           PERFORM PARRAFO20.
           PERFORM PARRAFO21.
           PERFORM PARRAFO22.
           PERFORM PARRAFO23.
           PERFORM PARRAFO24.
           PERFORM PARRAFO25.
           PERFORM PARRAFO26.
           PERFORM PARRAFO27.
           PERFORM PARRAFO28.
           PERFORM PARRAFO29.
           PERFORM PARRAFO30.
           PERFORM PARRAFO31.
           PERFORM PARRAFO32.
           PERFORM PARRAFO33.
           PERFORM PARRAFO34.
           PERFORM PARRAFO35.
           PERFORM PARRAFO36.
           PERFORM PARRAFO37.
           PERFORM PARRAFO38.
           PERFORM PARRAFO39.
           PERFORM PARRAFO40.
           DISPLAY "FIN " CONTADOR.
           STOP RUN.
       PARRAFO1.
           ADD 40 TO CAMPO8.
           COMPUTE CAMPO12 ROUNDED = CAMPO8 * 1.05.
           IF CAMPO8 > 100
               MOVE 0 TO CAMPO8
               ADD 1 TO CONTADOR
           END-IF.
           DISPLAY "P1: " CAMPO8 " " CAMPO12.
       PARRAFO2.
           ADD 40 TO CAMPO15.
           COMPUTE CAMPO23 ROUNDED = CAMPO15 * 1.05.
           IF CAMPO15 > 100
               MOVE 0 TO CAMPO15
               ADD 1 TO CONTADOR
           END-IF.
           DISPLAY "P2: " CAMPO15 " " CAMPO23.
       PARRAFO3.
           ADD 40 TO CAMPO22.
           COMPUTE CAMPO34 ROUNDED = CAMPO22 * 1.05.
           IF CAMPO22 > 100
               MOVE 0 TO CAMPO22
               ADD 1 TO CONTADOR
           END-IF.
           DISPLAY "P3: " CAMPO22 " " CAMPO34.
       PARRAFO4.
           ADD 40 TO CAMPO29.
           COMPUTE CAMPO45 ROUNDED = CAMPO29 * 1.05.
           IF CAMPO29 > 100
               MOVE 0 TO CAMPO29
               ADD 1 TO CONTADOR
           END-IF.
           DISPLAY "P4: " CAMPO29 " " CAMPO45.
       PARRAFO5.
           ADD 40 TO CAMPO36.
           COMPUTE CAMPO56 ROUNDED = CAMPO36 * 1.05.
           IF CAMPO36 > 100
               MOVE 0 TO CAMPO36
               ADD 1 TO CONTADOR
           END-IF.
           DISPLAY "P5: " CAMPO36 " " CAMPO56.
       PARRAFO6.
           ADD 40 TO CAMPO43.
           COMPUTE CAMPO7 ROUNDED = CAMPO43 * 1.05.
           IF CAMPO43 > 100
               MOVE 0 TO CAMPO43
               ADD 1 TO CONTADOR
           END-IF.
           DISPLAY "P6: " CAMPO43 " " CAMPO7.
       PARRAFO7.
           ADD 40 TO CAMPO50.
           COMPUTE CAMPO18 ROUNDED = CAMPO50 * 1.05.
           IF CAMPO50 > 100
               MOVE 0 TO CAMPO50
               ADD 1 TO CONTADOR
           END-IF.
           DISPLAY "P7: " CAMPO50 " " CAMPO18.
       PARRAFO8.
           ADD 40 TO CAMPO57.
           COMPUTE CAMPO29 ROUNDED = CAMPO57 * 1.05.
           IF CAMPO57 > 100
               MOVE 0 TO CAMPO57
               ADD 1 TO CONTADOR
           END-IF.
           DISPLAY "P8: " CAMPO57 " " CAMPO29.
       PARRAFO9.
           ADD 40 TO CAMPO4.
           COMPUTE CAMPO40 ROUNDED = CAMPO4 * 1.05.
           IF CAMPO4 > 100
               MOVE 0 TO CAMPO4
               ADD 1 TO CONTADOR
           END-IF.
           DISPLAY "P9: " CAMPO4 " " CAMPO40.
       PARRAFO10.
           ADD 40 TO CAMPO11.
           COMPUTE CAMPO51 ROUNDED = CAMPO11 * 1.05.
           IF CAMPO11 > 100
               MOVE 0 TO CAMPO11
               ADD 1 TO CONTADOR
           END-IF.
           DISPLAY "P10: " CAMPO11 " " CAMPO51.
       PARRAFO11.
           ADD 40 TO CAMPO18.
           COMPUTE CAMPO2 ROUNDED = CAMPO18 * 1.05.
           IF CAMPO18 > 100
               MOVE 0 TO CAMPO18
               ADD 1 TO CONTADOR
           END-IF.
           DISPLAY "P11: " CAMPO18 " " CAMPO2.
       PARRAFO12.
           ADD 40 TO CAMPO25.
           COMPUTE CAMPO13 ROUNDED = CAMPO25 * 1.05.
           IF CAMPO25 > 100
               MOVE 0 TO CAMPO25
               ADD 1 TO CONTADOR
           END-IF.
           DISPLAY "P12: " CAMPO25 " " CAMPO13.
       PARRAFO13.
           ADD 40 TO CAMPO32.
           COMPUTE CAMPO24 ROUNDED = CAMPO32 * 1.05.
           IF CAMPO32 > 100
               MOVE 0 TO CAMPO32
               ADD 1 TO CONTADOR
           END-IF.
           DISPLAY "P13: " CAMPO32 " " CAMPO24.
       PARRAFO14.
           ADD 40 TO CAMPO39.
           COMPUTE CAMPO35 ROUNDED = CAMPO39 * 1.05.
           IF CAMPO39 > 100
               MOVE 0 TO CAMPO39
               ADD 1 TO CONTADOR
           END-IF.
           DISPLAY "P14: " CAMPO39 " " CAMPO35.
       PARRAFO15.
           ADD 40 TO CAMPO46.
           COMPUTE CAMPO46 ROUNDED = CAMPO46 * 1.05.
           IF CAMPO46 > 100
               MOVE 0 TO CAMPO46
               ADD 1 TO CONTADOR
           END-IF.
           DISPLAY "P15: " CAMPO46 " " CAMPO46.
       PARRAFO16.
           ADD 40 TO CAMPO53.
           COMPUTE CAMPO57 ROUNDED = CAMPO53 * 1.05.
           IF CAMPO53 > 100
               MOVE 0 TO CAMPO53
               ADD 1 TO CONTADOR
           END-IF.
           DISPLAY "P16: " CAMPO53 " " CAMPO57.
       PARRAFO17.
           ADD 40 TO CAMPO60.
           COMPUTE CAMPO8 ROUNDED = CAMPO60 * 1.05.
           IF CAMPO60 > 100
               MOVE 0 TO CAMPO60
               ADD 1 TO CONTADOR
           END-IF.
           DISPLAY "P17: " CAMPO60 " " CAMPO8.
       PARRAFO18.
           ADD 40 TO CAMPO7.
           COMPUTE CAMPO19 ROUNDED = CAMPO7 * 1.05.
           IF CAMPO7 > 100
               MOVE 0 TO CAMPO7
               ADD 1 TO CONTADOR
           END-IF.
           DISPLAY "P18: " CAMPO7 " " CAMPO19.
       PARRAFO19.
           ADD 40 TO CAMPO14.
           COMPUTE CAMPO30 ROUNDED = CAMPO14 * 1.05.
           IF CAMPO14 > 100
               MOVE 0 TO CAMPO14
               ADD 1 TO CONTADOR
           END-IF.
           DISPLAY "P19: " CAMPO14 " " CAMPO30.
       PARRAFO20.
           ADD 40 TO CAMPO21.
           COMPUTE CAMPO41 ROUNDED = CAMPO21 * 1.05.
           IF CAMPO21 > 100
               MOVE 0 TO CAMPO21
               ADD 1 TO CONTADOR
           END-IF.
           DISPLAY "P20: " CAMPO21 " " CAMPO41.
       PARRAFO21.
           ADD 40 TO CAMPO28.
           COMPUTE CAMPO52 ROUNDED = CAMPO28 * 1.05.
           IF CAMPO28 > 100
               MOVE 0 TO CAMPO28
               ADD 1 TO CONTADOR
           END-IF.
           DISPLAY "P21: " CAMPO28 " " CAMPO52.
       PARRAFO22.
           ADD 40 TO CAMPO35.
           COMPUTE CAMPO3 ROUNDED = CAMPO35 * 1.05.
           IF CAMPO35 > 100
               MOVE 0 TO CAMPO35
               ADD 1 TO CONTADOR
           END-IF.
           DISPLAY "P22: " CAMPO35 " " CAMPO3.
       PARRAFO23.
           ADD 40 TO CAMPO42.
           COMPUTE CAMPO14 ROUNDED = CAMPO42 * 1.05.
           IF CAMPO42 > 100
               MOVE 0 TO CAMPO42
               ADD 1 TO CONTADOR
           END-IF.
           DISPLAY "P23: " CAMPO42 " " CAMPO14.
       PARRAFO24.
           ADD 40 TO CAMPO49.
           COMPUTE CAMPO25 ROUNDED = CAMPO49 * 1.05.
           IF CAMPO49 > 100
               MOVE 0 TO CAMPO49
               ADD 1 TO CONTADOR
           END-IF.
           DISPLAY "P24: " CAMPO49 " " CAMPO25.
       PARRAFO25.
           ADD 40 TO CAMPO56.
           COMPUTE CAMPO36 ROUNDED = CAMPO56 * 1.05.
           IF CAMPO56 > 100
               MOVE 0 TO CAMPO56
               ADD 1 TO CONTADOR
           END-IF.
           DISPLAY "P25: " CAMPO56 " " CAMPO36.
       PARRAFO26.
           ADD 40 TO CAMPO3.
           COMPUTE CAMPO47 ROUNDED = CAMPO3 * 1.05.
           IF CAMPO3 > 100
               MOVE 0 TO CAMPO3
               ADD 1 TO CONTADOR
           END-IF.
           DISPLAY "P26: " CAMPO3 " " CAMPO47.
       PARRAFO27.
           ADD 40 TO CAMPO10.
           COMPUTE CAMPO58 ROUNDED = CAMPO10 * 1.05.
           IF CAMPO10 > 100
               MOVE 0 TO CAMPO10
               ADD 1 TO CONTADOR
           END-IF.
           DISPLAY "P27: " CAMPO10 " " CAMPO58.
       PARRAFO28.
           ADD 40 TO CAMPO17.
           COMPUTE CAMPO9 ROUNDED = CAMPO17 * 1.05.
           IF CAMPO17 > 100
               MOVE 0 TO CAMPO17
               ADD 1 TO CONTADOR
           END-IF.
           DISPLAY "P28: " CAMPO17 " " CAMPO9.
       PARRAFO29.
           ADD 40 TO CAMPO24.
           COMPUTE CAMPO20 ROUNDED = CAMPO24 * 1.05.
           IF CAMPO24 > 100
               MOVE 0 TO CAMPO24
               ADD 1 TO CONTADOR
           END-IF.
           DISPLAY "P29: " CAMPO24 " " CAMPO20.
       PARRAFO30.
           ADD 40 TO CAMPO31.
           COMPUTE CAMPO31 ROUNDED = CAMPO31 * 1.05.
           IF CAMPO31 > 100
               MOVE 0 TO CAMPO31
               ADD 1 TO CONTADOR
           END-IF.
           DISPLAY "P30: " CAMPO31 " " CAMPO31.
       PARRAFO31.
           ADD 40 TO CAMPO38.
           COMPUTE CAMPO42 ROUNDED = CAMPO38 * 1.05.
           IF CAMPO38 > 100
               MOVE 0 TO CAMPO38
               ADD 1 TO CONTADOR
           END-IF.
           DISPLAY "P31: " CAMPO38 " " CAMPO42.
       PARRAFO32.
           ADD 40 TO CAMPO45.
           COMPUTE CAMPO53 ROUNDED = CAMPO45 * 1.05.
           IF CAMPO45 > 100
               MOVE 0 TO CAMPO45
               ADD 1 TO CONTADOR
           END-IF.
           DISPLAY "P32: " CAMPO45 " " CAMPO53.
       PARRAFO33.
           ADD 40 TO CAMPO52.
           COMPUTE CAMPO4 ROUNDED = CAMPO52 * 1.05.
           IF CAMPO52 > 100
               MOVE 0 TO CAMPO52
               ADD 1 TO CONTADOR
           END-IF.
           DISPLAY "P33: " CAMPO52 " " CAMPO4.
       PARRAFO34.
           ADD 40 TO CAMPO59.
           COMPUTE CAMPO15 ROUNDED = CAMPO59 * 1.05.
           IF CAMPO59 > 100
               MOVE 0 TO CAMPO59
               ADD 1 TO CONTADOR
           END-IF.
           DISPLAY "P34: " CAMPO59 " " CAMPO15.
       PARRAFO35.
           ADD 40 TO CAMPO6.
           COMPUTE CAMPO26 ROUNDED = CAMPO6 * 1.05.
           IF CAMPO6 > 100
               MOVE 0 TO CAMPO6
               ADD 1 TO CONTADOR
           END-IF.
           DISPLAY "P35: " CAMPO6 " " CAMPO26.
       PARRAFO36.
           ADD 40 TO CAMPO13.
           COMPUTE CAMPO37 ROUNDED = CAMPO13 * 1.05.
           IF CAMPO13 > 100
               MOVE 0 TO CAMPO13
               ADD 1 TO CONTADOR
           END-IF.
           DISPLAY "P36: " CAMPO13 " " CAMPO37.
       PARRAFO37.
           ADD 40 TO CAMPO20.
           COMPUTE CAMPO48 ROUNDED = CAMPO20 * 1.05.
           IF CAMPO20 > 100
               MOVE 0 TO CAMPO20
               ADD 1 TO CONTADOR
           END-IF.
           DISPLAY "P37: " CAMPO20 " " CAMPO48.
       PARRAFO38.
           ADD 40 TO CAMPO27.
           COMPUTE CAMPO59 ROUNDED = CAMPO27 * 1.05.
           IF CAMPO27 > 100
               MOVE 0 TO CAMPO27
               ADD 1 TO CONTADOR
           END-IF.
           DISPLAY "P38: " CAMPO27 " " CAMPO59.
       PARRAFO39.
           ADD 40 TO CAMPO34.
           COMPUTE CAMPO10 ROUNDED = CAMPO34 * 1.05.
           IF CAMPO34 > 100
               MOVE 0 TO CAMPO34
               ADD 1 TO CONTADOR
           END-IF.
           DISPLAY "P39: " CAMPO34 " " CAMPO10.
       PARRAFO40.
           ADD 40 TO CAMPO41.
           COMPUTE CAMPO21 ROUNDED = CAMPO41 * 1.05.
           IF CAMPO41 > 100
               MOVE 0 TO CAMPO41
               ADD 1 TO CONTADOR
           END-IF.
           DISPLAY "P40: " CAMPO41 " " CAMPO21.
