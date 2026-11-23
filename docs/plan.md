# Plan del proyecto TaxII

> Estado: borrador de planificación.
> Última actualización: 22 de noviembre de 2026.
> Avance: M1–M8 implementados, con SSE, recuperación por `Last-Event-ID`, variante C de viajes
> compartidos, tarifas, medios de pago simulados, órdenes de pago, cargos por cancelación,
> reintegros, historial administrativo, liquidaciones de conductores y **notificaciones, QR,
> comprobantes y soporte con Redis y RabbitMQ**. ADR 4 (carrera de asignación), ADR 5 (búsqueda
> geográfica y tarea pesada), ADR 8 (ciclo de vida del viaje), ADR 9 (viajes compartidos), ADR 11
> (tarifas, cobros y liquidaciones), ADR 12 (Redis, RabbitMQ y outbox transaccional) y ADR 13
> (notificaciones, QR y comprobantes) aceptados. Carreras Q-1, Q-2, Q-3, Q-4, Q-5 y Q-6
> demostradas en memoria y contra PostgreSQL. M9 y las tres integraciones externas (T-023)
> pendientes; la remedición de la tarea pesada bajo Redis está en `docs/mediciones.md`.
> Responsables: Joaquín Rubén Valdez, Ian Gabriel Hakanson, Lucas Rabinovich.

Este documento reconcilia los dos enunciados presentes en el repositorio y define el alcance, la
arquitectura y el orden de trabajo del proyecto. Es un plan vivo: se actualiza al cerrar cada fase y
cuando la cátedra confirme los puntos abiertos de la sección 11.

---

## 1. Propósito

El repositorio ya contiene un backend Node.js ejecutable, migraciones, contenedor,
contratos API y tests para M1, M2 y M3. El objetivo restante es construir los
otros módulos y la variante de viajes compartidos, cumpliendo a la vez:

- La profundidad técnica del enunciado original (`docs/requisitos1.pdf`): concurrencia, seguridad,
  tarea pesada, mediciones, ataque cruzado y defensa oral.
- La organización incremental del enunciado nuevo (`docs/requisitos2.md`): módulos M1–M9, contratos
  OpenAPI, eventos, integraciones con otros grupos y entregas TP1/TP2/TP3.

## 2. Documentos de referencia

| Documento | Rol en este plan | Observaciones |
|---|---|---|
| `docs/requisitos1.pdf` | Base de **profundidad y calidad** | Contrato original de 38 páginas. Define los 8 bloques comunes, la variante C, los números exigidos, los artefactos y la defensa. |
| `docs/requisitos2.md` | Base de **arquitectura, módulos e hitos** | Versión preliminar 1.0. Define M1–M9, RNF-01 a RNF-20, TP1/TP2/TP3 y la integración entre grupos. |
| `docs/ADR 1..3` | Decisiones ya aceptadas | ESM, PostgreSQL + SQL puro, JWT + autorización por recurso. |
| `README.md` | Presentación y alcance visible | Quedó escrito contra el enunciado original; debe actualizarse en la Fase 0. |

### 2.1 Coincidencias entre ambos enunciados

No hay conflicto en estos puntos:

- Node.js 22.15+, Express y PostgreSQL, con Docker Compose.
- Arquitectura hexagonal: dominio aislado, puertos, adaptadores reales y falsos, composición única.
- JWT, roles, autorización por recurso verificada en el servidor.
- Validación de entrada con esquema y rechazo de campos desconocidos.
- Idempotencia en operaciones que crean, cobran o disparan efectos externos.
- Concurrencia sin doble asignación, doble cobro, doble activación ni doble finalización.
- Logs JSON, correlation ID con `AsyncLocalStorage`, `/health`, `/ready` y apagado por `SIGTERM`.
- Configuración por variables de entorno validada al arrancar, sin secretos en el repositorio.
- Contenedores, `.env.example`, un comando único de tests y README reproducible.
- Documentación de decisiones, modelo, API y mediciones.

### 2.2 Requisitos que sólo aporta el enunciado original

Se conservan íntegramente:

1. **Variante C — viajes compartidos**: compatibilidad por desvío y demora máximos, capacidad del
   vehículo, precio por pasajero informado antes de confirmar.
