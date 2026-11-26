       IDENTIFICATION DIVISION.
       PROGRAM-ID. NIVEL4.
       DATA DIVISION.
       WORKING-STORAGE SECTION.
       01 TABLA-NOTAS.
          05 NOTA        PIC 9(2)V9 OCCURS 6 TIMES.
       01 IDX            PIC 99     VALUE 0.
       01 SUMA           PIC 9(4)V9 VALUE 0.
       01 PROMEDIO       PIC 9(2)V99 VALUE 0.
       01 MAXIMA         PIC 9(2)V9 VALUE 0.
       01 MINIMA         PIC 9(2)V9 VALUE 99.9.
       01 SOBRE-PROM     PIC 99     VALUE 0.
       PROCEDURE DIVISION.
       MAIN-PARA.
           PERFORM CARGAR-NOTAS.
           PERFORM VARYING IDX FROM 1 BY 1 UNTIL IDX > 6
               ADD NOTA(IDX) TO SUMA
               IF NOTA(IDX) > MAXIMA
                   MOVE NOTA(IDX) TO MAXIMA
               END-IF
               IF NOTA(IDX) < MINIMA
                   MOVE NOTA(IDX) TO MINIMA
               END-IF
               DISPLAY "NOTA " IDX ": " NOTA(IDX)
           END-PERFORM.
           COMPUTE PROMEDIO ROUNDED = SUMA / 6.
           PERFORM VARYING IDX FROM 1 BY 1 UNTIL IDX > 6
               IF NOTA(IDX) > PROMEDIO
                   ADD 1 TO SOBRE-PROM
               END-IF
           END-PERFORM.
           DISPLAY "SUMA:     " SUMA.
           DISPLAY "PROMEDIO: " PROMEDIO.
           DISPLAY "MAXIMA:   " MAXIMA.
           DISPLAY "MINIMA:   " MINIMA.
           DISPLAY "SOBRE EL PROMEDIO: " SOBRE-PROM.
           STOP RUN.
       CARGAR-NOTAS.
           MOVE 7.5  TO NOTA(1).
           MOVE 9.0  TO NOTA(2).
           MOVE 4.5  TO NOTA(3).
           MOVE 8.0  TO NOTA(4).
           MOVE 6.1  TO NOTA(5).
           MOVE 10.0 TO NOTA(6).
