# ADR 9: Viajes compartidos, capacidad y reparto

- **Estado:** Aceptado.
- **Fecha:** 10 de noviembre de 2026.
- **Participantes:** Joaquín Rubén Valdez, Ian Gabriel Hakanson, Lucas Rabinovich.

## Contexto

La variante C exige que varios pasajeros compartan un vehículo cuando sus recorridos son
compatibles. El vehículo tiene una capacidad máxima, cada pasajero debe conocer su precio antes
de confirmar y el sistema no puede asignar dos veces el último lugar ni permitir que alguien se
incorpore cuando el viaje ya superó el estado admitido (VC-1 a VC-7).

M6 ya administra el ciclo de vida de un viaje con un pasajero principal y una máquina de estados
en `src/dominio/viajes/modelos.js`. M5 crea la solicitud y asigna un conductor; M3 es dueño de la
capacidad del vehículo; M4 expone el cálculo de rutas a través de `ServicioMapas`. La variante C
debe agregarse sin consultar esquemas de otros módulos ni duplicar sus reglas.

## Decisiones

### 1. M6 es dueño de los acompañantes

Se agrega la tabla `viajes.pasajeros`, con el viaje, el cliente, su origen y destino, el estado de
la incorporación, el desvío, la demora, el precio y la regla de reparto. El pasajero que originó
la solicitud sigue siendo el `cliente_usuario_id` de `viajes.viajes`; los acompañantes no crean
una solicitud nueva en M5. Así se conserva la trazabilidad del despacho original y se evita que un
viaje compartido dependa de dos asignaciones distintas.

**Alternativa descartada:** crear una solicitud de despacho por acompañante y asignarla al mismo
conductor. Agrega una segunda carrera de asignación, duplica ofertas y hace más difícil garantizar
que todos viajen en el mismo vehículo. Se revisará si M9 exige reservas compartidas con conductores
distintos.

### 2. La capacidad se congela al abrir el viaje

Al crear el viaje, M6 pide a M3 la capacidad del vehículo asignado mediante un puerto nuevo y la
guarda en `viajes.viajes.capacidad_pasajeros`. La incorporación compara la cantidad de pasajeros
activos contra ese valor. La capacidad no se recalcula después: un cambio posterior del vehículo no
puede alterar un viaje ya iniciado.

**Alternativa descartada:** consultar M3 en cada incorporación. Permite que una modificación del
vehículo cambie las reglas de un viaje en curso y obliga a una llamada entre módulos dentro de la
zona crítica.

### 3. Compatibilidad por desvío y demora máximos

Para incorporar a un pasajero se calcula la ruta `origen actual → nuevo origen → nuevo destino →
destino actual` con el puerto `ServicioMapas`. El desvío es la diferencia de distancia contra la
ruta actual y la demora es la diferencia de duración estimada entre ambas rutas. La incorporación
se acepta sólo si el desvío no supera `VIAJES_COMPARTIDO_DESVIO_MAXIMO_M` y la demora no supera
`VIAJES_COMPARTIDO_DEMORA_MAXIMA_S`. Ambos valores son configurables por entorno y sus valores por
omisión son 2000 m y 600 s. Los puntos actuales se toman del viaje; por eso la regla es
determinista y no depende de la posición del conductor.

Sólo se admite incorporar con el viaje en `asignado` o `arribado`. En `en_curso` se responde
`409 INCORPORACION_NO_PERMITIDA` (VC-5 y Q-5). Si el viaje ya está terminal, tampoco se admite.

**Alternativa descartada:** aceptar cualquier recorrido y confiar en que el conductor lo resuelva.
Incumple VC-1 y VC-2 y vuelve imposible explicar el precio al pasajero antes de confirmar.

### 4. Precio simulado por pasajero hasta que exista M7

El puerto `ServicioTarifas` se amplía con una estimación de tarifa compartida. Hasta que M7
implemente la tarifa real, el adaptador simulado usa una regla documentada: importe base más costo
por distancia y por tiempo, dividido en partes iguales entre los pasajeros activos. La respuesta
declara `origen: "tarifas-simulado"` y la regla aplicada. El pasajero obtiene una cotización antes
de confirmar y la incorporación devuelve el precio efectivamente registrado. Cuando M7 exista, se
reemplaza sólo el adaptador.

**Alternativa descartada:** no mostrar el precio hasta el cierre. Incumple VC-4 y deja al pasajero
sin información para aceptar el viaje compartido.

### 5. Incorporación atómica e idempotente

En PostgreSQL la incorporación se ejecuta en una transacción que bloquea la fila del viaje con
`SELECT ... FOR UPDATE`, verifica el estado, cuenta los pasajeros activos, comprueba que el cliente
no tenga otro viaje activo y recién entonces inserta. Un índice único parcial sobre
`viajes.pasajeros(cliente_usuario_id) WHERE estado = 'activo'` impide que el mismo cliente sea
acompañante en dos viajes activos; la comprobación de dominio cubre además el caso de que sea
principal en otro viaje. En memoria la operación equivalente es síncrona, porque Node ejecuta un
solo hilo.

La incorporación HTTP acepta `Idempotency-Key`; la cotización no crea recursos y no la exige. Las
carreras Q-4 (dos pasajeros por el último lugar) y Q-5 (incorporación con el vehículo en camino) se
prueban en memoria y contra PostgreSQL.

