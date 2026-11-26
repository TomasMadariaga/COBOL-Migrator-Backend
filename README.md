# COBOL Migrator — backend

Traduce programas COBOL a Python usando un modelo de lenguaje, **sin perder la aritmética decimal de COBOL**
y **avisando cuando algo no se puede traducir con fidelidad** en lugar de inventarlo.

La idea central: un LLM solo no alcanza para migrar COBOL, porque produce código que *parece* correcto pero cambia el
comportamiento (redondeos, desbordes, formatos de salida). Este proyecto rodea al modelo con un analizador, un runtime
de aritmética decimal y validaciones automáticas, y mide el resultado comparándolo contra **GnuCOBOL real**.

## Cómo funciona

```
COBOL ─► Análisis ─► Contexto + prompt ─► Modelo ─► Validación del Python ─► Python + avisos
          │                                  ▲              │
          │ (programas grandes: por partes)  └── 1 reintento con el detalle del problema
          ▼
   estructura de datos, párrafos, riesgos
```

1. **Análisis propio** del fuente (formato fijo o libre): `WORKING-STORAGE` como árbol de datos (grupos, `OCCURS`, niveles 88,
   `PIC`), párrafos, `PERFORM`, y un reporte de riesgos.
2. **Contexto estructurado**: al modelo no se le pasa solo el COBOL; recibe la estructura de datos con la firma exacta que
   debe usar cada campo (`digits`, `decimals`, `signed`, longitud, `PIC` de edición).
3. **Runtime en Python** (`src/pythonRuntime.js`), antepuesto a todo resultado: `cobol_store` (truncado, `ROUNDED`,
   desborde, signo), `cobol_display`, `cobol_alpha`, `cobol_edit` (campos editados) y `cobol_fits` (`ON SIZE ERROR`).
   Está verificado contra GnuCOBOL.
4. **Validación del Python generado** (con `ast`): sintaxis y errores típicos del modelo. Si encuentra un problema,
   le pide al modelo **una** corrección con el detalle; si no se puede, entrega el primer resultado **con un aviso**.
5. **Programas grandes** (que no entran en una llamada): se traducen por partes. El servidor genera `ws` y el punto de
   entrada, y el modelo traduce grupos de párrafos con el contexto de los campos que usan.

## Resultados medidos

Con `openai/gpt-oss-120b` en el **plan gratuito de Groq**, comparando la salida del Python contra la de GnuCOBOL 3.1.2:

| Prueba | Resultado |
|---|---|
| 6 programas de prueba de dificultad creciente, 2 corridas cada uno (`test/programs/`) | **12/12** con salida idéntica |
| Los mismos 6 programas forzados en modo por partes | **6/6** |
| Programa sintético de 430 líneas, 41 párrafos, 61 campos (`test/programs-big/`) | **1/1** |
| Programa externo `CALC-INTEREST` | correcto (revisado a mano) |

**Cómo leer estos números, con honestidad:**

- Son pocas corridas por programa, y los modelos no son deterministas.
- Los 7 primeros programas los escribió el autor, dentro de lo que la herramienta soporta. **No demuestran** que funcione
  con COBOL de producción, que suele traer archivos, `COPY`, `REDEFINES`, etc. (ver límites).
- Una salida idéntica con las entradas de prueba **no garantiza** que la traducción sea correcta con otras entradas.

### Errores del modelo que aparecieron y quedaron cubiertos

Durante el desarrollo el modelo cometió errores sutiles que producían Python válido pero con otro comportamiento.
Cada uno tiene ahora una comprobación automática y un test de regresión:

- Llamar a `cobol_display()` y descartar el resultado (el `DISPLAY` no imprimía el número).
- Pasar `digits` equivocado (copiado de un ejemplo) y mostrar `08753.50` en vez de `0008753.50`.
- Aplicar el patrón de `ON SIZE ERROR` a una sentencia que no lo tiene (el campo no desbordaba como en COBOL).
- Comparar un campo alfanumérico con un literal sin rellenar (`== "LIQUIDADO"` contra un `PIC X(10)`): siempre falso.

## Qué soporta

**Verificado con programas de prueba contra GnuCOBOL:**

- Datos: `PIC` numéricos con signo y decimales implícitos (`S9(7)V99`), alfanuméricos, **campos numéricos editados**
  (`Z 9 * , . B 0 / $ + - CR DB`), grupos anidados, tablas `OCCURS` (también de grupos), niveles 77 y 88,
  `VALUE` (números, literales, figurativas).
