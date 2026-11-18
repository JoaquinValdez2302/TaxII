# ADR 10: Observabilidad con OpenTelemetry y Grafana Cloud

- **Estado:** Aceptado e implementado.
- **Fecha:** 16 de noviembre de 2026.
- **Participantes:** Joaquín Rubén Valdez, Ian Gabriel Hakanson, Lucas Rabinovich.
- **Relacionado:** ADR 6, sección 5. Esta decisión reemplaza la estrategia de métricas
  Prometheus y la adopción futura de OpenTelemetry descripta allí.

## Contexto

El sistema es un monolito modular Node.js 22 con Express 5, PostgreSQL y arquitectura
hexagonal. La observabilidad existente se limita a logs JSON con `requestId`, propagación por
`AsyncLocalStorage` y los endpoints `/health` y `/ready`.

El ADR 6 había dejado para TP2 un endpoint compatible con Prometheus y para TP3 la adopción de
OpenTelemetry si aparecían llamadas distribuidas. La cátedra y la operación necesitan, antes de
esa fase, medir latencia, errores, saturación y el recorrido de una solicitud sin depender de
una infraestructura local de observabilidad.

Grafana Cloud ofrece un OTLP Gateway que acepta trazas, métricas y logs por HTTPS. El sistema
puede enviarlos directamente desde Node.js, sin Collector, manteniendo la posibilidad de
incorporarlo después.

## Opciones consideradas

- **Logs JSON y Prometheus en TP2, OpenTelemetry en TP3.** Conserva la decisión original del
  ADR 6. Gana simplicidad de dependencias, pero obliga a mantener un endpoint `/metrics`, un
  backend Prometheus y una instrumentación manual separada de las trazas. No cubre logs
  correlacionados ni trazas de punta a punta sin trabajo adicional.
- **OpenTelemetry con Collector/Alloy delante de Grafana Cloud.** Gana tail sampling,
  redacción centralizada, buffering y desacople de credenciales. Pierde simplicidad operativa:
  agrega un componente, configuración y otra dependencia de despliegue para un solo proceso.
- **OpenTelemetry con OTLP/HTTP directo a Grafana Cloud.** Unifica trazas, métricas y logs en un
  solo SDK, usa el estándar W3C y no requiere Collector. Pierde tail sampling y obliga a
  redactar en la aplicación, pero es suficiente para el volumen y la topología actuales.

## Decisión

Se adopta **OpenTelemetry JS con exportación OTLP/HTTP + protobuf directa a Grafana Cloud**,
sin Collector en la primera versión.

Decisiones complementarias:

1. **Instrumentación explícita.** Se usan `HttpInstrumentation`, `ExpressInstrumentation`,
   `PgInstrumentation` y `RuntimeNodeInstrumentation`. No se instala
   `@opentelemetry/auto-instrumentations-node` para evitar dependencias no utilizadas y spans
   duplicados del router de Express 5.
2. **Hook de ESM.** El arranque registra `@opentelemetry/instrumentation/hook.mjs` antes de
   cargar Express, `pg` o el servidor. La aplicación es ESM, así que el hook es obligatorio.
3. **Inicialización por preload.** `npm start`, `npm run dev` y la imagen Docker usan
   `--import ./src/infra/observabilidad/otel-registro.mjs`. `dev:memoria` conserva el modo sin
   tecnologías externas y sólo activa telemetría si `OTEL_HABILITADO=true`.
4. **Tres señales.** Trazas para el recorrido HTTP → caso de uso → SQL y tareas periódicas;
   métricas para latencia, errores, despacho, viajes, ubicación, idempotencia, auth, SSE y
   runtime; logs JSON con `trace_id` y `span_id` exportados por OTLP.
5. **Correlación.** Se conserva `requestId` y `x-request-id`; se agrega el contexto de traza
   W3C. Grafana Cloud puede pasar de un log a su traza.
6. **Privacidad por diseño.** No se capturan cuerpos, cabeceras de autenticación, cookies,
   claves de idempotencia, coordenadas exactas, direcciones, emails, códigos de verificación ni
   tokens. La redacción ocurre en la aplicación, antes de exportar.
7. **SSE y health checks.** `/health`, `/ready` y el stream SSE no se contabilizan como latencia
   HTTP normal. El SSE tiene un span corto de suscripción y métricas propias de conexiones y
   eventos.
8. **Costo y muestreo.** Desarrollo y demo usan muestreo total. Producción comienza con
   `parentbased_traceidratio` y un valor inicial de `0.1`; el valor se ajusta con mediciones.
   Las métricas se exportan cada 60 segundos y no se muestrean.
9. **Degradación.** La telemetría es opt-in con `OTEL_HABILITADO=false` por defecto. Si está
   deshabilitada no se importa el SDK, no se hacen requests y `npm ci && npm run dev:memoria`
   sigue funcionando sin `.env`, Docker, PostgreSQL ni Grafana Cloud. Si Grafana Cloud no
   responde, la API sigue funcionando y sólo se pierde telemetría.

## Consecuencias

- **Gana el sistema:** trazas, métricas y logs correlacionados con un estándar de industria,
  sin operar un backend propio ni un Collector.
- **Gana el equipo:** dashboards y alertas en Grafana Cloud, y una base para comparar la
  versión ingenua con la versión final de la tarea pesada.
- **Pierde el sistema:** agrega dependencias, inicialización por preload, muestreo y costo de
  ingesta. La redacción y el control de cardinalidad pasan a ser responsabilidad de la
  aplicación.
- **Queda más difícil:** mantener el sampling alineado con el presupuesto, evitar etiquetas de
  alta cardinalidad y revisar que ningún campo sensible llegue a los exporters.
- **No se implementa:** endpoint `/metrics`, Collector/Alloy, tail sampling, profiling y
  trazas entre servicios. Se revisan si aparecen múltiples instancias, integraciones externas o
  un volumen que justifique otra topología.

## Qué nos haría cambiar de decisión

- Que el costo o el volumen de ingesta superen el beneficio para el equipo.
- Que se necesite tail sampling, redacción centralizada o buffering entre la aplicación y
  Grafana Cloud: en ese caso se incorpora Grafana Alloy u OTel Collector.
- Que aparezcan llamadas distribuidas o consumidores asíncronos que exijan propagación de
  contexto entre servicios.
- Que Grafana Cloud deje de ser el backend elegido o que la organización requiera retención
  local.

## Evidencia de implementación

- `src/config/entornoOtel.js` — validación de flags, endpoint, headers y sampling.
- `src/infra/observabilidad/otel-registro.mjs` — hook ESM y preload.
- `src/infra/observabilidad/otel.js` — `NodeSDK`, resource, instrumentaciones y ciclo de vida.
- `src/infra/observabilidad/metricas.js` — métricas de negocio y runtime.
- `src/infra/observabilidad/logger.js` — logs JSON y OTLP con correlación y redacción.
- `src/infra/observabilidad/redaccion.js` — allowlist/denylist de datos sensibles.
- `src/infra/observabilidad/instrumentarCasos.js` — spans de casos de uso desde composición.
- `src/infra/http/rutas/viajes.js` — tratamiento específico de SSE.
- `src/infra/despacho/vencimientos.js` y `src/infra/ubicacion/limpieza.js` — spans de tareas.
- `tests/integracion/otel-entorno.test.js`, `tests/integracion/otel-exportador.test.js` y
  `tests/observabilidad/` — validación de configuración, exportación y redacción.
- `docs/observabilidad.md` — runbook de activación, verificación, dashboards y rollback.
