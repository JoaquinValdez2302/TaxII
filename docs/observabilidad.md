# Observabilidad con OpenTelemetry y Grafana Cloud

TaxII exporta trazas, métricas y logs por **OTLP/HTTP + protobuf** desde el proceso Node.js
directamente al OTLP Gateway de Grafana Cloud. No requiere Collector para la topología actual.
La decisión está en el [ADR 10](<adr/ADR 10_ Observabilidad con OpenTelemetry y Grafana Cloud.md>).

## 1. Qué se instrumenta

| Señal | Contenido |
|---|---|
| Trazas | Request HTTP, handler de Express, queries de `pg`, casos de uso, tareas periódicas y suscripción SSE |
| Métricas | HTTP, PostgreSQL, runtime, despacho, viajes, ubicación, idempotencia, login, rate limit, SSE y tareas |
| Logs | JSON existente con `requestId`, más `trace_id`, `span_id` y atributos exportados por OTLP |

Se excluyen de la latencia HTTP normal:

- `/health` y `/ready`;
- `GET /viajes/:viajeId/eventos` (SSE de larga duración).

El SSE mantiene un span corto `taxii.sse.subscribe` y métricas propias de conexiones y eventos.

Además de la telemetría OTLP, `GET /metricas` expone al operador y al administrador un resumen del
proceso: `uptimeSegundos`, `lagEventLoop`, `cpu` y `memoria`. El bloque `cpu` informa el consumo del
proceso con `process.cpuUsage()`: `porcentaje` puede superar 100 en máquinas multinúcleo. No es una
métrica OTLP; sirve para las mediciones locales de `docs/mediciones.md`. `POST /metricas/reiniciar`
reinicia el histograma de lag y la línea base de CPU entre escenarios.

## 2. Requisitos

- Node.js **22.15.0 o superior** (`engines.node`).
- Una cuenta de Grafana Cloud con un stack y acceso a la conexión **OpenTelemetry (OTLP)**.
- Salida HTTPS hacia el endpoint de la región del stack.

Para desarrollo local sin Grafana Cloud se puede usar un receptor OTLP local por HTTP en
`127.0.0.1`; el validador permite HTTP sólo para loopback.

## 3. Activar

### 3.1 Crear credenciales en Grafana Cloud

1. Entrar a Grafana Cloud y abrir el stack.
2. Ir a **Connections → OpenTelemetry (OTLP)**.
3. Generar un Access Policy Token con permisos:
   - `traces:write`
   - `metrics:write`
   - `logs:write`
4. Copiar:
   - el **Instance ID** de OTLP;
   - el token;
   - el **endpoint base**, que termina en `/otlp`.

El endpoint tiene el patrón:

```
https://otlp-gateway-prod-<region>.grafana.net/otlp
```

Usar el valor exacto que muestra la consola: la región y el host pueden variar.

### 3.2 Construir el header Basic

El gateway espera `base64(instanceId:token)`:

```bash
printf '%s' "$GRAFANA_OTLP_INSTANCE_ID:$GRAFANA_OTLP_TOKEN" \
  | base64 | tr -d '\n'
```

Guardar el resultado y usarlo en:

```env
OTEL_EXPORTER_OTLP_HEADERS="Authorization=Basic <resultado>"
```

Para Node.js el espacio simple después de `Basic` es válido. No hace falta `%20`, que sólo
necesitan exporters Python antiguos.

### 3.3 Variables de entorno

Partir de `.env.example` y completar únicamente el entorno local o el gestor de secretos. No
commitear el valor real.

```env
OTEL_HABILITADO=true
OTEL_SERVICE_NAME=taxii
OTEL_RESOURCE_ATTRIBUTES=service.namespace=programacion-iv,deployment.environment=development

OTEL_EXPORTER_OTLP_ENDPOINT=https://otlp-gateway-prod-<region>.grafana.net/otlp
OTEL_EXPORTER_OTLP_PROTOCOL=http/protobuf
OTEL_EXPORTER_OTLP_HEADERS="Authorization=Basic <base64(instanceId:token)>"
OTEL_EXPORTER_OTLP_COMPRESSION=gzip
OTEL_EXPORTER_OTLP_TIMEOUT=10000

OTEL_TRACES_EXPORTER=otlp
OTEL_METRICS_EXPORTER=otlp
OTEL_LOGS_EXPORTER=otlp
OTEL_TRACES_SAMPLER=parentbased_traceidratio
OTEL_TRACES_SAMPLER_ARG=0.1
OTEL_METRIC_EXPORT_INTERVAL=60000
OTEL_BSP_SCHEDULE_DELAY=5000
OTEL_BSP_MAX_QUEUE_SIZE=2048
OTEL_BSP_MAX_EXPORT_BATCH_SIZE=512
OTEL_LOG_LEVEL=error
```

