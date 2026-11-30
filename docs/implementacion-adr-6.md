# Implementación del ADR 6 en TaxII

> Corte: 16 de noviembre de 2026, rama `feature/observabilidad-otel-grafana`.
> Base: [ADR 6 — Arquitectura distribuida, monolito modular y operación](<adr/ADR 6_ Arquitectura distribuida del sistema.md>).
> Alcance implementado: M1 a M7 y variante C. M8 y M9 están pendientes según
> [`docs/plan.md`](plan.md).
>
> Este documento releva dónde se aplica cada decisión del ADR 6 y qué parte sigue siendo
> objetivo de TP2/TP3. No reemplaza al ADR ni a la matriz de trazabilidad: es una foto
> verificable del repositorio en la fecha de corte.

## 1. Cómo leer este documento

El ADR 6 distingue explícitamente entre decisiones implementadas y decisiones adoptadas como
objetivo para fases posteriores. Para no confundir una cosa con la otra se usan cinco estados:

| Estado | Significado |
|---|---|
| **Implementado** | La decisión está en el código y tiene evidencia de prueba o de contrato. |
| **Parcial** | El núcleo existe, pero falta una parte explícita del ADR o una garantía operativa. |
| **Objetivo TP2/TP3** | La decisión está adoptada, pero todavía no hay implementación en el repositorio. |
| **Decisión vigente** | El ADR descarta la alternativa; se cumple porque no se incorporó. |
| **No aplica** | Es una consecuencia, un criterio de revisión o una consecuencia global, no una pieza de código. |

Una diferencia entre el ADR y el código no siempre es un incumplimiento: el propio ADR marca
objetivos. Se indica en cada sección si la brecha es una deuda declarada, una desviación de
implementación o simplemente una fase que todavía no comenzó.

## 2. Resumen ejecutivo

| # | Decisión del ADR 6 | Estado | Evidencia principal | Brecha principal |
|---|---|---|---|---|
| 1 | Monolito modular con esquema por módulo | **Implementado** | `src/dominio/`, `src/infra/db/migraciones/001` a `010`, `src/composicion.js:134-142` | No hay regla automática que impida importar infraestructura desde el dominio ni consultar otro esquema. |
| 2 | Idempotencia persistida | **Parcial** | `src/dominio/idempotencia/servicio.js`, `src/infra/http/idempotencia.js`, `002_idempotencia.sql` | El encabezado es opcional; varios alcances de M1/M2 no incluyen al actor; no hay deduplicación asíncrona. |
| 3 | Bloqueo pesimista, orden de bloqueo y defensas únicas | **Parcial** | `repositorioDespachoPg.js:222-256`, `repositorioViajesPg.js:274-328`, migraciones `006`, `007`, `009` | No se manejan `40P01`/`40001` con reintentos acotados; el orden genérico del ADR 6 se especializa en el ADR 4. |
| 4 | Liveness, readiness, balanceo y apagado ordenado | **Parcial** | `/health`, `/ready`, `src/servidor.js:27-60`, `src/composicion.js:415-424` | Readiness no tiene timeout de consulta; Compose no levanta la API ni declara reinicio/healthcheck de la aplicación. |
| 5 | Logs JSON, métricas y trazas | **Implementado (ADR 10)** | `src/infra/observabilidad/`, `src/servidor.js`, `src/composicion.js`, `docs/observabilidad.md` | Dashboards y alertas se configuran en Grafana Cloud; no hay Collector ni tail sampling. |
| 6 | Reverse proxy liviano | **Objetivo TP2** | `CONFIAR_EN_PROXY` y `app.set('trust proxy', 1)` | No hay Nginx/Caddy, TLS, timeouts de borde ni cuota gruesa por IP. |
| 7 | REST/JSON con OpenAPI 3.1 | **Implementado en el borde** | `openapi.yaml`, `docs/api.md`, rutas y Zod | No hay validación automática del OpenAPI contra la API; la asincronía real sigue en TP2. |
| 8 | Docker Compose como topología de referencia | **Parcial** | `Dockerfile`, `docker-compose.yml`, CI | Compose sólo define PostgreSQL; falta API, proxy, dependencias, perfiles y etiquetas por digest. |
| 9 | JWT HS256, sesión revocable y OAuth entre servicios | **Parcial** | `tokensJose.js`, `autenticar.js`, ADR 7 | No hay client credentials, OIDC/RS256/JWKS ni integraciones de servicio. |
| 10 | Blue-Green | **Objetivo TP3** | No hay artefactos de despliegue azul/verde | No hay dos entornos, smoke tests ni conmutación de proxy. |
| 11 | CQRS, canary y feature flags descartados | **Decisión vigente** | No hay implementación de esas alternativas | Ninguna, salvo mantener la decisión documentada. |
| 12 | Adopción por fases TP1/TP2/TP3 | **Parcial** | Este documento y `docs/plan.md` | TP1 tiene casi todo el núcleo; Compose completo y TP2/TP3 siguen pendientes. |
| 13 | Consecuencias globales | **No aplica** | Diseño del ADR | No hay mediciones de producción que permitan verificarlas. |
| 14 | Criterios globales de revisión | **No aplica** | ADR 6, sección 14 | Hay métricas OTel; falta un entorno real y mediciones prolongadas para evaluar los disparadores. |
| 15 | Trazabilidad RNF → evidencia | **Parcial** | `docs/trazabilidad.md`, este documento | RNF-16 tiene métricas OTel; la medición de la tarea pesada sigue pendiente. |

