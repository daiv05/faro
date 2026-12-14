# Dashboard de logs HTTP de Cloudflare

## Intención

Visualizar de forma entendible y dinámica todo lo que ocurre en los dominios del usuario a partir de los logs HTTP de Logpush almacenados en el bucket R2 `cloudflare-managed-8e2fa657`. Uso personal, privado, accesible desde cualquier lugar.

## Objetivos

- Ver tráfico, seguridad, rendimiento y errores en vistas claras con filtros dinámicos.
- Datos casi en vivo, sin depender del equipo local.
- Acceso restringido con Cloudflare Access.

## No objetivos

- Multiusuario, roles o compartir públicamente.
- Alertas y notificaciones.
- Logs de auditoría de configuración de cuenta.

## Antiobjetivos

- Exponer IPs o logs de visitantes sin autenticación.
- Estética genérica de dashboard de plantilla.

## Datos

- Formato: NDJSON comprimido con gzip, un objeto por lote, ruta `YYYYMMDD/<inicio>_<fin>_<id>.log.gz`.
- Existe un prefijo `00010101/` con un `test.txt.gz` que se ignora.
- Volumen inicial: 823 objetos, 7,643 peticiones, 109 campos, desde 2026-11-02.
- Dominios observados: cv, guia-doctor-maiz, sf, engrow, engrow-api y workers.dev.
- Algunos registros carecen de `EdgeStartTimestamp`; se usa `EdgeEndTimestamp` como respaldo.

## Enfoques considerados

1. App local Node con SQLite: simple y privada, pero depende del equipo del usuario.
2. HTML estático con DuckDB-WASM: sin servidor, pero sin tiempo real.
3. Worker con D1 e ingesta programada tras Cloudflare Access: elegido por el usuario. Accesible desde cualquier lugar y privado gracias a Access.

## Arquitectura

- Un Worker sirve el dashboard como assets estáticos y expone una API JSON de consultas agregadas.
- D1 almacena una fila por petición: unas 25 columnas indexadas más el JSON completo.
- Un Cron Trigger cada minuto lista objetos nuevos del bucket, los descomprime, inserta y registra la clave procesada para no duplicar.
- Cloudflare Access protege el Worker completo con una política que permite solo al usuario.
- Desarrollo local con `wrangler dev` sobre los datos ya descargados en `data/raw`.

## Vistas

- Resumen: KPIs, línea de tiempo por estado, desglose por dominio.
- Tráfico: rutas, referrers, dispositivos, países, mapa.
- Seguridad: bloqueos, puntuaciones WAF, bots verificados, IPs y ASN.
- Rendimiento y errores: caché, TTFB, latencia del origen, 504 y 404.
- Explorador: tabla filtrable con detalle completo de cada petición.

## Decisiones del constructor

- Zona horaria de visualización: America/El_Salvador.
- Estilo visual propio, sin fuentes ni paletas genéricas.
- Las keys S3 solo viven como secretos del Worker, nunca en el repositorio.

## Riesgos a verificar primero

- Si el bucket gestionado puede enlazarse directamente al Worker; de lo contrario se lee por la API S3 con secretos.
- Que 109 campos se resuelvan bien con columnas indexadas más JSON.

## Acciones sobre la cuenta que requieren confirmación del usuario

- Crear la base D1.
- Desplegar el Worker.
- Crear la aplicación y la política de Access, con el correo que el usuario indique.
