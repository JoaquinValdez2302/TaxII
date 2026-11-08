# Índice de ADR

Los ADR 1 a 3 están aceptados y se conservan en PDF en `docs/`:

1. [Adopción de ECMAScript Modules (ESM)](<../ADR 1_ Adopción de ECMAScript Modules (ESM) como sistema de módulos.pdf>)
2. [Persistencia y acceso a datos con SQL puro sobre PostgreSQL](<../ADR 2_ Estrategia de persistencia y acceso a datos con SQL puro sobre PostgreSQL.pdf>)
3. [Autenticación con JWT y verificación de autorización por recurso](<../ADR 3_ Estrategia de autenticación con JWT y verificación de autorización por recurso.pdf>)

## Estado

| ADR | Tema | Estado |
|---|---|---|
| 1 | Sistema de módulos: ESM | Aceptado |
| 2 | Persistencia: PostgreSQL + SQL puro | Aceptado |
| 3 | Autenticación JWT y autorización por recurso | Aceptado |
| 4 | [Resolución de la carrera de asignación](<ADR 4_ Resolución de la carrera de asignación.md>) | Aceptado |
| 5 | [Búsqueda geográfica, retención y tarea pesada](<ADR 5_ Búsqueda geográfica, retención y tarea pesada.pdf>) | Aceptado |
| 6 | Arquitectura distribuida, monolito modular y operación | Aceptado — **archivo faltante en el repositorio** |
| 7 | [Sesiones revocables y refresh rotativo](<ADR 7_ Sesiones revocables y refresh rotativo.pdf>) | Aceptado |
| 8 | [Ciclo de vida del viaje y verificación de inicio](<ADR 8_ Ciclo de vida del viaje y verificación de inicio.md>) | Aceptado |

Los ADR 4, 5, 7 y 8 tienen fuente Markdown en este directorio; 5 y 7 además tienen PDF:
[ADR 4](<ADR 4_ Resolución de la carrera de asignación.md>),
[ADR 5](<ADR 5_ Búsqueda geográfica, retención y tarea pesada.md>),
[ADR 7](<ADR 7_ Sesiones revocables y refresh rotativo.md>) y
[ADR 8](<ADR 8_ Ciclo de vida del viaje y verificación de inicio.md>).

El ADR 4 se escribió antes de implementar M5, según lo acordado en
[`docs/plan.md`](../plan.md).

> **Pendiente:** el ADR 6 figura como aceptado pero su archivo no está en el repositorio;
> los enlaces de la tabla y del `README.md` principal apuntan a un documento inexistente.
> Hay que recuperarlo o volver a redactarlo: sin él quedan cinco ADR y el checklist de
> entrega exige al menos seis.