## 3. Mapa del proyecto en relación con el ADR 6

### 3.1 Módulos

| Módulo | Estado en el repositorio | Evidencia |
|---|---|---|
| M1 Identidad | Implementado | `src/dominio/identidad/`, `src/infra/http/rutas/identidad.js`, `001_identidad.sql` |
| M2 Clientes | Implementado | `src/dominio/clientes/`, `003_clientes.sql` |
| M3 Conductores | Implementado | `src/dominio/conductores/`, `004_conductores.sql` |
| M4 Ubicación | Implementado | `src/dominio/ubicacion/`, `005_ubicacion.sql` |
| M5 Despacho | Implementado y profundo | `src/dominio/despacho/`, `006_despacho.sql`, `008_despacho_reapertura.sql` |
| M6 Viajes | Implementado y profundo | `src/dominio/viajes/`, `007_viajes.sql`, `010_pasajeros_finalizados.sql` |
| M7 Tarifas | Implementado por completo (cortes 1a–5b): parámetros, cotizaciones, medios de pago y cobros simulados, cargos, reintegros, historial administrativo y liquidaciones al conductor | `src/dominio/tarifas/`, `src/infra/db/tarifas/`, migraciones `018`–`022_tarifas_liquidaciones.sql`; contrato en `openapi.yaml` y `docs/api.md` |
| M8 Notificaciones | Sólo notificador en memoria/log | `src/infra/memoria/notificadorMemoria.js`; no existe `src/dominio/notificaciones/` |
| M9 Reservas | Sólo el gancho de activación en M5 | `POST /despacho/solicitudes/desde-reserva`; no existe `src/dominio/reservas/` |
| VC Viajes compartidos | Implementado | `src/dominio/viajes/servicio.js`, `009_viajes_compartidos.sql`, `tests/integracion/viajes-compartidos.test.js` |

La afirmación “nueve módulos” del ADR es arquitectónica. El corte actual tiene siete módulos
con dominio propio (M7 completo en sus cortes 1a–5b), M8 como adaptador mínimo y M9 como punto
de integración futuro. El detalle de fases está en `docs/plan.md`.

### 3.2 Dirección de dependencias y composición

- El dominio no importa Express, `pg` ni Zod. La búsqueda estática sobre `src/dominio` no
  encontró esos imports.
- Los puertos viven en `src/dominio/<módulo>/puertos.js`; M5 consume M3 y M4 por puertos, y M6
  consume M3, M4, M5 y M7 por puertos.
- `src/composicion.js:134-142` selecciona los adaptadores PostgreSQL o memoria según
  `PERSISTENCIA`; es el único punto de cableado.
- Los adaptadores en memoria existen para todos los módulos implementados, de modo que
  `npm ci && npm run dev:memoria` no necesita PostgreSQL.
- Las migraciones crean un esquema por módulo: `identidad`, `clientes`, `conductores`,
  `ubicacion`, `despacho`, `viajes` y `tarifas`. M8 y M9 todavía no tienen esquema propio.

La disciplina de fronteras es real en el código, pero no está automatizada. ESLint sólo aplica
reglas generales; no hay una regla que prohíba importar `src/infra` desde `src/dominio` ni que
detecte consultas SQL contra otro esquema.

## 4. Análisis punto por punto

### 4.1 Monolito modular frente a microservicios

**Decisión.** Un único despliegue, nueve contextos delimitados, un esquema PostgreSQL por
módulo, comunicación interna por casos de uso y puertos, y un único punto de composición.

**Estado: Implementado.**

Evidencia:

- `src/dominio/` contiene las entidades, valores, puertos y casos de uso de los módulos
  implementados.
- `src/infra/http/app.js` monta un router por módulo; no hay servicios HTTP internos.
- `src/infra/db/migraciones/001` a `010` separan los esquemas y no usan claves foráneas entre
  módulos.
- `src/dominio/despacho/puertos.js` documenta la dependencia de M5 hacia M3 y M4.
- `src/dominio/viajes/puertos.js` documenta la dependencia de M6 hacia M3 y M5.
- `src/composicion.js` resuelve los adaptadores reales o en memoria y concentra el cableado.

Brechas y observaciones:

- No existe un control automático de arquitectura. La regla de no cruzar esquemas depende de
  revisión y disciplina.
- La variante C agregó una dependencia M2/M3 → M6 mediante `crearServicioViajesDiferido` en
  `src/composicion.js`, precisamente para romper el ciclo sin llevarlo al dominio (ADR 8,
  decisión 6).
- El monolito se ejecuta como un proceso Node; el `Dockerfile` construye una sola imagen de la
  aplicación.

### 4.2 Idempotencia y deduplicación

