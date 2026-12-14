# Dashboard de logs HTTP de Cloudflare Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Un Worker de Cloudflare que ingiere los logs HTTP del bucket R2 en D1 cada minuto y sirve un dashboard dinámico protegido por Cloudflare Access.

**Architecture:** Un Worker con assets estáticos expone una API JSON de agregados sobre D1. Un Cron Trigger lee objetos nuevos del bucket, los descomprime y los inserta con idempotencia. El frontend son módulos ES en `public/` que consumen la API.

**Tech Stack:** JavaScript con JSDoc, Cloudflare Workers, D1, R2, Wrangler 4, Vitest con `@cloudflare/vitest-pool-workers`, Apache ECharts para gráficos. Los implementadores deben consultar la documentación vigente de cada librería antes de escribir código que la use.

**Spec:** `docs/superpowers/specs/2026-12-13-cf-logs-dashboard-design.md`

## Global Constraints

- Documentar el código solo con bloques JSDoc; ningún comentario narrativo ni de historial en ningún tipo de archivo.
- Archivos Markdown: cada párrafo y cada ítem en una sola línea, sin cortes duros.
- Commits en formato conventional commits, sin trailer `Co-Authored-By` ni atribución de modelo.
- Zona horaria de visualización: `America/El_Salvador`.
- Las keys S3 solo existen como secretos del Worker o en la config de `rclone`; nunca en archivos del repositorio.
- Estética propia: sin Inter, Roboto, Arial ni fuentes del sistema, sin degradados morados ni plantillas genéricas.
- Datos de desarrollo ya descargados en `data/raw/YYYYMMDD/*.log.gz`; el prefijo `00010101/` se ignora.
- Si falta `EdgeStartTimestamp` se usa `EdgeEndTimestamp`.
- No crear D1, desplegar ni tocar Access sin confirmación explícita del usuario.
- Linters y formatters solo sobre los archivos modificados, nunca sobre el proyecto entero.

## Review Focus

- Registro sin `EdgeStartTimestamp`: debe insertarse con `EdgeEndTimestamp` y no perderse (Task 1).
- Cron solapado o reintento sobre el mismo objeto: no debe duplicar filas (Task 3).
- Objetos que no son logs (`test.txt.gz`, cuerpo vacío) o con una línea JSON corrupta: se omiten sin detener el lote (Task 3).
- Campos de origen nulos en respuestas servidas desde caché: los promedios de latencia ignoran los nulos (Task 5).
- Parámetros de filtro hostiles o rangos enormes: nunca se interpolan en SQL y el rango se acota (Task 4).

---

## File Structure

- `wrangler.jsonc`: Worker, assets, binding D1 `DB`, binding R2 `LOGS`, cron `* * * * *`.
- `migrations/0001_init.sql`: tablas `requests` e `ingested_objects`.
- `src/index.js`: handlers `fetch` y `scheduled`.
- `src/lib/transform.js`: registro crudo a fila.
- `src/lib/bucket.js`: lectura del bucket (binding o S3).
- `src/ingest.js`: orquestación de la ingesta.
- `src/lib/filters.js`: parámetros de consulta a cláusula SQL.
- `src/api/*.js`: un módulo por vista.
- `public/`: `index.html`, `app.css`, `app.js`, `views/*.js`.
- `scripts/seed-local.js`: carga `data/raw` en la D1 local.
- `test/`: pruebas por módulo.

### Task 1: Esquema y transformación de registros

**Files:**
- Create: `package.json`, `wrangler.jsonc`, `vitest.config.js`, `migrations/0001_init.sql`, `src/lib/transform.js`, `test/transform.test.js`
- Run: `git init` en `cf-logs-app`

**Interfaces:**
- Produces: `toRow(record: object): RequestRow` donde `RequestRow` contiene `ts` (epoch ms), `ray_id`, `host`, `path`, `method`, `status`, `country`, `city`, `lat`, `lon`, `asn`, `ip`, `device`, `ua`, `referer`, `source`, `cache_status`, `security_action`, `waf_score`, `bot_verified_category`, `ttfb_ms`, `origin_ms`, `origin_status`, `edge_colo`, `bytes_out`, `raw` (JSON completo en texto).
- Produces: tabla `requests` con clave primaria `ray_id` y índices sobre `ts`, `host`, `status`, `country`; tabla `ingested_objects(key TEXT PRIMARY KEY, processed_at INTEGER)`.

