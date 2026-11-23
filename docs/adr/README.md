# Índice de ADR

Los ADR 1 a 3 se conservan en PDF en este directorio, junto con los ADR posteriores en
Markdown y, cuando corresponde, su PDF.

1. [Adopción de ECMAScript Modules (ESM)](<ADR 1_ Adopción de ECMAScript Modules (ESM) como sistema de módulos.pdf>)
2. [Persistencia y acceso a datos con SQL puro sobre PostgreSQL](<ADR 2_ Estrategia de persistencia y acceso a datos con SQL puro sobre PostgreSQL.pdf>)
3. [Autenticación con JWT y verificación de autorización por recurso](<ADR 3_ Estrategia de autenticación con JWT y verificación de autorización por recurso.pdf>)

## Estado

| ADR | Tema | Estado |
|---|---|---|
| 1 | Sistema de módulos: ESM | Aceptado |
| 2 | Persistencia: PostgreSQL + SQL puro | Aceptado |
| 3 | Autenticación JWT y autorización por recurso | Aceptado |
| 4 | [Resolución de la carrera de asignación](<ADR 4_ Resolución de la carrera de asignación.md>) | Aceptado |
| 5 | [Búsqueda geográfica, retención y tarea pesada](<ADR 5_ Búsqueda geográfica, retención y tarea pesada.md>) | Aceptado |
| 6 | [Arquitectura distribuida, monolito modular y operación](<ADR 6_ Arquitectura distribuida del sistema.md>) | Aceptado |
| 7 | [Sesiones revocables y refresh rotativo](<ADR 7_ Sesiones revocables y refresh rotativo.md>) | Aceptado |
| 8 | [Ciclo de vida del viaje y verificación de inicio](<ADR 8_ Ciclo de vida del viaje y verificación de inicio.md>) | Aceptado |
| 9 | [Viajes compartidos: capacidad, compatibilidad y reparto](<ADR 9_ Viajes compartidos, capacidad y reparto.md>) | Aceptado |
| 10 | [Observabilidad con OpenTelemetry y Grafana Cloud](<ADR 10_ Observabilidad con OpenTelemetry y Grafana Cloud.md>) | Aceptado e implementado |
| 11 | [Tarifas, cobros y liquidaciones](<ADR 11_ Tarifas, cobros y liquidaciones.md>) | Aceptado |
| 12 | [Redis, RabbitMQ y outbox transaccional](<ADR 12_ Redis, RabbitMQ y outbox transaccional.md>) | Aceptado |
| 13 | [Notificaciones, QR de verificación y comprobantes](<ADR 13_ Notificaciones, QR de verificación y comprobantes.md>) | Aceptado |

Los ADR 4, 5, 6, 7, 8, 9 y 10 tienen fuente Markdown en este directorio; 5, 6 y 7 además
tienen PDF.

El ADR 10 actualiza la sección 5 del ADR 6: reemplaza el endpoint Prometheus y la adopción
futura de OpenTelemetry por exportación OTLP directa a Grafana Cloud.

El ADR 4 se escribió antes de implementar M5, según lo acordado en
[`docs/plan.md`](../plan.md).

La evidencia de implementación de las decisiones del ADR 6 se mantiene en
[`docs/implementacion-adr-6.md`](../implementacion-adr-6.md).