Notas:

- `OTEL_HABILITADO=false` es el valor por defecto. Sin él, `npm run dev:memoria` no toca la red.
- Si `OTEL_HABILITADO=true`, el endpoint remoto debe ser HTTPS y el header de autenticación es
  obligatorio. La configuración falla al arrancar si falta algo, sin imprimir el token.
- `OTEL_EXPORTER_OTLP_ENDPOINT` es el endpoint base. El SDK agrega `/v1/traces`,
  `/v1/metrics` y `/v1/logs`. No usar `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT` salvo que se incluya
  la ruta completa.
- Para tests y CI: `OTEL_SDK_DISABLED=true`.
- No pasar el token por argumentos de línea de comandos: queda visible en `ps`. Usar `.env`
  local, variables del orquestador o un gestor de secretos.

## 4. Verificar la conectividad

Antes de arrancar la API:

```bash
B64="$(printf '%s' "$GRAFANA_OTLP_INSTANCE_ID:$GRAFANA_OTLP_TOKEN" | base64 | tr -d '\n')"

curl -sS -o /dev/null -w '%{http_code}\n' \
  -X POST "$OTEL_EXPORTER_OTLP_ENDPOINT/v1/traces" \
  -H 'Content-Type: application/x-protobuf' \
  -H "Authorization: Basic $B64" \
  --data-binary ''
```

Interpretación:

| Código | Significado |
|---|---|
| `400` | Autenticación y endpoint correctos; el cuerpo vacío es inválido, como se espera |
| `401` / `403` | Instance ID, token, base64 o permisos incorrectos |
| `404` | Endpoint incorrecto o falta `/otlp` |
| Error de red/TLS | DNS, egress, proxy o certificado |

## 5. Ejecutar y observar

Con el `.env` completo:

```bash
npm run dev
```

En otra terminal:

```bash
npm run demo
```

En Grafana Cloud:

1. **Explore → Tempo**: buscar `service.name = taxii`.
2. Abrir una traza de `POST /auth/login` o `POST /despacho/solicitudes`.
3. Confirmar la jerarquía HTTP → caso de uso → query SQL.
4. **Explore → Loki/Logs**: filtrar por `service_name="taxii"` y abrir el `trace_id`.
5. **Explore → Metrics**: verificar las series de HTTP, runtime y negocio.

El modo en memoria también puede exportar telemetría si se levanta con `OTEL_HABILITADO=true`:

```bash
OTEL_HABILITADO=true npm run dev:memoria
```

## 6. Nombres útiles

### Trazas

- `taxii.<modulo>.<operacion>` para casos de uso.
- `taxii.job.despacho.vencimientos` y `taxii.job.ubicacion.limpieza` para tareas.
- `taxii.sse.subscribe` para la suscripción SSE.
- `taxii.idempotency.execute` para operaciones idempotentes.
- `taxii.process.fatal` para fallos no controlados del proceso.

### Métricas de negocio

- `taxii.dispatch.offers`
- `taxii.dispatch.searches`
- `taxii.dispatch.time_to_assignment`
- `taxii.trips.transitions`
- `taxii.trips.cancellations`
- `taxii.trips.cancellation_charge`
- `taxii.location.update_lag`
- `taxii.location.nearby_searches`
- `taxii.idempotency.executions`
- `taxii.auth.login_attempts`
- `taxii.auth.rate_limited`
- `taxii.sse.connections`
- `taxii.sse.events`
- `taxii.jobs.runs`
- `taxii.jobs.duration`

Además, `taxii.process.cpu` es un gauge OTel con el porcentaje de CPU del proceso entre
recolecciones (no lleva etiquetas). Su primer valor es 0 porque todavía no hay período anterior.