**Decisión.** Clave persistida `(alcance, clave)`, huella SHA-256 del cuerpo, estados
`en_proceso`/`completada`, respuesta original conservada durante 24 horas por defecto y
liberación de la reserva cuando la operación falla.

**Estado: Parcial.**

Evidencia:

- `src/infra/db/migraciones/002_idempotencia.sql:1-16` crea la tabla con
  `UNIQUE (alcance, clave)` y el índice de expiración.
- `src/dominio/idempotencia/servicio.js:20-61` implementa reserva, replay, conflicto por huella,
  conflicto por operación en proceso y liberación ante error.
- `src/infra/http/idempotencia.js:20-35` calcula la huella, delega en el servicio y agrega
  `idempotent-replayed: true` cuando corresponde.
- `src/infra/db/idempotencia/repositorioIdempotenciaPg.js` resuelve la reserva con
  `INSERT ... ON CONFLICT DO NOTHING` y reemplaza claves vencidas de forma perezosa.
- Se aplica a mutaciones de identidad, clientes, conductores, despacho y viajes. Los alcances de
  M3, M5, M6 y VC incluyen el actor y, cuando corresponde, el recurso.

Brechas y observaciones:

- **El encabezado es opcional.** `src/infra/http/idempotencia.js:8-11` ejecuta la operación sin
  registro si no llega `Idempotency-Key`. El ADR lo plantea para toda operación que crea, cobra,
  activa o dispara efectos externos; `docs/api.md` y `openapi.yaml` lo declaran opcional. Es una
  decisión de contrato que conviene explicitar o corregir.
- **Alcance sin actor en M1/M2.** `auth.registro`, `auth.recuperacion`, `clientes.perfil`,
  `clientes.direccion` y `clientes.calificacion` no incluyen el usuario en el alcance. El ADR ya
  anticipa que el alcance debe incorporar al actor cuando la clave venga de un cliente
  autenticado; hoy M3/M5/M6 sí lo hacen, M1/M2 todavía no.
- **Deduplicación asíncrona pendiente.** No hay RabbitMQ ni consumidores de eventos; por lo tanto
  no existe todavía la deduplicación por identificador de evento que el ADR deja para TP2.
- **Limpieza por TTL.** La expiración se resuelve al volver a usar la clave; no hay un proceso
  periódico que borre filas vencidas. Semánticamente la clave vencida se reemplaza, pero la tabla
  puede conservar filas antiguas.

### 4.3 Condiciones de carrera y control de concurrencia

**Decisión.** Bloqueo pesimista de fila con transacciones PostgreSQL, revalidación dentro de la
transacción, restricciones únicas como última defensa, transacciones cortas y un orden de
bloqueo determinista. Reintento acotado ante `40P01`/`40001`.

**Estado: Parcial.**

Evidencia de la asignación (M5):

- `src/dominio/despacho/servicio.js:337-377` implementa el orden específico del ADR 4:
  1. reservar al conductor en M3,
  2. reclamar la solicitud en M5,
  3. compensar con `liberarReserva` si se pierde la carrera,
  4. confirmar con `ocupar` si se gana.
- `src/infra/db/despacho/repositorioDespachoPg.js:222-256` hace el reclamo atómico con
  `SELECT ... FOR UPDATE` sobre `despacho.solicitudes`, actualiza la oferta ganadora, descarta
  las hermanas y cambia el estado a `asignada` en la misma transacción.
- `006_despacho.sql` agrega los índices únicos parciales
  `despacho_solicitud_activa_idx`, `despacho_conductor_asignado_idx` y
  `despacho_oferta_aceptada_idx`.

Evidencia de la variante C (M6):

- `src/infra/db/viajes/repositorioViajesPg.js:274-328` bloquea la fila del viaje con
  `FOR UPDATE`, verifica estado y capacidad, comprueba que el cliente no esté ocupado e inserta
  al acompañante dentro de la misma transacción.
- `007_viajes.sql` y `009_viajes_compartidos.sql` aportan `viajes_cliente_activo_idx`,
  `viajes_conductor_activo_idx` y `pasajeros_cliente_activo_idx`.
- `src/infra/db/viajes/repositorioViajesPg.js:345-390` aplica transiciones con `UPDATE`
  condicional por estado, de modo que dos peticiones simultáneas no pueden avanzar la misma
  transición.
- La verificación del código de inicio usa un CTE con `FOR UPDATE` para que el contador de
  intentos no pierda incrementos.

Pruebas:

- `tests/concurrencia/asignacion.test.js` cubre Q-1, Q-2, Q-3 y Q-6 en memoria, con ambos
  órdenes deterministas para la cancelación concurrente.
- `tests/integracion/despacho-pg.test.js` repite Q-1, Q-2 y Q-6 contra PostgreSQL real y
  verifica el estado final en la base.
- `tests/integracion/viajes-compartidos.test.js` y `tests/integracion/viajes-pg.test.js`
  cubren la incorporación concurrente, el último lugar, el viaje ya iniciado y la
  idempotencia de la incorporación.

Brechas y observaciones:

- **No hay reintento ante `40P01`/`40001`.** La búsqueda en `src` no encuentra ningún manejo de
  esos SQLSTATE ni una política de reintentos con espera aleatoria. El ADR 6 lo exige para
  deadlocks y fallos de serialización. Hoy la estrategia se apoya en el orden de bloqueo, las
  transacciones cortas y las defensas únicas; si el motor devuelve un deadlock, el error llega
  al middleware como error interno. Es la brecha más importante de esta sección.
- **El orden real es el del ADR 4, no la redacción genérica del ADR 6.** El ADR 6 dice
  “primero el viaje, luego el chofer”; la implementación de M5 reserva primero al conductor en
  M3 y después reclama la solicitud en M5, tal como fija el ADR 4. No hay una transacción que
  bloquee filas de ambos esquemas a la vez: la reserva de M3 y el reclamo de M5 son pasos
  separados con compensación. La convivencia es correcta para la carrera de asignación, pero
  conviene armonizar la redacción de ambos ADR para que no parezcan contradictorios.
- **Riesgo residual de reserva huérfana.** Si el proceso cae entre la reserva de M3 y la
  compensación, el conductor queda en `reservado` sin solicitud. El ADR 4 lo acepta y difiere la
  reparación a un puerto de M3. El test de cancelación concurrente verifica que no quede
  `reservado` en el camino normal, no ante una caída del proceso.
- **Riesgo residual de la variante C.** La cotización se calcula antes del bloqueo que cuenta a
  los acompañantes, por lo que dos incorporaciones simultáneas pueden conservar un reparto
  calculado con el conteo anterior. Está documentado en el ADR 9, decisión 7.
- **Exclusión de viaje activo entre tablas.** Los índices únicos de viaje activo no cruzan
  `viajes.viajes` y `viajes.pasajeros`; la comprobación de “cliente ocupado” se hace en la
  transacción de incorporación, pero no es una restricción única global. También queda como
  riesgo residual documentado.

### 4.4 Health checks, balanceo y autorecuperación

**Decisión.** `/health` para liveness, `/ready` para readiness con dependencias críticas y
timeout acotado, healthchecks de Compose, autorecuperación y apagado ordenado con `SIGTERM`.

**Estado: Parcial.**

Evidencia:

- `src/infra/http/rutas/salud.js:6-23` expone `/health` sin tocar la base y `/ready` con
  verificación inyectada; devuelve `503` si no está listo o si la verificación lanza.
- `src/composicion.js:415-424` verifica que existan las tablas de identidad, clientes,
  conductores, ubicación, despacho, viajes y pasajeros. En modo memoria devuelve `true`.
- `src/servidor.js:27-60` atiende `SIGTERM`/`SIGINT`, cierra el servidor, espera hasta 10
  segundos, cierra dependencias y fuerza `closeAllConnections` si el límite vence.
- `src/infra/db/pool.js:5-11` configura `connectionTimeoutMillis: 5_000` e
  `idleTimeoutMillis: 30_000`.
- `src/infra/http/app.js:29-33` activa `trust proxy` sólo si `CONFIAR_EN_PROXY` es verdadero.

Brechas y observaciones:

- **Readiness sin timeout de consulta.** `verificarListo` ejecuta un `SELECT` sin
  `statement_timeout` ni carrera con un temporizador. El timeout del pool limita la adquisición
  de conexión, no la duración de la consulta. Una consulta bloqueada puede dejar `/ready`
  colgado más allá de lo que el ADR pretende.
- **Compose no verifica la API.** `docker-compose.yml` sólo declara PostgreSQL con healthcheck.
  No hay servicio de aplicación, `depends_on`, healthcheck de la API ni política de reinicio.
- **Balanceo todavía no aplica.** No hay proxy ni múltiples instancias. `trust proxy` es la
  preparación para el proxy futuro, no un balanceador.
- **Apagado correcto en el proceso.** La secuencia de `src/servidor.js` sí implementa el
  apagado ordenado que pide el ADR.

### 4.5 Logs, métricas y trazas distribuidas

**Decisión vigente.** OpenTelemetry JS con exportación OTLP/HTTP + protobuf directa a
Grafana Cloud, sin Collector en la primera versión. Reemplaza el endpoint Prometheus y la
adopción futura de OpenTelemetry que figuraban en el ADR 6 original. La decisión completa y
sus alternativas están en el
[ADR 10](<adr/ADR 10_ Observabilidad con OpenTelemetry y Grafana Cloud.md>).

**Estado: Implementado en instrumentación; operación pendiente de credenciales.**

Evidencia:

- `src/config/entornoOtel.js` valida `OTEL_HABILITADO`, endpoint HTTPS, headers, sampling y
  defaults. Las banderas ausentes son `false`, no el string `"false"`.
- `src/infra/observabilidad/otel-registro.mjs` registra el hook ESM de OpenTelemetry antes de
  cargar Express o `pg`, y arranca el SDK por `--import`.
- `src/infra/observabilidad/otel.js` configura `NodeSDK`, resource, sampler, exportadores y
  `HttpInstrumentation`, `ExpressInstrumentation`, `PgInstrumentation` y
  `RuntimeNodeInstrumentation`.