2. **Carreras obligatorias con números**: 50 aceptaciones simultáneas sobre el mismo viaje,
   cancelación concurrente con aceptación, chofer con viaje activo que no puede aceptar otro,
   dos pasajeros tomando el último lugar y pasajero que se suma con el vehículo en camino.
3. **Tarea pesada**: 500 choferes enviando ubicación cada 2 segundos durante varios minutos, con
   versión ingenua y versión final.
4. **Métricas**: p50, p95 y p99 del endpoint de solicitud; tiempo hasta la asignación; pedidos por
   segundo; lag del event loop (máximo y p99); memoria. Escenarios de al menos 30 segundos,
   repetidos 3 veces.
5. **ADR 4** de la carrera principal, con orden de bloqueos y prevención de interbloqueos, y
   **ADR 5** de la estrategia de tarea pesada. Mínimo 6 ADR con alternativas descartadas.
6. **Búsqueda geográfica justificada**: PostGIS, geohash o estructura en memoria, comparando al
   menos dos opciones y su costo. Política de retención de ubicaciones.
7. **Privacidad de ubicación**: el seguimiento no expone la posición a quien no es participante
   del viaje.
8. **Vencimiento de ofertas** independiente de que el chofer tenga la aplicación abierta.
9. **Tiempo real** por SSE o WebSocket, con recuperación de estado tras reconexión.
10. **Tarifa** calculada en el servidor con la misma función para estimación y cierre, con tests de
    borde (distancia cero, máximo permitido).
11. **Artefactos**: `docs/mediciones.md`, `docs/ataque.md`, tag `entrega-final`, fase de ataque
    cruzado y defensa oral individual.

### 2.3 Requisitos que sólo aporta el enunciado nuevo

Se incorporan al alcance:

1. **Módulos M1–M9** con límites explícitos y propiedad de datos por módulo.
2. **OpenAPI completo** por operación, con ejemplos, errores y esquema de seguridad.
3. **Catálogo de eventos** documentado.
4. **Trazabilidad** requisito → operación → regla → prueba → evidencia.
5. **Integración con al menos tres módulos externos** en TP2, con al menos una integración
   síncrona y una asíncrona, contratos versionados y pruebas de falla.
6. **Mensajería** con RabbitMQ o alternativa aprobada, y **caché/TTL** con Redis o equivalente.
7. **Reservas (M9)** con ventana de anticipación, confirmación, recordatorio y activación
   idempotente hacia M5.
8. **Cliente web responsivo** y **pruebas End-to-End** sobre contenedores en TP3.
9. **CI** que ejecute build y tests; imágenes OCI versionadas; manifiesto de versiones.
10. **Resiliencia**: timeouts, reintentos acotados y comportamiento explícito ante indisponibilidad.
11. **Guía de operación y recuperación** de la composición completa.

### 2.4 Conflictos y resolución adoptada

| # | Conflicto | Enunciado original | Enunciado nuevo | Resolución |
|---|---|---|---|---|
| 1 | Modalidad | Cada grupo construye la plataforma completa con una variante | Cada grupo profundiza un módulo e integra otros | Construir los nueve módulos como contextos internos, con **M5, M6 y variante C como profundidad**. En TP2 consumir tres módulos de otros grupos. Requiere confirmación de cátedra. |
| 2 | Despliegue | Un repositorio, un sistema | Nueve servicios, imagen por módulo | **Monolito modular**: un despliegue, nueve módulos con esquema propio, puertos y composición. Se documenta en el ADR 6 y se revisa antes de TP2. |
| 3 | Viajes compartidos | Variante C obligatoria | No se menciona | Se mantiene como diferencial central; se agregan requisitos `VC-*`. |
| 4 | Frontend | Opcional, sin puntaje | Cliente responsivo obligatorio en TP3 | Cliente mínimo sólo en la Fase 3, después del núcleo y las mediciones. |
| 5 | Integraciones | Proveedores externos detrás de puertos, simulados | Tres módulos reales de otros grupos | Los puertos se mantienen; en TP2 se sustituyen adaptadores por los reales y se conservan los falsos para tests. |
| 6 | Hitos | Siete controles semanales, ataque y defensa | TP1, TP2, TP3 y clínicas | El cronograma interno usa los controles del enunciado original como puertas de calidad de cada TP. |
| 7 | Tests | Un `npm test` con tres niveles | Unitarios e integración por TP, E2E en TP3 | `npm test` corre dominio, integración, contrato y seguridad/concurrencia; `npm run test:e2e` se suma en TP3. |

