# Índice de ADR

Todas las decisiones tienen fuente Markdown en este directorio. Los ADR 1, 2, 3, 5, 6 y 7
conservan además su PDF, que es la exportación de la que nacieron y queda como registro
histórico: **ante cualquier diferencia manda el `.md`**, que es lo que se edita y se revisa.

| ADR | Tema | Estado |
|---|---|---|
| 1 | [Adopción de ECMAScript Modules (ESM)](<ADR 1_ Adopción de ECMAScript Modules (ESM) como sistema de módulos.md>) | Aceptado |
| 2 | [Persistencia y acceso a datos con SQL puro sobre PostgreSQL](<ADR 2_ Estrategia de persistencia y acceso a datos con SQL puro sobre PostgreSQL.md>) | Aceptado |
| 3 | [Autenticación con JWT y verificación de autorización por recurso](<ADR 3_ Estrategia de autenticación con JWT y verificación de autorización por recurso.md>) | Aceptado |
| 4 | [Resolución de la carrera de asignación](<ADR 4_ Resolución de la carrera de asignación.md>) | Aceptado |
| 5 | [Búsqueda geográfica, retención y tarea pesada](<ADR 5_ Búsqueda geográfica, retención y tarea pesada.md>) | Aceptado, con adenda de medición |
| 6 | [Arquitectura distribuida, monolito modular y operación](<ADR 6_ Arquitectura distribuida del sistema.md>) | Aceptado |
| 7 | [Sesiones revocables y refresh rotativo](<ADR 7_ Sesiones revocables y refresh rotativo.md>) | Aceptado |
| 8 | [Ciclo de vida del viaje y verificación de inicio](<ADR 8_ Ciclo de vida del viaje y verificación de inicio.md>) | Aceptado |
| 9 | [Viajes compartidos: capacidad, compatibilidad y reparto](<ADR 9_ Viajes compartidos, capacidad y reparto.md>) | Aceptado |
| 10 | [Observabilidad con OpenTelemetry y Grafana Cloud](<ADR 10_ Observabilidad con OpenTelemetry y Grafana Cloud.md>) | Aceptado e implementado |
| 11 | [Tarifas, cobros y liquidaciones](<ADR 11_ Tarifas, cobros y liquidaciones.md>) | Aceptado |

## Relaciones entre decisiones

- El **ADR 7** resuelve la consecuencia que el **ADR 3** había aceptado: un JWT no se puede
  revocar antes de vencer. El acceso sigue siendo sin estado y de vida corta; lo revocable es la
  sesión de refresco.
- El **ADR 10** actualiza la sección 5 del **ADR 6**: reemplaza el endpoint Prometheus y la
  adopción futura de OpenTelemetry por exportación OTLP directa a Grafana Cloud.
- El **ADR 4** se escribió antes de implementar M5, según lo acordado en
  [`docs/plan.md`](../plan.md).
- La adenda del **ADR 5** registra que la hipótesis de la tarea pesada se **refutó**: la versión
  por lotes no mejoró la latencia y no se adoptó. Los datos están en
  [`docs/mediciones.md`](../mediciones.md).

## Evidencia de implementación

- Las decisiones del ADR 6 se rastrean en [`docs/implementacion-adr-6.md`](../implementacion-adr-6.md).
- Los ADR 1, 2 y 3 cierran con una sección «Estado de la decisión al 30/11/2026» que registra
  cómo quedó aplicada cada decisión y dónde se verifica en el código.