- `src/infra/observabilidad/instrumentarCasos.js` envuelve los casos de uso desde
  `src/composicion.js` sin introducir OpenTelemetry en `src/dominio/`.
- `src/infra/observabilidad/metricas.js` agrega métricas de despacho, viajes, ubicación,
  idempotencia, auth, SSE y tareas periódicas.
- `src/infra/observabilidad/logger.js` conserva el JSON y agrega `trace_id`, `span_id` y
  exportación OTLP; `redaccion.js` elimina credenciales y datos personales antes de exportar.
- `src/infra/http/rutas/viajes.js` excluye SSE de la latencia HTTP normal y agrega un span
  corto y métricas propias.
- `src/infra/despacho/vencimientos.js` y `src/infra/ubicacion/limpieza.js` abren spans raíz por
  ejecución.
- `src/servidor.js` apaga el SDK y hace flush dentro del apagado ordenado.
- `tests/integracion/otel-entorno.test.js` y `tests/integracion/otel-exportador.test.js`
  validan configuración, redacción y exportación OTLP contra un receptor local.
- `docs/observabilidad.md` documenta activación, credenciales, smoke test, dashboards,
  troubleshooting y rollback.
- Se verificó el camino completo con un receptor OTLP local: la API envió `/v1/traces`,
  `/v1/metrics` y `/v1/logs`, y los logs incluyeron `trace_id`.

Brechas y observaciones:

- **Operación pendiente.** No hay credenciales de Grafana Cloud en el repositorio. Los
  dashboards y alertas se crean en la consola de Grafana Cloud usando las métricas
  documentadas; no se versionó un JSON de dashboard.
- **Sin endpoint `/metrics`.** Es una decisión explícita del ADR 10: Grafana Cloud recibe push
  OTLP. Si se necesita Prometheus scrape, se agrega un exporter y se revisa el ADR.
- **Sin tail sampling ni Collector.** El muestreo es head sampling y los errores no tienen
  garantía de retención al 100 %. Se incorpora Alloy/Collector si el volumen o la necesidad de
  auditoría lo justifican.
- **Sin trazas entre servicios.** No hay llamadas HTTP salientes ni consumidores asíncronos.
  La propagación W3C queda preparada para cuando existan.
- **SSE no es un bus durable.** El historial de transiciones y `Last-Event-ID` permiten
  recuperar eventos, pero el bus de suscripción vive en el proceso. No reemplaza la mensajería
  asíncrona de TP2.

### 4.6 API Gateway y reverse proxy

**Decisión.** Reverse proxy liviano como borde: TLS, ruteo, timeouts, límites, cabeceras,
compresión, logs de acceso y rate limit grueso. La aplicación conserva autenticación,
autorización y rate limiting por ruta/usuario.

**Estado: Objetivo TP2.**

Evidencia:

- `src/config/entorno.js` valida `CONFIAR_EN_PROXY`.
- `src/infra/http/app.js:29-33` activa `trust proxy` cuando la bandera es verdadera.
- La aplicación ya aplica Helmet, CORS, límite de cuerpo de `100kb`, `x-powered-by` desactivado y
  rate limiting de login en `src/infra/http/middlewares/limitadorTasa.js`.

Brechas y observaciones:

- No hay archivo de Nginx, Caddy, Traefik ni otro proxy en el repositorio.
- No hay terminación TLS, timeouts de borde, compresión, logs de acceso de proxy ni cuota gruesa
  por IP.
- `docker-compose.yml` no incluye un servicio de proxy, por lo que tampoco existe el perfil de
  Compose que menciona el ADR.
- La decisión de mantener autenticación y autorización en la aplicación sí se cumple; el proxy
  futuro no debe absorber esa responsabilidad.

### 4.7 REST frente a gRPC

**Decisión.** REST/JSON con OpenAPI 3.1 para la API pública y para llamadas síncronas internas;
eventos para flujos asíncronos; gRPC sólo como opción futura medida.

**Estado: Implementado en el borde; parcial en asincronía.**

Evidencia:

- `openapi.yaml` declara OpenAPI `3.1.0` y esquema de seguridad Bearer. La versión del contrato
  y la cantidad de rutas crecen en cada incremento, así que no se fijan acá: se leen del propio
  archivo (`version` en la cabecera, y las claves de `paths`). Al cierre de este corte eran
  `0.4.0` y 66 rutas.
- `docs/api.md` documenta endpoints, roles, errores e idempotencia.
- Las rutas usan Zod con `z.strictObject` a través de `src/infra/http/rutas/esquemas*.js`.
- El middleware central produce el contrato `{ error: { codigo, mensaje, detalles?, requestId } }`
  y `tests/contrato/errores.test.js` lo verifica.
- No hay gRPC ni GraphQL.

Brechas y observaciones:

- **No hay validación automática del contrato OpenAPI contra la API.** CI ejecuta lint, setup,
  tests y auditoría, pero no valida `openapi.yaml` ni compara las respuestas reales con el
  esquema. La validación de este corte fue manual: el YAML parsea como OpenAPI 3.1.0.