## 3. Decisiones adoptadas

| ID | Decisión | Estado | Registro |
|---|---|---|---|
| D-01 | ESM (`"type": "module"`) | Aceptada | ADR 1 |
| D-02 | PostgreSQL con SQL puro mediante `pg` | Aceptada | ADR 2 |
| D-03 | JWT + autorización por recurso en el servidor | Aceptada | ADR 3 |
| D-04 | **Monolito modular** con nueve contextos y un único despliegue | Aceptada en este plan | ADR 6 |
| D-05 | **Entrega núcleo primero**: M1–M6 + variante C en TP1 | Aceptada en este plan | Este documento |
| D-06 | **Variante C obligatoria** en el alcance | Aceptada en este plan | `VC-*` |
| D-07 | Un esquema PostgreSQL por módulo, sin joins entre esquemas | Aceptada en este plan | ADR 6 |
| D-08 | SSE para tiempo real, con recuperación por `Last-Event-ID` | Aceptada | ADR 8 |
| D-09 | Reserva en M3, reclamo con `SELECT ... FOR UPDATE` en M5 y compensación | Aceptada | ADR 4 |
| D-10 | Búsqueda geográfica por geohash + btree, TTL y retención; versión ingenua de la tarea pesada medida antes de optimizar | Aceptada | ADR 5 |
| D-11 | Redis para la posición vigente y el fanout del SSE; RabbitMQ para los eventos durables de M8 con outbox transaccional; selectores `CACHE_ADAPTADOR`/`MENSAJERIA_ADAPTADOR` con default `memoria` | Aceptada | ADR 12 |
| D-12 | M8 como consumidor de eventos, no orquestador: QR sobre un token opaco de M6, reintentos con seguimiento, comprobantes PDF y tickets con estados como datos | Aceptada | ADR 13 |

## 4. Alcance unificado

### 4.1 Módulos y profundidad

| Módulo | Alcance mínimo | Profundidad |
|---|---|---|
| M1 Identidad y acceso | Registro, login, roles, permisos, revocación | Completa |
| M2 Clientes | Perfil, direcciones frecuentes, preferencias, historial resumido | Completa |
| M3 Conductores y vehículos | Perfil, vehículos, documentación, habilitación, disponibilidad | Completa |
| M4 Ubicación y disponibilidad | Ingesta de posiciones, TTL, cercanía, ETA, privacidad | Completa |
| M5 Solicitud y despacho | Solicitud, candidatos, ofertas con vencimiento, asignación única | **Profunda** |
| M6 Viajes y ciclo de vida | Máquina de estados, transiciones, cancelaciones, historial | **Profunda** |
| M7 Tarifas y pagos | Estimación, tarifa final, cobro simulado, reparto compartido | Implementada en TP2 (RF-7.1 a RF-7.8, ADR 11) |
| M8 Notificaciones y soporte | Avisos, QR de verificación, comprobante, reintentos | Implementada en TP2 (RF-8.1 a RF-8.8, ADR 12 y 13) |
| M9 Reservas | Programación, confirmación, recordatorio, activación idempotente | Base en TP3 |
| VC Viajes compartidos | Compatibilidad, capacidad, precio por pasajero | **Profunda** |

### 4.2 Requisitos de la variante C

| ID | Requisito |
|---|---|
| VC-1 | Un viaje compartido admite pasajeros adicionales sólo si el recorrido resultante no supera el desvío máximo configurado. |
| VC-2 | La demora adicional para cada pasajero ya aceptado no puede superar la demora máxima configurada. |
| VC-3 | La cantidad de pasajeros nunca supera la capacidad del vehículo, ni con incorporaciones concurrentes. |
| VC-4 | Cada pasajero ve su precio antes de confirmar y paga su parte según una regla documentada. |
| VC-5 | Un pasajero no puede incorporarse si el viaje ya superó el estado permitido para incorporaciones. |
| VC-6 | La incorporación es idempotente respecto de `Idempotency-Key`. |
| VC-7 | El histórico conserva qué pasajeros compartieron cada viaje y con qué regla de reparto. |