- Procedimiento: párrafos, `PERFORM` (simple, `THRU`, `UNTIL`, `VARYING`, `n TIMES`), `IF/ELSE`, `EVALUATE`, `MOVE`,
  `COMPUTE`/`ADD`/`SUBTRACT`/`MULTIPLY` con `ROUNDED` y `ON SIZE ERROR`, `DISPLAY`, `STOP RUN`.
- Aritmética: truncado, redondeo, desborde de `PIC`, signo, división por cero.

Otras sentencias las puede traducir el modelo, pero **no están verificadas**.

**Detectado y avisado, pero no traducido** (queda como `raise NotImplementedError(...)` o como aviso):
`GO TO`, `ALTER`, `COPY`, `REDEFINES`, archivos (`FD`, `SELECT`, `OPEN`), `EXEC SQL/CICS`, `CALL`,
`STRING`/`UNSTRING`/`INSPECT`, `SORT`/`MERGE`/`SEARCH`, `LINKAGE`, `OCCURS DEPENDING ON`, nivel 66,
varios programas en un archivo y campos editados con símbolos no soportados.

## Límites conocidos

- **Si el párrafo principal no termina con `STOP RUN`/`GOBACK`**, COBOL sigue ejecutando el párrafo siguiente. La
  traducción no lo reproduce y todavía no se detecta como riesgo.
- **`DISPLAY` de campos numéricos replica a GnuCOBOL** (con punto decimal y signo). En un mainframe IBM el formato es otro.
- **Plan gratuito de Groq**: 8000 tokens por minuto y 200.000 por día. Los programas grandes se traducen por partes,
  con más llamadas y más tiempo (varios minutos). Un programa de miles de líneas puede consumir buena parte del día.
- **No se divide en partes** un programa con `SECTION` en la `PROCEDURE DIVISION`; se intenta en una sola llamada.
- Sin entradas externas: no hay `ACCEPT` ni lectura de archivos en los programas verificados.

## Requisitos

- **Node.js 20 o superior** (probado con 22).
- **Python 3** en el servidor: valida el resultado. Sin Python el servidor funciona, pero **no verifica** (lo avisa con
  `SYNTAX_NOT_CHECKED`) y los reintentos automáticos no actúan.
- GnuCOBOL es **opcional**: solo lo usan 2 tests. Las salidas de referencia ya están guardadas en `test/`.

## Instalación

```bash
npm install
cp .env.example .env      # en Windows: copy .env.example .env
npm run dev
```

Configuración mínima y gratuita con Groq:

```ini
PRIMARY_PROVIDER=groq
GROQ_API_KEY=tu_clave
GROQ_MODEL=openai/gpt-oss-120b
FALLBACK_ENABLED=false
```

> `deepseek/deepseek-v3.2` en OpenRouter (el valor por defecto de `OPENROUTER_MODEL`) **es de pago**. Si dejás una clave
> de OpenRouter y el respaldo activo, un error 429 de Groq puede terminar cobrándote: por eso `FALLBACK_ENABLED=false`.

## API

| Método y ruta | Descripción |
|---|---|
| `POST /text` | Cuerpo JSON `{ "code": "<COBOL>" }`. Responde `{ translatedCode, model, warnings }`. |
| `POST /file` | `multipart/form-data` con el campo `file`. Responde el `.py`; el modelo y los códigos de aviso van en los headers `X-Translation-Model` y `X-Translation-Warnings`. |
| `GET /health` | `{ "ok": true }`, sin autenticación. |

Cada aviso es `{ level, code, message }`. Códigos de estado: `400` (no es COBOL, falta el archivo, JSON inválido),
`401` (clave de acceso), `413` (demasiado grande), `422` (respuesta cortada o Python con errores de sintaxis; el
cuerpo trae el detalle), `429` (límite de pedidos del servidor), `502` (proveedor de IA no disponible), `500`.

## Variables de entorno