- **Las llamadas internas no son HTTP.** El monolito usa puertos y casos de uso directos. Eso es
  coherente con el monolito modular; si un módulo se separa, el puerto puede respaldarse con
  HTTP sin cambiar el dominio.
- **La asincronía real sigue pendiente.** M6 usa SSE con historial en PostgreSQL, pero no hay
  RabbitMQ ni bus de eventos durable. La parte asíncrona del ADR 6 pertenece a TP2.

### 4.8 Docker Compose para un sistema distribuido

**Decisión.** Compose como composición de referencia para desarrollo, integración y E2E; cada
servicio con healthcheck, red, variables, volúmenes, perfiles, versiones y, cuando corresponda,
límites; `depends_on` con condición de salud; secretos por entorno.

**Estado: Parcial.**

Evidencia:

- `Dockerfile` construye una imagen Node 22.15 Alpine con `npm ci --omit=dev` y ejecuta
  `node --import ./src/infra/observabilidad/otel-registro.mjs src/servidor.js`.
- `docker-compose.yml` define PostgreSQL 17 Alpine, volumen, puerto, variables y healthcheck con
  `pg_isready`.
- `.github/workflows/ci.yml:12-56` usa un servicio PostgreSQL con healthcheck y ejecuta
  `npm ci`, lint, setup, tests y `npm audit`.
- `scripts/iniciar.sh` levanta PostgreSQL con Compose o Podman, aplica migraciones y arranca la
  API en el host.

Brechas y observaciones:

- **Compose sólo contiene la dependencia, no la aplicación.** No hay servicio `api`, red
  explícita, `depends_on`, healthcheck de la API ni política de reinicio. El arranque local
  levanta la API fuera de Compose.
- **Topología incompleta.** No hay proxy, Redis, RabbitMQ ni perfiles para TP2.
- **Versiones.** La imagen de PostgreSQL usa `17-alpine` y la de Node `22-alpine`; no hay
  etiquetas por versión y digest como pide el ADR.
- **CI no usa Compose.** La integración continua prueba contra un service de PostgreSQL, no
  contra la composición completa.
- El `Dockerfile` tampoco declara `HEALTHCHECK`; la salud la conoce Compose sólo para la base.

### 4.9 OAuth 2.0/OIDC, JWT y autorización entre servicios

**Decisión.** JWT HS256 para usuarios con `sub`, `rol`, `sid`, `iss`, `aud`, `iat`, `exp` y
`jti`; acceso de 15 minutos; refresh opaco, rotativo y guardado como hash; sesión revocable;
autorización por recurso en el caso de uso; OAuth client credentials para integraciones y
OIDC/RS256/JWKS cuando exista un proveedor o varios servicios.

**Estado: Parcial.**

Evidencia:

- `src/infra/seguridad/tokensJose.js:9-18` firma HS256 con los claims del ADR.
- `src/dominio/identidad/casos-uso/sesiones.js` rota el refresh y revoca sesiones.
- `001_identidad.sql` guarda `refresh_hash` y el estado de revocación de la sesión.
- `src/infra/http/middlewares/autenticar.js:9-56` no confía sólo en el token: verifica la sesión
  activa y que el usuario no esté bloqueado.
- La autorización por recurso se resuelve en los casos de uso; por ejemplo, M6 exige pertenencia
  al viaje y M5 distingue cliente, conductor y personal.
- `JWT_SECRET` se valida con mínimo de 32 caracteres en `src/config/entorno.js` y se toma del
  entorno; no hay secreto versionado.

Brechas y observaciones:

- No hay credenciales de servicio, tokens de cliente OAuth ni scopes entre módulos.
- No hay OIDC, RS256, JWKS ni validación de tokens de múltiples emisores.
- Ambas piezas dependen de integraciones externas que todavía no existen; el ADR las ubica en
  TP2/TP3. La parte de usuario y sesión revocable sí está implementada.
- HS256 comparte un secreto simétrico, con la gestión manual que el propio ADR acepta como
  costo.

### 4.10 Blue-Green Deployment

**Decisión.** Blue-Green como estrategia objetivo para producción o nube: imagen versionada,
entorno inactivo, readiness, smoke tests, conmutación del proxy y rollback; migraciones
expand-contract y nunca destructivas antes de que ambas versiones puedan convivir.

**Estado: Objetivo TP3.**

Evidencia:

- No hay configuración de dos entornos, manifiestos de despliegue, proxy con conmutación ni
  smoke tests de release.
- El repositorio sólo tiene un `Dockerfile` y un Compose de desarrollo con PostgreSQL.
- Las migraciones son archivos SQL aplicados en orden por `public.migraciones`; no hay
  automatización de expand-contract ni estrategia de rollback de esquema.

Brechas y observaciones:

- La decisión no se implementa en TP1 ni en desarrollo local, tal como declara el ADR. No es una
  desviación de este corte.
- Para TP3 habrá que agregar el procedimiento, las migraciones compatibles y la conmutación de
  tráfico. Hoy no existe evidencia que permita probarlo.

### 4.11 Opciones descartadas explícitamente

**Decisión.** No adoptar CQRS, canary deployment ni feature flags en esta etapa.