### 4.3 Fuera de alcance

- Frontend elaborado; sólo cliente mínimo de demostración en TP3.
- Pasarela de pagos real; se usa adaptador simulado.
- Servicios de mapas reales; se usa adaptador simulado o proveedor libre, detrás de puerto.
- Despliegue en nube; alcanza Docker Compose en una máquina accesible.
- Entrenamiento de modelos de IA.

## 5. Arquitectura objetivo

### 5.1 Estructura de carpetas

```
src/
├── dominio/
│   ├── identidad/        M1
│   ├── clientes/         M2
│   ├── conductores/      M3
│   ├── ubicacion/        M4
│   ├── despacho/         M5
│   ├── viajes/           M6
│   ├── tarifas/          M7
│   ├── notificaciones/   M8
│   ├── reservas/         M9
│   ├── compartidos/      VC
│   └── puertos/          repositorios, reloj, mapas, pagos, notificador
├── infra/
│   ├── http/<modulo>/    routers, validación Zod, traducción de errores
│   ├── db/<modulo>/      repositorios SQL y migraciones
│   ├── externos/         mapas, pagos, notificaciones
│   ├── memoria/          adaptadores falsos para tests
│   └── realtime/         SSE y recuperación de estado
├── config/               validación de variables de entorno
├── composicion.js        único punto de cableado
└── servidor.js           arranque, health, ready, SIGTERM
```

Cada módulo de dominio se organiza en `entidades`, `casos-uso`, `puertos` y `errores`. El dominio no
importa Express, `pg`, `zod` ni ninguna librería de infraestructura.

### 5.2 Persistencia

- Una instancia PostgreSQL; un esquema por módulo: `identidad`, `clientes`, `conductores`,
  `ubicacion`, `despacho`, `viajes`, `tarifas`, `notificaciones`, `reservas`.
- Sin claves foráneas entre esquemas ni joins cruzados. Los casos de uso consultan otros módulos
  por sus puertos.
- Migraciones versionadas y ejecutadas por `npm run setup`.
- Consultas siempre parametrizadas.
- Ubicaciones: tabla de posición vigente + histórico con política de retención documentada.

### 5.3 Puertos y adaptadores mínimos

| Puerto | Adaptador real | Adaptador falso |
|---|---|---|
| Repositorios de cada módulo | PostgreSQL | Map en memoria |
| Reloj | Reloj del sistema | Reloj controlable |
| Mapas / distancias | Adaptador HTTP o cálculo Haversine | Distancia fija |
| Pagos | Pasarela simulada | Registro en memoria |
| Notificaciones | Canal simulado (`memoria` o `log`) | Buffer en memoria |
| Mensajería (implementado, ADR 12) | RabbitMQ | Cola en memoria |
| Caché/TTL (implementado, ADR 12) | Redis | Map con expiración |

Cambiar de adaptador se hace sólo en `src/composicion.js` o por variable de entorno.

### 5.4 Tiempo real

SSE en `GET /viajes/:id/eventos`, con `id` por evento y soporte de `Last-Event-ID` para
reconexión. El cliente que se reconecta recibe primero un snapshot del estado actual y luego los
eventos nuevos. Sólo el pasajero del viaje, el chofer asignado y un operador autorizado pueden
suscribirse.

## 6. Trazabilidad

Se usa un identificador por requisito y se mantiene `docs/trazabilidad.md` con esta forma:

| Requisito | Operación OpenAPI | Regla / caso de uso | Test | Evidencia |
|---|---|---|---|---|
| RF-5.6 | `POST /viajes/{id}/aceptaciones` | `AceptarOferta` | `tests/concurrencia/aceptaciones.test.js` | Reporte de test + log |
| VC-3 | `POST /viajes/{id}/pasajeros` | `IncorporarPasajero` | `tests/concurrencia/ultimo-lugar.test.js` | Reporte de test |

Familias de identificadores:

- `RF-x.y` y `RNF-xx`: enunciado nuevo.
- `VC-x`: variante C.
- `Q-x`: exigencias numéricas y de proceso del enunciado original (50 aceptaciones, 500 choferes,
  6 ADR, 3 repeticiones, etc.).

## 7. Fases

### Fase 0 — Reconciliación del repositorio

