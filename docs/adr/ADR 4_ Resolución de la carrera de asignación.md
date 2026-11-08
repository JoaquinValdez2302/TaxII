# ADR 4: Resolución de la carrera de asignación

- **Estado:** Aceptado
- **Fecha:** 7 de noviembre de 2026
- **Módulos afectados:** M5 (solicitud y despacho), M3 (conductores), M6 (viajes, a futuro)
- **Requisitos:** RF-5.5, RF-5.6, RF-5.7, Q-1, Q-2, Q-3, Q-6

## Contexto

El requisito central del módulo M5 es la **asignación única** (RF-5.6): ante respuestas
concurrentes de varios conductores sobre la misma solicitud, exactamente uno debe quedar
asignado y el resto debe recibir un rechazo claro. El enunciado original exige demostrarlo
con cincuenta conductores aceptando simultáneamente (Q-1).

La dificultad no es sólo que gane uno. Hay **dos recursos** que se modifican en la misma
operación y viven en módulos distintos:

1. La **solicitud de despacho**, propiedad de M5 (esquema `despacho`).
2. El **estado operativo del conductor**, propiedad de M3 (esquema `conductores`).

El ADR 6 prohíbe los joins y las claves foráneas entre esquemas: M5 sólo puede tocar al
conductor a través de los puertos `evaluarCandidato`, `reservar`, `ocupar` y `liberar` que
M3 ya expone. Esto descarta de entrada cualquier solución que bloquee las dos filas dentro
de una única transacción SQL.

Además hay dos carreras derivadas que deben resolverse con el mismo mecanismo:

- **Q-2**: un cliente cancela mientras un conductor acepta. Nunca puede quedar un conductor
  ocupado sin viaje, ni una solicitud asignada a un conductor que ya se liberó.
- **Q-3**: un conductor con un viaje activo no puede aceptar otra oferta.

## Opciones consideradas

### Opción A — Transacción única con bloqueo de ambas filas

Abrir una transacción, hacer `SELECT ... FOR UPDATE` sobre la solicitud y sobre el perfil
del conductor, validar y actualizar las dos.

- A favor: atomicidad real; no hay estados intermedios observables.
- En contra: **viola el límite de módulos** del ADR 6, porque M5 escribiría el esquema
  `conductores`. Obliga a un orden de bloqueo global entre esquemas y a propagar el cliente
  de la transacción a través de los puertos, lo que acopla M5 a la implementación PostgreSQL
  de M3 y rompe los adaptadores en memoria. Riesgo de interbloqueo si M6 adquiere los mismos
  bloqueos en el orden inverso.

### Opción B — Bloqueo optimista con reintentos

Leer la solicitud con su número de versión, validar en memoria y actualizar con
`WHERE version = $n`, reintentando ante colisión.

- A favor: sin bloqueos sostenidos; buena latencia con poca contención.
- En contra: con cincuenta aceptaciones simultáneas sobre la misma fila, cuarenta y nueve
  reintentan y vuelven a colisionar. El trabajo desperdiciado crece de forma cuadrática y la
  latencia p99 se degrada justo en el escenario que el enunciado exige medir. Además, el
  reintento no tiene sentido semántico: el perdedor **no** debe reintentar, debe recibir un
  rechazo claro.

### Opción C — Advisory locks de PostgreSQL por solicitud

`pg_advisory_xact_lock(hashtext(solicitud_id))` para serializar a los aceptantes.

- A favor: serialización explícita y barata.
- En contra: el espacio de hash de 64 bits sobre UUID admite colisiones que serializarían
  solicitudes no relacionadas, degradando el throughput de forma invisible. Suma un mecanismo
  más a entender y a explicar en la defensa, sin ganar nada sobre la opción D.

### Opción D — Reserva en M3, reclamo condicional en M5 y compensación (elegida)

Secuencia de tres pasos, sin transacciones cruzadas entre esquemas:

1. **Reservar** al conductor mediante el puerto `reservar` de M3. Es un `UPDATE` condicional
   atómico (`WHERE estado_operativo = 'disponible' AND ...`) que ya existe y devuelve
   booleano. Si falla, el conductor no estaba disponible: se rechaza con `409`.
2. **Reclamar** la solicitud dentro de una transacción acotada al esquema `despacho`:
   `SELECT ... FOR UPDATE` sobre la solicitud, verificación de que sigue en `buscando` y de
   que la oferta sigue en `ofrecida`, y en el mismo paso se marca la oferta como `aceptada`
   y las demás como `descartada`.
3. **Compensar o confirmar**. Si el reclamo falla porque otro conductor ganó o porque el
   cliente canceló, se llama a `liberarReserva` sobre M3 y se responde `409`. Si el reclamo
   tiene éxito, se llama a `ocupar` para pasar al conductor de `reservado` a `ocupado`.

La compensación **no** usa `liberar`. Ese puerto existe para cerrar un viaje y deja al
conductor en `no_disponible` hasta que vuelva a anunciarse, que es lo correcto al terminar
o cancelar un viaje pero sería un castigo absurdo para quien simplemente perdió una carrera:
en el escenario Q-1 sacaría de turno a cuarenta y nueve conductores por cada solicitud. Por
eso se agrega a M3 el puerto `liberarReserva`, que deshace únicamente la transición
`disponible → reservado` y devuelve al conductor a `disponible`.

Antes del paso 1 se hace además una lectura no bloqueante del estado de la solicitud. Si ya
está cerrada, se responde `409` sin tocar a M3. No elimina la carrera —dos conductores
pueden leer `buscando` a la vez— pero hace que los que llegan después del commit del ganador
ni siquiera reserven, lo que reduce mucho el trabajo de compensación bajo contención alta.

## Decisión

Se adopta la **opción D**.

### Orden de adquisición

El orden es **siempre el mismo**: primero el conductor (M3), después la solicitud (M5).
Ningún caso de uso adquiere estos recursos en orden inverso. Como consecuencia, no existe
ciclo de espera posible y no puede haber interbloqueo entre dos aceptaciones, ni entre una
aceptación y una cancelación.

La cancelación (RF-5.7) toca los mismos recursos en el mismo orden lógico pero en sentido
liberador: reclama la solicitud con el mismo `FOR UPDATE` y recién después llama a `liberar`
sobre el conductor que figuraba asignado. Como `liberar` es idempotente respecto del estado
final, una liberación de más es inofensiva.

### Por qué esto garantiza asignación única

El único punto de serialización es el `SELECT ... FOR UPDATE` sobre la fila de la solicitud.
PostgreSQL ordena a los cincuenta aceptantes sobre esa fila; el primero la deja en `asignada`
y los otros cuarenta y nueve leen `asignada` y abortan su reclamo. No hay ventana en la que
dos transacciones vean `buscando` a la vez.

Como defensa en profundidad, y para que el invariante no dependa sólo del código de
aplicación, el esquema declara dos índices únicos parciales:

```sql
CREATE UNIQUE INDEX despacho_solicitud_activa_idx
  ON despacho.solicitudes(cliente_usuario_id)
  WHERE estado IN ('buscando', 'asignada');

CREATE UNIQUE INDEX despacho_conductor_asignado_idx
  ON despacho.solicitudes(conductor_usuario_id)
  WHERE estado = 'asignada';
```

El primero impide que un cliente tenga dos solicitudes activas aunque envíe dos peticiones
simultáneas. El segundo impide que un conductor figure asignado a dos solicitudes a la vez
(Q-3) incluso si el estado operativo de M3 quedara inconsistente por un fallo parcial.

### Ventana de inconsistencia aceptada

Entre el paso 1 y el paso 3 el conductor está en `reservado` sin solicitud asignada. Esta
ventana dura una transacción corta. Sus consecuencias son acotadas y conocidas:

- El conductor no aparece como candidato para otras solicitudes, porque
  `evaluarCandidato` exige `estado_operativo = 'disponible'`. Es decir, la ventana sólo
  puede provocar que un conductor sea **omitido** de una búsqueda, nunca una doble
  asignación.
- Si el proceso muere entre el paso 1 y el 3, el conductor queda en `reservado` sin
  solicitud asignada. Es el **riesgo residual aceptado** de esta decisión. No se resuelve en
  M5 porque la fila que habría que reparar pertenece al esquema `conductores` y M5 no puede
  listarla sin violar el límite del ADR 6. La reparación requiere un puerto nuevo en M3
  (`liberarReservasVencidas`) y se difiere a M6, que necesitará el mismo barrido para los
  viajes abandonados. Mientras tanto el conductor **no puede** desbloquearse por sí mismo,
  porque `establecerDisponibilidad` rechaza las transiciones desde `reservado` y `ocupado`:
  la recuperación es manual hasta que exista ese puerto. La ventana es de milisegundos y
  sólo se materializa si el proceso cae exactamente dentro de ella.

Se acepta a cambio de no violar el límite entre módulos. La alternativa —ocupar al conductor
después de reclamar la solicitud— tendría la ventana inversa, que sí es peligrosa: una
solicitud asignada a un conductor que todavía figura disponible y puede ser ofertado a otra.

### Idempotencia

La aceptación y la cancelación se exponen con `Idempotency-Key` a través del
`ejecutarIdempotente` ya existente (Q-6). El alcance de la clave incluye el identificador
del actor y el del recurso, de modo que dos clientes distintos no puedan colisionar en la
misma clave.

## Consecuencias

### Positivas

- El límite entre M3 y M5 se mantiene intacto: M5 nunca escribe el esquema `conductores`.
- Funciona igual con los adaptadores en memoria, porque el reclamo en memoria es un bloque
  síncrono sin `await` intermedio, que en el modelo de concurrencia de Node.js es atómico.
  Esto permite correr la carrera Q-1 sin Docker.
- Sin reintentos: el perdedor recibe `409 SOLICITUD_NO_DISPONIBLE` de inmediato, que es la
  semántica que el enunciado pide.
- El orden de bloqueo único hace que la ausencia de interbloqueos sea demostrable por
  inspección, no por pruebas de carga.

### Negativas

- Hay una compensación explícita (`liberar`) que debe ejecutarse en el camino de error. Si
  se agrega un nuevo camino de salida en `responderOferta`, hay que acordarse de compensar.
  Esto se mitiga concentrando toda la lógica en un único caso de uso y cubriéndolo con el
  test de cancelación concurrente.
- El estado `reservado` es observable por el propio conductor durante unos milisegundos.
- La tarea de vencimientos pasa a ser parte del camino crítico de corrección, no sólo una
  limpieza: sin ella, un fallo de proceso deja conductores reservados. Debe monitorearse.

## Criterio de revisión

Esta decisión se revisa si ocurre alguna de estas condiciones:

1. Las mediciones de la Fase 2 muestran que la contención sobre la fila de la solicitud
   domina la latencia p99 del endpoint de respuesta a ofertas.
2. M6 necesita modificar la solicitud y el conductor en la misma operación, lo que
   introduciría un segundo orden de adquisición.
3. El despliegue deja de ser un monolito modular (ADR 6) y los módulos pasan a tener bases
   separadas, caso en el que la compensación debería convertirse en una saga con reintentos
   y bandeja de salida.

## Referencias

- `docs/plan.md`, secciones 2.2 y 7 (fase 1, carreras Q-1 a Q-8).
- ADR 2: persistencia con SQL puro sobre PostgreSQL.
- ADR 6: arquitectura distribuida y propiedad de datos por módulo.
- `src/dominio/despacho/servicio.js`, caso de uso `responderOferta`.
- `tests/concurrencia/asignacion.test.js`.
