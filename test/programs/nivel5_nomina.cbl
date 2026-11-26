       IDENTIFICATION DIVISION.
       PROGRAM-ID. NIVEL5.
       DATA DIVISION.
       WORKING-STORAGE SECTION.
       01 TABLA-EMP.
          05 EMP OCCURS 4 TIMES.
             10 EMP-NOMBRE   PIC X(8).
             10 EMP-HORAS    PIC 9(3)V9.
             10 EMP-TARIFA   PIC 9(3)V99.
             10 EMP-TIPO     PIC X.
                88 ES-FIJO       VALUE "F".
                88 ES-TEMPORAL   VALUE "T".
             10 EMP-BRUTO    PIC 9(6)V99.
             10 EMP-NETO     PIC 9(6)V99.
       01 I              PIC 9      VALUE 0.
       01 HORAS-EXTRA    PIC 9(3)V9 VALUE 0.
       01 TASA-IMP       PIC 9V99   VALUE 0.
       01 BONO           PIC 9(4)V99 VALUE 0.
       01 TOTAL-BRUTO    PIC 9(7)V99 VALUE 0.
       01 TOTAL-NETO     PIC 9(7)V99 VALUE 0.
       PROCEDURE DIVISION.
       MAIN-PARA.
           PERFORM CARGAR-DATOS THRU CARGAR-FIN.
           PERFORM VARYING I FROM 1 BY 1 UNTIL I > 4
               PERFORM CALCULAR-EMP
               PERFORM MOSTRAR-EMP
           END-PERFORM.
           DISPLAY "TOTAL BRUTO: " TOTAL-BRUTO.
           DISPLAY "TOTAL NETO:  " TOTAL-NETO.
           STOP RUN.
       CARGAR-DATOS.
           MOVE "ANA"    TO EMP-NOMBRE(1).
           MOVE 45.5     TO EMP-HORAS(1).
           MOVE 32.50    TO EMP-TARIFA(1).
           MOVE "F"      TO EMP-TIPO(1).
           MOVE "BRUNO"  TO EMP-NOMBRE(2).
           MOVE 38.0     TO EMP-HORAS(2).
           MOVE 28.75    TO EMP-TARIFA(2).
           MOVE "T"      TO EMP-TIPO(2).
       CARGAR-MAS.
           MOVE "CARLA"  TO EMP-NOMBRE(3).
           MOVE 40.0     TO EMP-HORAS(3).
           MOVE 55.00    TO EMP-TARIFA(3).
           MOVE "F"      TO EMP-TIPO(3).
           MOVE "DIEGO"  TO EMP-NOMBRE(4).
           MOVE 52.3     TO EMP-HORAS(4).
           MOVE 61.40    TO EMP-TARIFA(4).
           MOVE "T"      TO EMP-TIPO(4).
       CARGAR-FIN.
           EXIT.
       CALCULAR-EMP.
           IF EMP-HORAS(I) > 40
               COMPUTE HORAS-EXTRA = EMP-HORAS(I) - 40
           ELSE
               MOVE 0 TO HORAS-EXTRA
           END-IF.
           COMPUTE EMP-BRUTO(I) ROUNDED =
               (EMP-HORAS(I) - HORAS-EXTRA) * EMP-TARIFA(I)
               + HORAS-EXTRA * EMP-TARIFA(I) * 1.5.
           MOVE 0 TO BONO.
           IF ES-FIJO(I)
               COMPUTE BONO ROUNDED = EMP-BRUTO(I) * 0.035
           END-IF.
           ADD BONO TO EMP-BRUTO(I).
           EVALUATE TRUE
               WHEN EMP-BRUTO(I) > 3500
                   MOVE 0.25 TO TASA-IMP
               WHEN EMP-BRUTO(I) > 2000
                   MOVE 0.15 TO TASA-IMP
               WHEN OTHER
                   MOVE 0.05 TO TASA-IMP
           END-EVALUATE.
           COMPUTE EMP-NETO(I) ROUNDED =
               EMP-BRUTO(I) - EMP-BRUTO(I) * TASA-IMP.
           ADD EMP-BRUTO(I) TO TOTAL-BRUTO.
           ADD EMP-NETO(I) TO TOTAL-NETO.
       MOSTRAR-EMP.
           DISPLAY EMP-NOMBRE(I) " BRUTO " EMP-BRUTO(I)
                   " NETO " EMP-NETO(I).