Objetivo: dejar el repositorio coherente antes de escribir código.

Tareas:

1. Commitear el reemplazo de enunciados y corregir el enlace roto del README.
2. Crear `docs/adr/` y convertir los ADR 1–3 de PDF a Markdown, conservando contexto, opciones,
   decisión, consecuencias y criterio de revisión.
3. Escribir ADR 4 (carrera de asignación), ADR 5 (tarea pesada) y ADR 6 (monolito modular).
4. Agregar `.gitignore`, `.env.example`, esqueleto de `openapi.yaml`, `docs/trazabilidad.md`,
   `docs/eventos.md` y `docs/modelo.md`.
5. Actualizar `README.md`: alcance unificado, mapeo M1–M9, estado de la variante C, enlaces
   correctos, comandos reales.

Criterio de salida: documentación sin enlaces roto, decisiones registradas y alcance explícito.

### Fase 1 — TP1: contrato ejecutable y núcleo funcional

Objetivo: M1–M6 + variante C funcionando, con contrato y pruebas.

Entregables:

- Proyecto ejecutable: `package.json`, `package-lock.json`, Docker Compose, Dockerfile, scripts
  `dev`, `start`, `setup`, `seed`, `test`, `lint`.
- Configuración validada al arrancar; `/health` y `/ready`; apagado ordenado.
- Middleware único de errores, formato uniforme, correlation ID y logs JSON.
- M1: registro, login, JWT, roles `pasajero`, `chofer`, `operador`, `administrador`; revocación.
- M2: perfil y direcciones frecuentes.
- M3: perfil de chofer, vehículos, habilitación por administrador, disponibilidad.
- M4: ingesta de ubicación, TTL configurable, búsqueda de cercanos, ETA.
- M5: estimación, solicitud, candidatos, ofertas con vencimiento, aceptación/rechazo, asignación
  única, cancelación previa.
- M6: máquina de estados completa, historial no destructivo, cancelaciones con motivo.
- VC: compatibilidad, capacidad, precio por pasajero, incorporación.
- SSE con recuperación de estado.
- OpenAPI completo y pruebas de contrato.
- Suite: dominio, integración, seguridad y concurrencia.

Carreras y pruebas obligatorias de la fase:

| ID | Escenario | Verificación |
|---|---|---|
| Q-1 | 50 aceptaciones simultáneas | Exactamente 1 éxito; 49 rechazos claros; 1 chofer ocupado |
| Q-2 | Cancelación simultánea con aceptación | Un solo estado terminal documentado; sin chofer ocupado sin viaje |
| Q-3 | Chofer con viaje activo acepta otro | Rechazo explícito |
| Q-4 | Dos pasajeros toman el último lugar | Exactamente 1 incorporación |
| Q-5 | Pasajero se suma con vehículo en camino | Resultado según regla VC-5; capacidad nunca excedida |
| Q-6 | Misma `Idempotency-Key` dos veces | Un solo efecto y misma respuesta |
| Q-7 | Acceso a recurso ajeno | 403 o 404, nunca el recurso |
| Q-8 | Prototype pollution, inyección SQL, rate limit | Rechazo controlado y test automatizado |

Criterio de salida: `npm test` verde, OpenAPI validado contra la API, carreras Q-1 a Q-8
demostradas.

### Fase 2 — TP2: integraciones y tarea pesada

Objetivo: reemplazar dobles por servicios reales, incorporar asincronía y medir.

Entregables:

- M7: estimación, tarifa final, cobro simulado idempotente, reparto por pasajero.
- M8: notificaciones de hitos, QR de un solo uso, comprobante, reintentos. **Hecho** (RF-8.1 a
  RF-8.8, ADR 13).
- Redis para ubicación vigente y TTL; RabbitMQ para eventos de M8. **Hecho** (ADR 12: outbox
  transaccional, relay y consumidor con DLQ; selectores `CACHE_ADAPTADOR` y
  `MENSAJERIA_ADAPTADOR`).
- Tres integraciones externas acordadas con otros grupos; al menos una síncrona y una asíncrona.
  **Pendiente (T-023):** los canales de notificación siguen simulados, a la espera de los
  proveedores de los otros grupos.