Los cargos de cancelación los calcula M7 con parámetros persistidos y `origen: 'tarifas'`. El
cobro real sigue pendiente: los paneles no deben presentarlos como pagos ni como operaciones
financieras confirmadas. La etiqueta `simulado` de las métricas de cancelación queda en `false`.

No usar IDs, emails, coordenadas, direcciones ni claves de idempotencia como etiquetas de
métricas.

## 7. Dashboards y alertas sugeridos

### 7.1 Convención de nombres en Grafana

Grafana Cloud recibe OTLP y guarda las métricas en formato Prometheus. En Explore los nombres
`taxii.area.metrica` aparecen como `taxii_area_metrica`: los puntos se convierten en guiones bajos,
los contadores llevan el sufijo `_total` y los histogramas se descomponen en `_bucket`, `_sum` y
`_count`. El `UpDownCounter` de SSE puede aparecer como gauge (`taxii_sse_connections`) o con
`_total`, según el exportador; confirmar el nombre exacto en Explore antes de fijar el panel.

Los ejemplos de PromQL de abajo usan ventanas de 5 minutos y la etiqueta `service_name="taxii"`
cuando hace falta filtrar. Las etiquetas disponibles son de baja cardinalidad: `resultado`,
`origen`, `operacion`, `hacia`, `tipo`, `job`, `endpoint`, `moneda`, `con_cargo` y
`tarifas_simuladas`. No hay IDs, emails ni coordenadas.

### 7.2 Paneles de negocio

| Panel | PromQL sugerida |
|---|---|
| Ofertas por resultado | `sum by (resultado) (rate(taxii_dispatch_offers_total[5m]))` |
| Búsquedas de despacho | `sum by (resultado) (rate(taxii_dispatch_searches_total[5m]))` |
| Tiempo hasta asignación p95 | `histogram_quantile(0.95, sum by (le) (rate(taxii_dispatch_time_to_assignment_bucket[5m])))` |
| Transiciones de viajes | `sum by (operacion, hacia) (rate(taxii_trips_transitions_total[5m]))` |
| Cancelaciones | `sum by (origen, con_cargo) (rate(taxii_trips_cancellations_total[5m]))` |
| Cargo de cancelación p95 | `histogram_quantile(0.95, sum by (le) (rate(taxii_trips_cancellation_charge_bucket[5m])))` |
| Lag de ubicación p99 | `histogram_quantile(0.99, sum by (le) (rate(taxii_location_update_lag_bucket[5m])))` |
| Búsquedas de cercanos | `sum by (resultado) (rate(taxii_location_nearby_searches_total[5m]))` |
| Operaciones idempotentes | `sum by (resultado) (rate(taxii_idempotency_executions_total[5m]))` |
| Intentos de login | `sum by (resultado) (rate(taxii_auth_login_attempts_total[5m]))` |
| Rechazos por tasa | `sum by (endpoint) (rate(taxii_auth_rate_limited_total[5m]))` |
| Conexiones SSE activas | `sum(taxii_sse_connections)` |
| Eventos SSE | `sum by (tipo) (rate(taxii_sse_events_total[5m]))` |
| Ejecuciones de tareas | `sum by (job, resultado) (rate(taxii_jobs_runs_total[5m]))` |
| Duración de tareas p95 | `histogram_quantile(0.95, sum by (job, le) (rate(taxii_jobs_duration_bucket[5m])))` |

Los cargos de cancelación son simulados: el panel debe rotularlos como cargos calculados, no como
pagos cobrados.

### 7.3 Paneles de instrumentación y CPU

Además de las métricas de negocio, mantener los paneles de requests por ruta/estado/método, error
rate 4xx/5xx, p50/p95/p99 de latencia HTTP, latencia y errores de PostgreSQL, conexiones y espera
del pool (`db.client.connection.*`), event loop, memoria y GC. Los nombres exactos dependen de las
convenciones semánticas del SDK; en Explore suelen aparecer como
`http_server_request_duration_seconds_*`, `db_client_operation_duration_seconds_*`,
`process_cpu_usage` y `nodejs_*`.