**Estado: Decisión vigente.**

Evidencia:

- No hay modelos separados de lectura/escritura ni proyecciones: los repositorios y casos de uso
  trabajan sobre el mismo modelo de dominio.
- No hay proxy ni infraestructura de canary; sólo existe Compose de desarrollo.
- No hay un sistema de feature flags. La variable `MAPAS_ADAPTADOR` selecciona el adaptador de
  mapas por entorno; no habilita ramas de funcionalidad en ejecución.

Brechas y observaciones:

- La decisión se cumple por ausencia. Si en TP2/TP3 aparece una necesidad real de liberación
  gradual o de ocultar funcionalidad, el ADR 6 ya fija las condiciones para revisarla.

### 4.12 Adopción por fases

**Estado: Parcial.** TP1 tiene implementado el núcleo, con brechas operativas; TP2 y TP3 no han
comenzado.

| Fase | Compromiso del ADR 6 | Estado actual |
|---|---|---|
| TP1 | Monolito modular y esquemas por módulo | Implementado. |
| TP1 | Idempotencia persistida | Parcial: existe, pero el encabezado es opcional y faltan alcances con actor. |
| TP1 | Salud y readiness | Parcial: endpoints implementados; falta timeout de consulta y salud de la API en Compose. |
| TP1 | Logs JSON con `requestId` | Implementado. |
| TP1 | Apagado ordenado | Implementado en `src/servidor.js`. |
| TP1 | JWT con sesión revocable | Implementado. |
| TP1 | Compose con PostgreSQL y API | Parcial: PostgreSQL está; la API se ejecuta fuera de Compose. |
| TP2 | Reverse proxy | Pendiente. |
| TP2 | Endpoint de métricas | Reemplazado por ADR 10: exportación OTLP implementada, sin endpoint `/metrics`. |
| TP2 | Correlación `traceparent` | Implementada por OpenTelemetry/W3C, con `requestId` conservado. |
| TP2 | Redis y RabbitMQ | Pendientes. |
| TP2 | Deduplicación de mensajes | Pendiente. |
| TP2 | Client credentials entre servicios | Pendiente. |
| TP2 | Timeouts y reintentos acotados | Parcial: hay timeouts de pool; no hay reintentos de SQLSTATE. |
| TP2 | Compose con topología completa | Pendiente. |
| TP3 | Blue-Green documentado y probado | Pendiente. |
| TP3 | OpenTelemetry si hay llamadas distribuidas | Implementado antes de TP3 por ADR 10; no hay llamadas entre servicios todavía. |
| TP3 | E2E sobre contenedores | Pendiente. |
| TP3 | Revisión del ADR con mediciones | Pendiente. |

Además, M8 está planificado para TP2 y M9 para TP3 en `docs/plan.md`; el ADR 6 no los detalla,
pero condicionan las integraciones y la mensajería. M7 ya está implementado por completo.

### 4.13 Consecuencias globales

**Estado: No aplica como pieza de código.** El ADR enumera consecuencias de diseño, no artefactos
que deban existir.

Lo observable en el corte:

- **A favor:** un solo proceso y una sola base para el núcleo; dominio aislado; adaptadores en
  memoria; transacciones locales; límites por esquema; suite de concurrencia contra PostgreSQL.
- **En contra:** no hay independencia de despliegue ni de escalado; un fallo del proceso afecta a
  todos los módulos; la operación completa todavía depende del host para la API.
- **Pendiente de medir:** latencia, throughput, contención de bloqueos y costo operativo. Hay
  métricas OTel disponibles, pero falta un entorno de producción y una medición prolongada para
  verificar las consecuencias de performance del ADR.

### 4.14 Criterios globales de revisión

**Estado: No aplica todavía.** Los disparadores del ADR 6 son:

- una medición muestra que el monolito no cumple latencia o throughput;
- el equipo crece y aparecen equipos independientes por módulo;
- se incorpora un proveedor de identidad o varios emisores de tokens;
- una dependencia externa exige otro contrato, protocolo o despliegue;
- los incidentes no se diagnostican con logs, métricas y correlación;
- el costo operativo supera el valor de la topología.

Ninguno puede evaluarse hoy con rigor: hay métricas OTel, pero no hay producción, servicios
externos ni un histórico suficiente. El repositorio todavía está en la etapa de construir la
evidencia que alimentaría esa revisión.

### 4.15 Trazabilidad

El ADR 6 relaciona RNF con secciones. Este es el estado verificable en el repositorio:

| RNF / requisito | Secciones del ADR | Evidencia actual | Estado |
|---|---|---|---|
| RNF-02, RNF-04, RNF-05 | 1, 8 | Dominio separado, esquemas por módulo, migraciones, puertos y composición | Implementado; Compose completo pendiente |
| RNF-08 | 3 | `FOR UPDATE`, transiciones condicionales, índices únicos y tests Q-1 a Q-6 | Parcial; faltan reintentos ante `40P01`/`40001` |
| RNF-09, RF-7.6, VC-6 | 2 | Idempotencia persistida, replay y alcances de M3/M5/M6/VC | Parcial; encabezado opcional y alcances de M1/M2 sin actor |
| RNF-13 | 3, 4, 6, 9 | Timeout de conexión del pool, apagado ordenado, rate limit, sesión revocable | Parcial; sin proxy, sin SQLSTATE retry y sin timeout de readiness |
| RNF-14 | 4, 5 | `/health`, `/ready`, logs JSON, `requestId`, `trace_id`, `span_id` y OpenTelemetry | Parcial; readiness sin timeout de consulta |
| RNF-16 | 5 | Métricas OTel de HTTP, DB, runtime, despacho, viajes, ubicación, SSE y tareas | Parcial; falta la medición formal de la tarea pesada |
| RNF-18, RNF-20 | 8, 10, este documento | Modo memoria, Dockerfile, Compose de base, ADR y documentación | Parcial; falta topología completa y Blue-Green |

La matriz detallada por requisito funcional y prueba está en
[`docs/trazabilidad.md`](trazabilidad.md).

## 5. Brechas priorizadas

Las prioridades son relativas a la implementación actual, no una evaluación de producción.

| Prioridad | Brecha | Impacto | Evidencia |
|---|---|---|---|
| Alta | `Idempotency-Key` opcional | Un reintento sin encabezado puede duplicar efectos; el contrato no obliga a la defensa que el ADR considera crítica. | `src/infra/http/idempotencia.js:8-11`; `docs/api.md` |
| Alta | Alcances de idempotencia sin actor en M1/M2 | Dos usuarios podrían compartir una respuesta si repiten clave y cuerpo; el ADR ya lo señala como deuda. | Rutas de identidad y clientes |
| Alta | Sin reintento `40P01`/`40001` | Un deadlock o fallo de serialización termina en error interno en lugar de un reintento acotado. | No hay manejo en `src` |
| Alta | Readiness sin timeout de consulta | `/ready` puede quedar bloqueado si la consulta no responde, aunque la conexión se haya obtenido. | `src/composicion.js:415-424`; `src/infra/db/pool.js:5-11` |
| Media | Compose sin API ni topología completa | No se puede levantar la plataforma completa con un solo comando como promete el ADR. | `docker-compose.yml` |
| Media | Sin proxy, Redis ni RabbitMQ | TP2 no está iniciado; métricas y trazas OTel ya existen por ADR 10, pero faltan borde y mensajería. | `docker-compose.yml`; ADR 10 |
| Media | OpenAPI sin validación automática | El contrato puede desviarse de la implementación sin que CI lo detecte. | `.github/workflows/ci.yml` |
| Baja, documentada | Carrera de precio en variante C | Dos incorporaciones simultáneas pueden conservar un reparto calculado con el conteo anterior. | ADR 9, decisión 7 |
| Baja, documentada | Reserva huérfana entre M3 y M5 | Una caída del proceso puede dejar un conductor `reservado` hasta reparación manual. | ADR 4 |
| Baja, documentada | Exclusión de viaje activo entre tablas | La comprobación de cliente ocupado no es un índice único global entre viajes y pasajeros. | ADR 9, decisión 7 |

## 6. Verificación del corte

La evidencia de ejecución registrada para este corte es:

- `npm run lint` sin errores.
- Suite local al cierre de este corte: **249 pruebas, 249 aprobadas y 0 omitidas**, con
  PostgreSQL 17 en Docker. Es el registro de ese momento, no el estado actual: la suite siguió
  creciendo en los incrementos posteriores.
- `npm audit --audit-level=high` sin vulnerabilidades altas.
- `openapi.yaml` parsea como OpenAPI 3.1.0.
- La instrumentación OTel se verificó contra un receptor OTLP local: se recibieron `/v1/traces`,
  `/v1/metrics` y `/v1/logs`, y los logs incluyeron `trace_id`.
- `npm ci && npm run dev:memoria` con `OTEL_HABILITADO=false` sigue funcionando sin red.

Los tests PostgreSQL se omiten automáticamente si `DATABASE_URL` no está disponible, pero en esta
verificación corrieron contra PostgreSQL 17 en Docker, la misma versión que fija
`docker-compose.yml`; la evidencia de concurrencia real se apoya en
`tests/integracion/*-pg.test.js` y no sólo en los adaptadores en memoria.

## 7. Veredicto

El repositorio implementa el núcleo del ADR 6: monolito modular con límites por esquema,
idempotencia persistida, concurrencia con bloqueo pesimista y defensas únicas, salud y apagado
ordenado, logs correlacionados, JWT con sesión revocable y un contrato REST/OpenAPI. Además, el
ADR 10 incorpora trazas, métricas y logs OpenTelemetry exportados por OTLP a Grafana Cloud.

No implementa todavía la parte distribuida y operativa del ADR: proxy, topología completa de
Compose, credenciales entre servicios, Redis/RabbitMQ, dashboards versionados y Blue-Green. La
deuda más importante no es la ausencia de esas fases, que el ADR ya ubica en TP2/TP3, sino las
brechas dentro de TP1: idempotencia opcional, alcances sin actor, reintentos ante SQLSTATE y
timeout de readiness.