- Adaptadores de contrato con timeouts, reintentos acotados y falla controlada.
- Simulador de 500 choferes cada 2 segundos, versión ingenua y versión final.
- `docs/mediciones.md` con hipótesis, entorno, comandos, tablas y conclusión. La remedición de la
  tarea pesada bajo Redis (ADR 12) también se registra allí: la variante PostgreSQL de las
  mediciones anteriores cambió de arquitectura y se comparan ambas.

Mediciones exigidas:

- Endpoint de solicitud: p50, p95 y p99.
- Tiempo hasta la asignación.
- Pedidos por segundo.
- Lag del event loop: máximo y p99 (métricas de runtime de OpenTelemetry o `monitorEventLoopDelay` en la medición).
- Memoria.
- Tres repeticiones de al menos 30 segundos por escenario.

Criterio de salida: integraciones reproducibles, falla de dependencia controlada, mediciones
repetibles y conclusión honesta.

### Fase 3 — TP3: plataforma completa

Objetivo: recorridos completos y cierre de la entrega.

Entregables:

- M9: reservas con ventana de anticipación, confirmación, recordatorio, activación idempotente,
  cancelación y expiración.
- Cliente web mínimo que ejecute el recorrido de viaje inmediato y el de reserva.
- Pruebas E2E sobre contenedores.
- Composición completa, guía de operación, datos de prueba y procedimiento de recuperación.
- Manifiesto de versiones e imágenes OCI versionadas.
- Fase de ataque cruzado: `docs/ataque.md` con intentos y respuestas a hallazgos.
- Todos los ADR, mediciones y trazabilidad completos.
- Tag `entrega-final`.

Criterio de salida: clon limpio reproducible, dos recorridos críticos por interfaces públicas,
E2E verde, tag creado.

## 8. Backlog inicial

Prioridad: P0 bloqueante, P1 necesaria para la fase, P2 deseable.

| ID | Tarea | Módulo | Fase | Prioridad |
|---|---|---|---|---|
| T-001 | Reemplazar enunciados y corregir README | — | 0 | P0 |
| T-002 | Migrar ADR 1–3 a Markdown en `docs/adr/` | — | 0 | P0 |
| T-003 | ADR 4: asignación y orden de bloqueos | M5 | 0 | P0 — hecho |
| T-004 | ADR 5: estrategia de tarea pesada | M4/M5 | 0 | P0 |
| T-005 | ADR 6: monolito modular y propiedad de datos | — | 0 | P0 — hecho |
| T-006 | Esqueleto de proyecto, lockfile y scripts | — | 1 | P0 |
| T-007 | Configuración validada, health, ready, SIGTERM | — | 1 | P0 |
| T-008 | Errores, logs JSON y correlation ID | — | 1 | P0 |
| T-009 | M1 identidad, JWT, roles y revocación | M1 | 1 | P0 |
| T-010 | M2 perfiles y direcciones | M2 | 1 | P0 |
| T-011 | M3 choferes, vehículos y habilitación | M3 | 1 | P0 |
| T-012 | M4 ubicación, TTL y cercanía | M4 | 1 | P0 |
| T-013 | M5 solicitud, ofertas y asignación | M5 | 1 | P0 — hecho |
| T-014 | M6 máquina de estados e historial | M6 | 1 | P0 — hecho |
| T-015 | VC compatibilidad, capacidad y precio | VC | 1 | P0 — hecho |
| T-016 | SSE y recuperación de estado | M6 | 1 | P1 — hecho |
| T-017 | OpenAPI y pruebas de contrato | — | 1 | P0 |
| T-018 | Suite de concurrencia Q-1 a Q-5 | M5/VC | 1 | P0 — Q-1 a Q-5 hechos en memoria y contra PostgreSQL |
| T-019 | Seguridad Q-6 a Q-8 | — | 1 | P0 |
| T-020 | M7 tarifas y cobro simulado | M7 | 2 | P1 — hecho |
| T-021 | M8 notificaciones, QR y comprobante | M8 | 2 | P1 — hecho (ADR 13) |
| T-022 | Redis TTL y RabbitMQ | M4/M8 | 2 | P1 — hecho (ADR 12) |
| T-023 | Tres integraciones externas | M1/M7/M8 | 2 | P1 |
| T-024 | Simulador de 500 choferes, versión ingenua | M4 | 2 | P0 — hecho |
| T-025 | Versión final y mediciones | M4 | 2 | P0 — hecho (`docs/mediciones.md`) |
| T-026 | M9 reservas y activación idempotente | M9 | 3 | P1 |
| T-027 | Cliente web mínimo | — | 3 | P2 |
| T-028 | E2E sobre contenedores | — | 3 | P1 |
| T-029 | Ataque cruzado y correcciones | — | 3 | P0 |
| T-030 | Manifiesto de versiones y tag final | — | 3 | P0 |