El porcentaje de CPU del proceso se calcula con `process.cpuUsage()` y sale por OTLP como
`taxii.process.cpu` (en Prometheus/Grafana: `taxii_process_cpu`), con muestreo propio e independiente
del endpoint local. El panel sugerido es `taxii_process_cpu{service_name="taxii"}` — u
`avg(taxii_process_cpu)` si hay varias réplicas.

`GET /metricas` (requiere rol administrador u operador) sigue exponiendo la misma magnitud para las
mediciones locales de `docs/mediciones.md`, donde se compara la ingesta ingenua contra la versión por
lotes. Ya no hace falta un datasource JSON/Infinity en Grafana: la serie de CPU está junto a las
demás métricas en el mismo datasource de Grafana Cloud.

Alertas mínimas:

- `/ready` con fallas o sin telemetría;
- tasa de 5xx por encima del umbral;
- p95 de latencia por encima del objetivo;
- pool con conexiones pendientes;
- event loop p99 alto;
- tareas periódicas fallando;
- ausencia de métricas de `service.name=taxii` durante varios minutos.

Los umbrales se ajustan con las mediciones de `docs/mediciones.md`; no se fijan a ojo.

## 8. Troubleshooting

| Síntoma | Causa probable |
|---|---|
| No aparece ninguna traza | SDK deshabilitado, `OTEL_HABILITADO` ausente o preload no aplicado |
| Hay spans de HTTP pero no de Express | Falta el hook ESM o se cargó el servidor antes del preload |
| No hay spans de `pg` | La query no tiene padre activo o PostgreSQL no está en uso |
| `401`/`403` en el smoke test | Base64 mal formado, token sin permisos o Instance ID incorrecto |
| `404` | Falta `/otlp` o la región/host no es el del stack |
| Hay trazas pero no logs | `OTEL_LOGS_EXPORTER=none` o el logger no se cargó después del SDK |
| Logs duplicados en Grafana | Se están enviando stdout y OTLP al mismo backend sin filtro |
| Volumen/costo alto | Muestreo demasiado alto, health checks incluidos, logs `debug` o etiquetas de alta cardinalidad |
| La app no arranca con OTel | Endpoint/header inválido: revisar el mensaje sanitizado de `Configuración OTel inválida` |
| `PeriodicExportingMetricReader: metrics export timed out` | El receptor no responde a tiempo; verificar red o intervalo |

## 9. Seguridad y datos sensibles

- No se exportan `Authorization`, cookies, `Idempotency-Key`, contraseñas, tokens,
  códigos de verificación, emails, teléfonos, direcciones ni coordenadas exactas.
- No se capturan cuerpos de request/response ni query strings arbitrarios.
- La redacción se aplica en `src/infra/observabilidad/redaccion.js`, antes de stdout y OTLP.
- El token OTLP vive en `.env` (ignorado) o en el gestor de secretos. No se incluye en la
  imagen Docker, CI, README ni logs.
- Usar TLS, mantener la validación de certificados y no desactivar
  `NODE_TLS_REJECT_UNAUTHORIZED`.
- Rotar el token de Grafana Cloud y usar tokens separados por entorno.
- Revisar antes de commitear:

```bash
git grep -n -E 'glc_|Authorization=Basic [A-Za-z0-9+/=]{20,}'
```

## 10. Desactivar y rollback

Desactivar todo:

```env
OTEL_HABILITADO=false
```

o, si se necesita deshabilitar el SDK estándar sin tocar la bandera propia:

```env
OTEL_SDK_DISABLED=true
```

Reiniciar el proceso. No se requiere migración ni cambio de esquema. Si el problema es de
volumen, se puede bajar `OTEL_TRACES_SAMPLER_ARG`, poner `OTEL_LOGS_EXPORTER=none` o subir
`OTEL_METRIC_EXPORT_INTERVAL` sin tocar la aplicación.

## 11. Pruebas

```bash
npm run lint
npm test
node --test tests/observabilidad/metricas.test.js
node --test tests/integracion/otel-entorno.test.js
node --test tests/integracion/otel-exportador.test.js
```

Las pruebas no necesitan credenciales reales: el exportador se valida contra un servidor HTTP
local y la configuración se prueba con valores ficticios. CI usa `OTEL_SDK_DISABLED=true`.