| Variable | Por defecto | Descripción |
|---|---|---|
| `PRIMARY_PROVIDER` | `openrouter` | `groq` u `openrouter`. |
| `GROQ_API_KEY` / `GROQ_MODEL` | — / `openai/gpt-oss-120b` | Proveedor Groq. |
| `GROQ_REASONING_EFFORT` | `low` | Solo para modelos `gpt-oss`. |
| `GROQ_TPM_LIMIT` | `8000` | Tokens por minuto de tu plan de Groq. |
| `OPENROUTER_API_KEY` / `OPENROUTER_MODEL` | — / `deepseek/deepseek-v3.2` | Proveedor OpenRouter (de pago). |
| `FALLBACK_ENABLED` | `true` | Usa el otro proveedor solo ante fallos temporales, y solo si tiene clave. Queda avisado en la respuesta. |
| `QUOTA_RETRIES` | `2` | Reintentos al recibir un 429 por límite por minuto (espera lo que indique el proveedor). |
| `QUOTA_MAX_WAIT_MS` / `QUOTA_MARGIN_MS` | `65000` / `500` | Espera máxima por reintento (más que eso, como el tope diario, no se espera) y margen. |
| `CHUNK_MODE` | `auto` | `auto` (solo si no entra en una llamada), `always` o `never`. |
| `CHUNK_TARGET_TOKENS` | `1200` (Groq) / `3000` | Tamaño de COBOL por parte. |
| `MAX_OUTPUT_TOKENS` | `8192` | Tope de la respuesta del modelo. |
| `MAX_FILE_BYTES` | `500000` | Tamaño máximo del COBOL. |
| `PROVIDER_TIMEOUT_MS` / `SERVER_TIMEOUT_MS` | `90000` / `900000` | Timeout por llamada al modelo y del servidor. |
| `PORT` | `3000` | Puerto. |
| `CLIENT_URL` | — | Origen permitido por CORS (además de `http://localhost:5173`). |
| `API_URL` | — | Solo se muestra en el mensaje de arranque del servidor. |
| `TRUST_PROXY` | — | Si se despliega detrás de un proxy (por ejemplo `1`). |
| `API_ACCESS_KEY` | — | Si se define, exige el header `X-API-Key`. |
| `RATE_LIMIT_MAX` / `RATE_LIMIT_WINDOW_MS` | `20` / `60000` | Pedidos por ventana y por IP (`0` = desactivado). |
| `PYTHON_BIN` | autodetectado | Ruta de Python para validar el resultado. |

## Comandos

```bash
npm run dev        # servidor
npm test           # 102 tests (2 requieren GnuCOBOL y se omiten si no está)
npm run verify     # traduce los programas de prueba con tu modelo y compara contra la salida esperada
```

`npm run verify` usa el mismo proveedor y modelo que tu `.env` y guarda el Python generado, su salida y un
`resultados.json` en `verify-output/<fecha>/`. Opciones:

```bash
npm run verify -- --only nivel2          # un solo programa
npm run verify -- --runs 2               # repite cada programa para medir estabilidad
npm run verify -- --dir test/programs-big   # el programa grande (se traduce por partes)
npm run verify -- --delay 15             # espera entre traducciones (por defecto 45 s, por el límite de Groq)
```

Para probar el modo por partes en los programas chicos, en PowerShell:
`$env:CHUNK_MODE="always"; $env:CHUNK_TARGET_TOKENS="400"; npm run verify`

Terminan con código `1` si alguna traducción no coincide, así que sirven en CI. Para tus propios programas, poné
`tu_programa.cbl` y `esperado/tu_programa.txt` (la salida correcta, por ejemplo la de GnuCOBOL) en una carpeta.

## Estructura

```
src/
  cobolParser/      análisis: formato fijo/libre, WORKING-STORAGE, párrafos, riesgos, contexto
  controllers/      prompt, proveedores de IA (Groq/OpenRouter), flujo de traducción
  chunking.js       traducción por partes y generación de `ws`
  pythonRuntime.js  runtime Decimal que se antepone al resultado
  validatePython.js comprobaciones sobre el Python generado
scripts/verify.js   comando de verificación
test/               tests; las salidas de referencia (fixtures) vienen de GnuCOBOL 3.1.2
```

## Seguridad

- Si el frontend envía `X-API-Key`, esa clave **queda visible en el navegador**: sirve para uso servidor a servidor, no
  como protección de una demo pública. Para una demo pública apoyate en el límite de pedidos y en un tope de gasto en el
  proveedor.
- Nunca pongas claves secretas en variables `VITE_*` del frontend.
- Asegurate de que `.env` esté en tu `.gitignore` y no lo subas al repositorio.

## Licencia

ISC.