- [ ] **Step 1: Inicializar el proyecto** con `git init`, `package.json` (tipo módulo) y dependencias de desarrollo `wrangler`, `vitest` y `@cloudflare/vitest-pool-workers`; configurar `vitest.config.js` con el pool de Workers apuntando a `wrangler.jsonc`.
- [ ] **Step 2: Escribir las pruebas que fallan** en `test/transform.test.js` usando un registro real tomado de `data/raw`: `toRow` mapea `ClientRequestHost` a `host`, `EdgeResponseStatus` a `status` numérico y `EdgeStartTimestamp` a `ts` en epoch ms; un registro sin `EdgeStartTimestamp` produce `ts` igual a `EdgeEndTimestamp`; `raw` es el JSON original completo.
- [ ] **Step 3: Ejecutar** `npx vitest run test/transform.test.js` y confirmar que falla por `toRow` no definida.
- [ ] **Step 4: Implementar** `toRow` y `migrations/0001_init.sql`; los campos de origen ausentes o cero en caché se guardan como `NULL`.
- [ ] **Step 5: Ejecutar** la misma prueba y confirmar que pasa; aplicar la migración con `npx wrangler d1 migrations apply DB --local` y confirmar que termina sin error.
- [ ] **Step 6: Commit** `feat: add request schema and record transform`.

### Task 2: Acceso al bucket gestionado

**Files:**
- Create: `src/lib/bucket.js`, `test/bucket.test.js`
- Modify: `wrangler.jsonc`

**Interfaces:**
- Produces: `createBucketReader(env): BucketReader` con `list(cursor?: string): Promise<{ keys: string[], cursor?: string }>` y `get(key: string): Promise<ReadableStream | null>`.

- [ ] **Step 1: Prueba de viabilidad.** Añadir el binding `LOGS` con `bucket_name` `cloudflare-managed-8e2fa657` y ejecutar un Worker mínimo con `wrangler dev --remote` que liste diez claves. Registrar en la respuesta final si el binding funciona.
- [ ] **Step 2: Si el binding no funciona**, implementar el lector sobre la API S3 del endpoint `https://ae516edf627bd02951a5706f9ca63361.r2.cloudflarestorage.com` firmando con `aws4fetch` y leer las keys de los secretos `R2_ACCESS_KEY_ID` y `R2_SECRET_ACCESS_KEY`; si funciona, implementarlo sobre el binding.
- [ ] **Step 3: Escribir la prueba** `createBucketReader` sobre un bucket simulado: `list` devuelve claves ordenadas y excluye el prefijo `00010101/`; `get` devuelve `null` para una clave inexistente.
- [ ] **Step 4: Ejecutar** `npx vitest run test/bucket.test.js` y confirmar que pasa.
- [ ] **Step 5: Commit** `feat: add managed bucket reader`.

### Task 3: Ingesta idempotente

**Files:**
- Create: `src/ingest.js`, `test/ingest.test.js`

**Interfaces:**
- Consumes: `toRow`, `createBucketReader`, tablas `requests` e `ingested_objects`.
- Produces: `ingestNewObjects(env, maxObjects = 100): Promise<{ objects: number, rows: number, skipped: number }>`.

- [ ] **Step 1: Escribir las pruebas que fallan.** Con un lector simulado de tres objetos: la primera ejecución inserta las filas y registra las claves; una segunda ejecución devuelve `objects: 0` y no cambia el conteo; un objeto con cuerpo vacío y otro con una línea JSON corrupta se omiten sumando a `skipped` mientras el resto se inserta; con `maxObjects = 2` solo se procesan dos.
- [ ] **Step 2: Ejecutar** `npx vitest run test/ingest.test.js` y confirmar que falla.
- [ ] **Step 3: Implementar** `ingestNewObjects`: lista claves, descarta las ya registradas, descomprime con `DecompressionStream('gzip')`, divide por líneas, inserta por lotes con `INSERT OR IGNORE` y registra la clave solo tras insertar el objeto completo.
- [ ] **Step 4: Ejecutar** la prueba y confirmar que pasa.
- [ ] **Step 5: Añadir** el handler `scheduled` en `src/index.js` que llama a `ingestNewObjects(env)`.
- [ ] **Step 6: Commit** `feat: add idempotent log ingestion`.

### Task 4: Filtros y API de resumen

**Files:**
- Create: `src/lib/filters.js`, `src/api/overview.js`, `test/filters.test.js`, `test/overview.test.js`
- Modify: `src/index.js`