**Alternativa descartada:** contar pasajeros fuera de la transacción y confiar en el índice único.
El índice protege la duplicación del mismo pasajero, pero no la suma de pasajeros distintos sobre
la capacidad.

### 6. Historial y participantes incluyen a los acompañantes

`obtenerParticipantesViaje`, el historial del cliente y el viaje activo del pasajero se calculan
como la unión del pasajero principal y sus acompañantes. Mientras el viaje está abierto cuentan los
activos; al finalizar pasan a `finalizado` y al cancelarse a `cancelado`, para conservarlos en el
historial y permitir las calificaciones sin que el índice único los siga bloqueando. M2 consulta
`obtenerParticipantesViaje` sólo cuando el actor no es el pasajero principal, de modo que un
acompañante también puede calificar al conductor. M3 ya recibía `clienteUsuarioIds` como lista y
no cambia su dominio. El historial conserva qué pasajeros compartieron cada viaje y con qué regla
de reparto (VC-7).

### 7. Límites conocidos de concurrencia

La protección atómica cubre la capacidad y el estado del viaje, pero quedan dos bordes que este
incremento documenta en lugar de resolver:

- **El precio no se recalcula en la misma sección crítica que el cupo.** La cotización y el precio
  persistido se calculan antes de que el repositorio bloquee la fila del viaje y cuente los
  acompañantes. Si dos clientes distintos se incorporan a la vez, ambos pueden cotizar sobre la
  misma cantidad previa y pagar una fracción mayor que la que corresponde al conteo final. La
  capacidad sigue siendo correcta porque el conteo y la inserción sí son atómicos. M7 o una
  revisión de VC-4 deberá decidir si el reparto se congela por cotización o se recalcula bajo la
  misma transacción.
- **La exclusión de viaje activo no cruza las dos tablas.** El índice parcial
  `pasajeros_cliente_activo_idx` impide que un cliente sea acompañante en dos viajes activos y el
  índice `viajes_cliente_activo_idx` impide que sea principal en dos, pero no existe una
  restricción única común entre `viajes.viajes` y `viajes.pasajeros`. La comprobación de dominio
  detecta un viaje principal ya existente al incorporar al acompañante; no cubre por sí sola que
  ese cliente pase a ser principal de otro viaje justo después. Cerrar ese caso exige una tabla
  única de participantes activos, un bloqueo por cliente o un trigger; Q-4 (el último asiento)
  sigue cubierta por el bloqueo y el índice parcial.

## Consecuencias

- **Gana el sistema:** un viaje compartido con capacidad verificable, precio conocido antes de
  confirmar y una regla de compatibilidad explícita y testeable.
- **Pierde el sistema:** dos tablas/columnas y dos migraciones nuevas, más una consulta de ruta
  por incorporación.
- **Queda más difícil:** mantener la coherencia entre la capacidad congelada y el vehículo real, y
  reemplazar el adaptador simulado de tarifas sin cambiar el contrato.

## Criterios de revisión

Este ADR se revisará si M7 cambia la regla de reparto, si M9 necesita reservas compartidas, si la
medición de rutas vuelve costosa la incorporación o si aparece un requisito de capacidad dinámica
por tipo de servicio.

## Trazabilidad

- **VC-1 y VC-2:** regla de desvío y demora en la cotización y en la incorporación.
- **VC-3:** capacidad congelada y conteo atómico.
- **VC-4:** cotización previa y precio registrado con `origen` y regla.
- **VC-5:** estados admitidos y rechazo en `en_curso`.
- **VC-6:** `Idempotency-Key` en la incorporación.
- **VC-7:** tabla de pasajeros e historial conjunto.
- **RNF-08:** Q-4 y Q-5 contra PostgreSQL y en memoria.

## Adenda M7 (21 de noviembre de 2026)

El corte 1a de M7 reemplaza el adaptador simulado de la decisión 4. La regla de reparto no
cambia: sigue siendo **partes iguales** (`partes_iguales`), pero ahora la calcula M7 con
parámetros versionados en `tarifas.parametros`.

- La respuesta de `estimarViajeCompartido` declara `origen: "tarifas"` (ya no
  `"tarifas-simulado"`). Los pagos existen desde los cortes 2, 3a y 3b de M7, pero son
  **simulados**: `origen` identifica el motor de cálculo, no una pasarela ni un cobro real.
- El total se calcula en centavos con la fórmula de ADR 11. La cotización compartida muestra
  `round(total / pasajeros)` por pasajero; la tarifa final (`calcularTarifaFinal`) reparte
  `floor(total / n)` y asigna el residuo al último, de modo que la suma sea exactamente el
  total. La diferencia entre ambos es como máximo un centavo.
- El `detalle` incluye `versionParametros` y `totalEstimado`, de modo que el precio registrado
  se puede explicar con la versión que lo produjo.
- El riesgo residual de la decisión 7 sigue vigente: el precio de la incorporación se calcula
  antes del bloqueo que cuenta los acompañantes. M7 no lo cambia en este corte; resolverlo
  exige recalcular bajo la sección crítica de M6.
- M9 deberá volver a cotizar al activar una reserva compartida; una cotización vencida no es
  una promesa de precio.

La condición de revisión sobre un cambio de regla de reparto sigue abierta.