## 9. Estrategia de pruebas

| Nivel | Ubicación | Alcance | Dependencias |
|---|---|---|---|
| Dominio | `tests/dominio/` | Reglas, estados, tarifas, compatibilidad, casos borde | Ninguna |
| Integración | `tests/integracion/` | Flujos contra PostgreSQL real | Docker |
| Contrato | `tests/contrato/` | Requests/responses contra OpenAPI | API o app en memoria |
| Seguridad | `tests/seguridad/` | Autorización por recurso, prototype pollution, SQLi, rate limit | App + DB |
| Concurrencia | `tests/concurrencia/` | Q-1 a Q-6, idempotencia | App + DB |
| E2E | `tests/e2e/` | Recorrido inmediato y de reserva | Compose completo |

Reglas: un único `npm test` para los cinco primeros niveles; base en estado conocido antes de cada
test; los tests de concurrencia verifican el dato final, no sólo que no hubo error.

## 10. Entregables de documentación

| Archivo | Contenido | Fase |
|---|---|---|
| `README.md` | Alcance, comandos, roles, índice de docs | 0 |
| `docs/adr/` | Mínimo 6 ADR con alternativas | 0–2 |
| `docs/modelo.md` | Entidades, invariantes, estados, diagrama | 1 |
| `openapi.yaml` | Contrato completo | 1 |
| `docs/api.md` | Endpoints, códigos y errores | 1 |
| `docs/eventos.md` | Catálogo de eventos | 2 |
| `docs/integraciones.md` | Dependencias, versiones, contratos | 2 |
| `docs/trazabilidad.md` | Requisito → operación → regla → test | 1–3 |
| `docs/mediciones.md` | Hipótesis, entorno, comandos, tablas, conclusión | 2 |
| `docs/ataque.md` | Bitácora de ataque y respuestas | 3 |
| `docs/operacion.md` | Composición, datos, recuperación | 3 |

## 11. Riesgos y preguntas abiertas

### Riesgos

| Riesgo | Impacto | Mitigación |
|---|---|---|
| El enunciado nuevo exige nueve servicios desplegables y no acepta monolito | Alto | ADR 6 con criterio de división; confirmar con cátedra antes de TP2 |
| No haber confirmado los grupos proveedores de las tres integraciones | Alto | Acordar contratos e imágenes al inicio de TP2; mantener dobles |
| La variante C no figura en el enunciado nuevo | Medio | Mantenerla como diferencial y confirmar por escrito |
| Alcance total demasiado grande para tres integrantes | Alto | Fase 1 acotada a M1–M6 + VC; M7–M9 en fases posteriores |
| Fechas de TP1/TP2/TP3 desconocidas | Medio | Plan relativo por fases; mapear a controles al confirmar |
| Migración de ADR de PDF a Markdown con pérdida de contenido | Bajo | Revisión cruzada por otro integrante |

### Preguntas para la cátedra

1. ¿RNF-02 y RNF-04 exigen nueve servicios desplegables o se acepta un monolito modular con límites
   explícitos?
2. ¿Qué grupos y módulos proveen las tres integraciones de TP2 y con qué imágenes versionadas?
3. ¿La variante C de viajes compartidos sigue siendo obligatoria bajo el enunciado nuevo?
4. ¿El cliente web responsivo es obligatorio para nuestro grupo en TP3?
5. ¿Cuáles son las fechas exactas de TP1, TP2 y TP3?

## 12. Próximos pasos

1. Cerrar la Fase 0: documentación coherente y ADR 4–6 (hecho).
2. Confirmar con la cátedra las preguntas de la sección 11.
3. Implementar el esqueleto del proyecto y M1 como primera porción vertical.
4. Avanzar M2–M6 y variante C con sus pruebas de concurrencia.