**Interfaces:**
- Produces: `buildFilter(params: URLSearchParams): { where: string, binds: unknown[] }` aceptando `from`, `to`, `host`, `country`, `status`, `source`, `cache`, `action`; el rango se acota a un máximo de 90 días; `where` solo contiene marcadores `?`.
- Produces: `GET /api/overview` que devuelve `{ totals: { requests, errors5xx, errors4xx, blocked, cacheHitRatio, uniqueIps }, timeline: [{ bucket, s2xx, s3xx, s4xx, s5xx }], byHost: [{ host, requests }] }`; el tamaño del bucket de tiempo se elige según el rango.

- [ ] **Step 1: Escribir las pruebas que fallan.** `buildFilter` con `host=a'; DROP TABLE requests;--` deja el texto solo en `binds`; un rango de 400 días se recorta a 90; sin parámetros devuelve `where` con el rango por defecto de 7 días. `GET /api/overview` sobre filas sembradas devuelve los totales esperados y respeta `host`.
- [ ] **Step 2: Ejecutar** ambas pruebas y confirmar que fallan.
- [ ] **Step 3: Implementar** `buildFilter` y `overview.js`, y enrutar `/api/overview` en `src/index.js`.
- [ ] **Step 4: Ejecutar** las pruebas y confirmar que pasan.
- [ ] **Step 5: Commit** `feat: add filters and overview api`.

### Task 5: APIs de tráfico, seguridad y rendimiento

**Files:**
- Create: `src/api/traffic.js`, `src/api/security.js`, `src/api/performance.js`, `test/api-views.test.js`
- Modify: `src/index.js`

**Interfaces:**
- Consumes: `buildFilter`.
- Produces: `GET /api/traffic` con `{ topPaths, topReferers, devices, countries, points: [{ lat, lon, count }] }`; `GET /api/security` con `{ blocks, wafBuckets, verifiedBots, topIps, topAsns }`; `GET /api/performance` con `{ cacheStatus, ttfbP50, ttfbP95, originMsAvg, errors: [{ status, host, path, count }] }`.

- [ ] **Step 1: Escribir las pruebas que fallan** sobre filas sembradas: `originMsAvg` ignora las filas con `origin_ms` nulo; `errors` agrupa los 504 y 404 por host y ruta y los ordena por conteo; `wafBuckets` agrupa la puntuación en rangos de 20; `topIps` respeta el filtro de país.
- [ ] **Step 2: Ejecutar** `npx vitest run test/api-views.test.js` y confirmar que falla.
- [ ] **Step 3: Implementar** los tres módulos y enrutarlos; los percentiles se calculan ordenando en SQL con `LIMIT`/`OFFSET`.
- [ ] **Step 4: Ejecutar** la prueba y confirmar que pasa.
- [ ] **Step 5: Commit** `feat: add traffic, security and performance apis`.

### Task 6: API del explorador

**Files:**
- Create: `src/api/requests.js`, `test/requests.test.js`
- Modify: `src/index.js`

**Interfaces:**
- Produces: `GET /api/requests?cursor=&limit=` con `{ rows: RequestRow-sin-raw[], nextCursor?: string }` ordenado por `ts` descendente, `limit` máximo 200; `GET /api/requests/:rayId` con el `raw` parseado o `404`.

- [ ] **Step 1: Escribir las pruebas que fallan**: paginación estable por cursor sin repetir filas; `limit=5000` se recorta a 200; un `rayId` inexistente responde 404; los filtros de `buildFilter` aplican.
- [ ] **Step 2: Ejecutar** y confirmar que falla.
- [ ] **Step 3: Implementar** con cursor compuesto `ts:ray_id`.
- [ ] **Step 4: Ejecutar** y confirmar que pasa.
- [ ] **Step 5: Commit** `feat: add request explorer api`.

### Task 7: Datos locales y shell del frontend con vista Resumen

**Files:**
- Create: `scripts/seed-local.js`, `public/index.html`, `public/app.css`, `public/app.js`, `public/views/overview.js`
- Modify: `wrangler.jsonc` (directorio de assets `public`)

**Interfaces:**
- Consumes: `/api/overview`.
- Produces: `registerView(name: string, render: (root: HTMLElement, query: URLSearchParams) => Promise<void>)` y estado de filtros global en la URL (`from`, `to`, `host`, `country`) que todas las vistas leen; barra de filtros común y navegación por pestañas.

- [ ] **Step 1: Implementar** `scripts/seed-local.js` que recorre `data/raw`, descomprime y aplica `toRow` insertando en la D1 local mediante `wrangler d1 execute --local`; ejecutarlo y confirmar con `SELECT COUNT(*) FROM requests` que el total ronda 7,643.
- [ ] **Step 2: Definir la dirección visual** invocando la skill `impeccable` o `frontend-design` antes de escribir CSS: fuentes con carácter propio, paleta cohesiva sin morados, micro-animaciones de entrada y de actualización de KPIs.
- [ ] **Step 3: Implementar** el shell y la vista Resumen con KPIs, línea de tiempo apilada por clase de estado y barras por dominio con ECharts; las horas se formatean con `America/El_Salvador`; el selector de rango incluye 24 h, 7 d, 30 d y personalizado; la vista se refresca sola cada 60 segundos.
- [ ] **Step 4: Verificar** ejecutando `npx wrangler dev` y abriendo la página con el navegador; confirmar que los KPIs coinciden con las cifras conocidas (7,643 peticiones, 830 respuestas 504) y que cambiar el filtro de host actualiza la vista.
- [ ] **Step 5: Commit** `feat: add frontend shell and overview view`.

### Task 8: Vistas Tráfico, Seguridad y Rendimiento

**Files:**
- Create: `public/views/traffic.js`, `public/views/security.js`, `public/views/performance.js`, `public/assets/world.json`

**Interfaces:**
- Consumes: `/api/traffic`, `/api/security`, `/api/performance`, `registerView`.

- [ ] **Step 1: Implementar Tráfico**: tablas de rutas y referrers, dispositivos, países y mapa de puntos con ECharts sobre `world.json`.
- [ ] **Step 2: Implementar Seguridad**: lista de bloqueos con regla, histograma de puntuación WAF, bots verificados, IPs y ASN principales; clic en una IP la añade como filtro.
- [ ] **Step 3: Implementar Rendimiento**: estados de caché, percentiles de TTFB, latencia del origen y tabla de errores 504 y 404 con enlace al Explorador filtrado.
- [ ] **Step 4: Verificar** en el navegador cada vista con los datos locales: las cifras coinciden con las de la API y los filtros globales se respetan.
- [ ] **Step 5: Commit** `feat: add traffic, security and performance views`.

### Task 9: Vista Explorador

**Files:**
- Create: `public/views/explorer.js`

**Interfaces:**
- Consumes: `/api/requests`, `/api/requests/:rayId`.

- [ ] **Step 1: Implementar** la tabla con scroll infinito por cursor, búsqueda por ruta o IP, columnas ordenables y panel lateral con el JSON completo de la petición, incluidas cabeceras.
- [ ] **Step 2: Verificar** en el navegador: la paginación no repite filas, el panel de detalle abre un 504 conocido y los filtros globales aplican.
- [ ] **Step 3: Commit** `feat: add request explorer view`.

### Task 10: Despliegue y Access

**Files:**
- Modify: `wrangler.jsonc` (ids reales de D1)

- [ ] **Step 1: Pedir confirmación al usuario** y crear la base con `npx wrangler d1 create`; aplicar migraciones con `--remote`.
- [ ] **Step 2: Pedir confirmación** y registrar los secretos con `npx wrangler secret put` solo si Task 2 requirió S3.
- [ ] **Step 3: Pedir confirmación** y ejecutar `npx wrangler deploy`; comprobar que la ingesta programada llena D1 consultando `SELECT COUNT(*) FROM requests` en remoto hasta alcanzar el total del bucket.
- [ ] **Step 4: Pedir al usuario el correo** a permitir y confirmación; crear la aplicación y la política de Access sobre el Worker; verificar que un acceso sin sesión redirige al inicio de sesión de Access y que el usuario entra correctamente.
- [ ] **Step 5: Commit** `chore: configure production deployment`.

---

## Self-Review

- **Cobertura del spec:** ingesta y D1 (Tasks 1 a 3), vistas Resumen, Tráfico, Seguridad, Rendimiento y Explorador (Tasks 4 a 9), Access y despliegue con confirmaciones (Task 10), riesgos del bucket y del esquema (Tasks 1 y 2), zona horaria y estética (Global Constraints y Task 7).
- **Consistencia de tipos:** `toRow`, `createBucketReader`, `ingestNewObjects`, `buildFilter` y `registerView` mantienen el mismo nombre y firma en todas las tareas.
- **Review Focus:** cada línea tiene su prueba en la tarea indicada.
