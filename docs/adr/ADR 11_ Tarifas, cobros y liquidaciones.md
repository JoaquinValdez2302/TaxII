# ADR 11: Tarifas, cobros y liquidaciones

- **Estado:** Aceptado.
- **Fecha:** 21 de noviembre de 2026.
- **Módulos afectados:** M7 (tarifas), M6 (viajes), M4 (ubicación/mapas), M9 (reservas).
- **Requisitos:** RF-7.1 implementado en el corte 1a; RF-7.2 en el corte 2 (medios simulados);
  RF-7.3 y RF-7.6 en los cortes 3a (dominio y persistencia) y 3b (HTTP); RF-7.4 y RF-7.5
  implementados en los cortes 4a (dominio y persistencia) y 4b (HTTP); RF-7.7 implementado
  (órdenes, autorizaciones, capturas, rechazos, cargos y reintegros); RF-7.8 implementado en
  dominio y persistencia en el corte 5a y expuesto por HTTP en el corte 5b. **M7 queda completo
  con los cortes 1a–5b.**

## Contexto

M6 ya cierra viajes y cancelaciones, pero hasta este incremento el precio lo producía un
adaptador local y determinista, `crearServicioTarifasSimulado`, que no persistía parámetros ni
cotizaciones. El puerto `ServicioTarifas` estaba bien trazado, pero su único adaptador no era
M7. Al mismo tiempo, RF-7.1 exige una estimación basada en tipo de vehículo, distancia,
tiempo y parámetros configurables, y RF-6.6 necesita un importe de cancelación coherente con
esos parámetros.

Este corte implementa el motor de precios: parámetros versionados, cotizaciones persistidas con
vencimiento y los dos cálculos que M6 consume (cargo de cancelación y estimación compartida).
**No** implementa medios de pago, órdenes, autorizaciones, capturas, reintegros ni
liquidaciones; esas piezas quedan para los cortes siguientes y para TP3.

## Decisión 1: dinero en centavos enteros

Los importes se guardan, calculan y reparten en **centavos enteros** (`integer` en PostgreSQL).
La vista pública (`ParametrosTarifa.aPublico()`, `Cotizacion.aPublico()` y las respuestas de
M6) expone `importe` como número decimal con dos posiciones, para conservar el contrato que ya
consumen `cargoCancelacion` y el `precio` del acompañante.

Razones:

- Sumar y repartir en `float` acumula errores: `0.1 + 0.2 !== 0.3`. Un reparto de tres partes
  puede terminar con 99,99 en vez de 100,00.
- El redondeo se hace **una sola vez por término**, al pasar de la multiplicación a centavos:
  `round(porKmCentavos * km)` y `round(porMinutoCentavos * min)`.
- La base de datos guarda la representación exacta y la API no necesita justificar decimales
  binarios.

La conversión está centralizada en `src/dominio/tarifas/valores.js`
(`centavosADecimal`, `decimalACentavos`, `desglosePublico`). Ningún caso de uso hace aritmética
monetaria con `float`.

## Decisión 2: fórmula y mínimo

La tarifa de viaje se calcula con una única fórmula:

```text
totalCentavos = max(minimoCentavos,
                    baseCentavos
                    + round(porKmCentavos * kilometros)
                    + round(porMinutoCentavos * minutos))
```

**El mínimo es `viajeBaseCentavos`.** Este corte no agrega un séptimo parámetro: la base es,
por definición, lo mínimo que cuesta un viaje. La decisión es deliberada para no inventar una
variable de entorno o una columna que el enunciado no pide; si en TP3 aparece una tarifa mínima
distinta de la base, se agrega como campo propio y se versiona junto con el resto.

El tipo de vehículo y la cantidad de plazas se validan y se guardan en la cotización, pero hoy
no cambian la fórmula: existe un único conjunto de parámetros. Se documenta como brecha de
RF-7.1; una tarifa diferenciada por tipo de vehículo se resuelve agregando parámetros por tipo
en una versión futura, sin cambiar el contrato de M6.

Los valores por omisión son los históricos, expresados en pesos y persistidos en centavos:

| Parámetro | Valor | Centavos |
|---|---:|---:|
| `cargoCancelacion.base` | 500,00 | 50 000 |
| `cargoCancelacion.porKm` | 50,00 | 5 000 |
| `cargoCancelacion.maximo` | 3 000,00 | 300 000 |
| `viaje.base` / mínimo | 800,00 | 80 000 |
| `viaje.porKm` | 300,00 | 30 000 |
| `viaje.porMinuto` | 50,00 | 5 000 |
| moneda | ARS | — |
| comisión | 20 % | — |

## Decisión 3: parámetros versionados

`tarifas.parametros` es una tabla de versiones inmutables:

- `version` es única y creciente.
- `vigente_desde` / `vigente_hasta` delimitan la vigencia; la versión activa tiene
  `vigente_hasta IS NULL`.
- Un **índice único parcial** garantiza que exista como máximo una versión activa. No alcanza
  con un índice común sobre `vigente_hasta`, porque PostgreSQL considera distintos los `NULL`.
- Reemplazar parámetros es una operación **sólo de administrador**. Cierra la versión vigente
  (`vigente_hasta = nueva.vigenteDesde`) e inserta la siguiente dentro de la misma transacción,
  con `SELECT ... FOR UPDATE` sobre la fila activa. Dos reemplazos concurrentes se serializan y
  un choque residual se traduce en `409 PARAMETROS_TARIFA_EN_CONFLICTO`, nunca en dos activas.
- Las cotizaciones guardan `parametros_id` y `version_parametros`: un precio viejo se puede
  explicar con la versión que lo produjo aunque ya no esté vigente.

`TARIFAS_*` sigue siendo el valor por omisión del adaptador en memoria y de la documentación.
**En PostgreSQL la base es la fuente de verdad**: cambiarla por entorno no altera los precios
de producción, sólo el arranque en memoria y los valores sembrados por la migración 018.

## Decisión 4: cotización y tarifa final son cosas distintas

- **Cotización (`tarifas.cotizaciones`)**: estimación persistida con `expira_en`. Se calcula
  con `ServicioMapas.estimarRuta` sobre origen y destino, se guarda con la versión de
  parámetros usada y vence por `TARIFAS_COTIZACION_TTL_MS` (600 000 ms por omisión). Es de
  lectura exclusiva de su dueño y **no mueve dinero ni reserva un vehículo**.
- **Tarifa final (`calcularTarifaFinal`)**: se calcula con `viaje.recorrido`, es decir, con la
  distancia y duración reales informadas al finalizar. Es cálculo puro: no persiste un cobro.
  El registro financiero pertenece al corte de pagos.

Una cotización vencida no se borra: se marca `expirada` al leerla. La decisión de rechazarla o
reemplazarla será del consumidor (M5/M9) cuando exista el endpoint correspondiente.

## Decisión 5: frontera M6/M7

La política de cancelación sigue en M6 (ADR 8, decisión 3): **M6 decide si corresponde cargo**
según el estado del viaje y la ventana de gracia; **M7 sólo pone el precio**. Mover la política
a M7 obligaría a M7 a conocer la máquina de estados de viajes y rompería la propiedad de datos.

El contrato existente se conserva:

```text
calcularCargoCancelacion({ viaje, motivo })
  -> { importe, moneda, origen, detalle }

estimarViajeCompartido({ viaje?, ruta, cantidadPasajeros })
  -> { importe, moneda, origen, reglaReparto, detalle }
```

El único cambio observable es `origen`: pasa de `tarifas-simulado` a `tarifas`. Un importe con
`origen: "tarifas"` fue calculado por M7; **no significa que se haya cobrado**.

## Decisión 6: M7 usa `ServicioMapas` directamente

Para estimar distancia y duración, M7 usa el puerto compartido `ServicioMapas` y no el servicio
de ubicación de M4. Usar el servicio completo agregaría la arista M7 → M4; como M4 ya depende de
M3 y M3 de M6 (por `ServicioViajes`), el ciclo M3 → M6 → M7 → M4 → M3 volvería a aparecer. El
puerto de mapas es independiente y no conoce módulos de negocio, así que esta es la dependencia
mínima. La decisión queda alineada con ADR 6 (propiedad de datos y composición) y ADR 8
(decisión 6).

## Decisión 7: reparto compartido y redondeo

La regla es **partes iguales** (`partes_iguales`), la misma que documenta ADR 9:

- El total se calcula en centavos con la fórmula de la decisión 2.
- `repartirEnCentavos(total, n)` asigna `floor(total / n)` a cada pasajero y el residuo
  (`total - base * n`, entre 0 y `n - 1` centavos) al **último**. Así la suma de las partes es
  exactamente el total; nunca se pierde ni se inventa un centavo.
- La **cotización compartida** que consume M6 muestra un importe por pasajero redondeado al
  centavo (`round(total / n)`), porque es una estimación previa. La **tarifa final** es la que
  garantiza el reparto exacto. La diferencia máxima es un centavo y se documenta en ADR 9.

El precio de la cotización compartida se calcula antes de que M6 bloquee la fila del viaje para
contar acompañantes. Persiste el riesgo residual del ADR 9, decisión 7: dos incorporaciones
simultáneas pueden conservar el reparto cotizado aunque cambie el conteo final. M7 no lo
resuelve en este corte porque exigiría recalcular bajo la sección crítica de M6.

## Decisión 8: pasarela simulada, idempotencia y liquidaciones (cortes siguientes)

Este ADR fija el rumbo, aunque el código todavía no lo implemente:

- **Pasarela simulada.** No se usa una pasarela real. Los cortes de pago agregarán un puerto
  `PasarelaPagos` con adaptador simulado y otro de contrato, igual que mapas. M7 no cobra en
  este corte.
- **Idempotencia de negocio.** Toda orden de cobro o reintegro tendrá una clave de negocio
  (`orden_id`, `viaje_id` + actor + concepto) además de `Idempotency-Key` en HTTP. La repetición
  de una orden no puede producir dos movimientos (RF-7.6). La cotización no la exige porque no
  crea efectos financieros; la incorporación compartida ya la exige en M6.
- **Comisión y liquidación.** `parametros.comision_pct` (20 % por omisión) se versiona junto con
  los precios. La liquidación al conductor (RF-7.8) calculará comisión y neto en un corte
  posterior; este corte sólo guarda el porcentaje para que la tarifa final sea explicable.
- **Historial financiero (RF-7.7).** Las autorizaciones, capturas, rechazos, cargos y reintegros
  se guardarán como eventos inmutables en el esquema de tarifas, con referencia al viaje y a la
  versión de parámetros. No hay tabla de pagos todavía.
- **M9.** Las reservas usarán `calcularCotizacion` para mostrar el precio antes de confirmar y
  volverán a cotizar al activar la solicitud. La cotización vencida no es una promesa de precio:
  la reserva deberá pedir una nueva o aceptar la vigente según su propia regla.

## Adenda (corte 3a): órdenes, captura simulada y finalización no bloqueante

Esta adenda documenta lo implementado en el corte 3a. **RF-7.3 (autorización y captura) y
RF-7.6 (idempotencia de pago) quedan cubiertos a nivel de dominio y persistencia con una
pasarela simulada**; sus endpoints HTTP son del corte 3b. RF-7.5 (reintegros) y RF-7.8
(liquidaciones) siguen fuera de alcance, igual que el historial financiero completo de RF-7.7
(este corte sólo deja el ledger de operaciones de cobro).

### Decisión 9: estados de la orden y política de reintento

La orden de cobro (`tarifas.ordenes`) tiene estos estados:

```text
pendiente -> autorizada -> capturada
pendiente -> capturada
capturada -> reintegrada_parcial | reintegrada_total   (corte 5)
pendiente -> cancelada                                  (corte posterior)
```

Un **rechazo no es terminal**. La orden permanece `pendiente` con
`motivoEstado = 'PAGO_RECHAZADO'` y se registra una operación `rechazo` en
`tarifas.operaciones`; el pagador puede reintentar con otro método mediante `pagarOrden`. Si el
pagador no tiene método, la orden queda `pendiente` con `motivoEstado = 'SIN_METODO_PAGO'`. La
captura sólo se permite una vez: el `UPDATE` condicional exige `estado = 'pendiente'`, y el
historial usa `(orden_id, tipo, referencia)` como clave única. Esta última es la idempotencia
de negocio de RF-7.6, independiente de la `Idempotency-Key` HTTP que agregará el corte 3b.

### Decisión 10: una orden por pagador y reparto exacto

Cada viaje genera **una orden por pagador** (principal y acompañantes). Un índice único
parcial sobre `(viaje_id, usuario_id, tipo)` garantiza que repetir la finalización no cree
otra orden; el patrón equivalente queda preparado para `(reserva_id, usuario_id, tipo)` de M9.
El importe de cada orden es la parte exacta del reparto de ADR 9: `floor(total / n)` y el
residuo al último, de modo que la suma de las órdenes es exactamente el total del viaje. La
orden no se reescribe cuando cambia la tarifa: guarda versión de parámetros, desglose y regla
en `detalle`, y la comisión y el neto se calculan con la versión vigente al capturar.

### Decisión 11: contrato de la pasarela simulada e idempotencia

`PasarelaPagos` es un puerto de dominio con un único adaptador, `crearPasarelaPagosSimulada`:

```text
autorizar({ orden, metodo })
  -> { estado: 'autorizada', referencia: 'sim-aut-<ordenId>' }
  -> { estado: 'rechazada', motivo: 'FONDOS_INSUFICIENTES' }   // referencia sim-rechazo-0000

capturar({ orden, autorizacion })
  -> { estado: 'capturada', referencia: 'sim-cap-<ordenId>' }
```

No hay red, no se recibe un PAN ni un CVV y no se registran tokens. Las referencias son
deterministas por orden, así que repetir autorización o captura devuelve el mismo valor. El
rechazo **no se memoriza**: es determinista por la referencia del método, de modo que el
mismo método vuelve a rechazar y uno distinto puede aprobar. El historial conserva el rechazo
con una referencia también determinista (`sim-rechazo-<ordenId>`) y no lo duplica.

### Decisión 12: atomicidad de la captura

La llamada a la pasarela ocurre **fuera** de la transacción de base. Después, el adaptador
PostgreSQL actualiza la orden con `UPDATE ... WHERE id = $1 AND estado = 'pendiente'` e
inserta las operaciones `autorizacion` y `captura` en la misma transacción. Si dos pagos
concurrentes llegan a la pasarela, ambos reciben las mismas referencias, pero sólo uno gana la
actualización condicional: el otro lee la orden ya capturada y no duplica operaciones. En
memoria, la verificación y la escritura no tienen `await` intermedio.

### Decisión 13: M6 finaliza aunque M7 falle

M6 llama a `registrarTarifaFinal` después de completar la solicitud y liberar al conductor. La
llamada está envuelta en `try/catch` y se registra en el logger; **el viaje permanece
finalizado** aunque M7 o la pasarela no estén disponibles. No se agrega un campo nuevo al
viaje ni se cambia su respuesta. La conciliación es reintentar `registrarTarifaFinal` (es
idempotente por viaje/pagador) o pagar la orden pendiente con `pagarOrden`. M6 tampoco depende
de que el pagador tenga método: la orden queda pendiente con su motivo.

### Consecuencias de la adenda

- El cobro sigue siendo **simulado**: no hay pasarela real, red ni conciliación bancaria.
- El historial financiero de RF-7.7 se limita a las operaciones de cobro de este corte; los
  reintegros de RF-7.5 y las liquidaciones de RF-7.8 quedan para los cortes 4 y 5.
- Los endpoints HTTP de órdenes, sus esquemas Zod y su `Idempotency-Key` se agregan en el
  corte 3b; este corte no modifica `openapi.yaml` ni `docs/api.md`.
- La creación de órdenes y la captura tienen garantías distintas: PostgreSQL aporta índices
  únicos, `UPDATE` condicional y transacción; el adaptador en memoria reproduce la semántica
  pero su atomicidad depende del hilo único de Node. `tests/integracion/tarifas-ordenes-pg.test.js`
  prueba las garantías reales.

## Adenda (cortes 4a y 4b): cargos de cancelación, reintegros e historial administrativo

Esta adenda documenta lo implementado en los cortes 4a y 4b. **RF-7.4 y RF-7.5 quedan
implementados**: el cargo de cancelación se registra como una orden más y el reintegro total o
parcial se ejecuta sin pasarela real. En estos cortes RF-7.7 cubre órdenes y operaciones
(incluido `reintegro`); las liquidaciones de RF-7.8 llegan en los cortes 5a y 5b.

### Decisión 14: el cargo de cancelación es una orden `cancelacion`

M6 sigue decidiendo **si** corresponde el cargo (ADR 8, decisión 3); M7 sólo pone el precio y lo
persiste. `registrarCargoCancelacion` calcula el importe con la misma función que
`calcularCargoCancelacion` (base + costo por kilómetro estimado, acotado por el tope de la
versión vigente) y crea una orden con:

- `tipo = 'cancelacion'`;
- `conductorUsuarioId = null`, porque no hubo servicio que liquidar;
- idempotencia de negocio por `(viaje_id, usuario_id, tipo)`, la misma clave que usa la tarifa
  final: repetir la cancelación devuelve la orden existente y no vuelve a cobrar;
- captura simulada si el pagador tiene método predeterminado activo; si no, queda `pendiente`
  con `SIN_METODO_PAGO`, y un rechazo la deja `pendiente` con `PAGO_RECHAZADO`.

La migración `021_tarifas_cancelacion_reintegros.sql` amplía el `CHECK` de `tipo` para admitir
`'cancelacion'` y agrega el índice `(tipo, creado_en DESC, id)` que usa el historial
administrativo. **No se agregan columnas**: `reintegrado_centavos` y `tarifas.operaciones` ya
existían desde la migración 020.

### Decisión 15: reintegro y saldo reintegrable

Un reintegro de RF-7.5 sólo se admite desde `capturada` o `reintegrada_parcial`. El saldo es:

```text
reintegrableCentavos = max(0, importeCentavos - reintegradoCentavos)
```

El importe pedido debe ser positivo y no superar ese saldo. Un exceso responde
`409 REINTEGRO_INVALIDO`; un estado que no admite reintegro (pendiente, autorizada, cancelada o
ya reintegrada por completo) responde `409 ORDEN_NO_REINTEGRABLE`.

`reintegradoCentavos` es un **acumulado**: cada reintegro suma y el estado pasa a
`reintegrada_parcial` mientras quede saldo, o a `reintegrada_total` cuando el acumulado alcanza
el importe capturado. El dominio genera la referencia `sim-ref-<uuid>` y el adaptador inserta
una operación `reintegro` en `tarifas.operaciones` con `estado = 'reintegrada'` y
`datos = { motivo }`. **No hay llamada de red ni reintegro real**: la operación es un evento
contable, igual que la captura simulada. La unicidad `(orden_id, tipo, referencia)` impide
duplicar el evento.

### Decisión 16: atomicidad del reintegro

El adaptador PostgreSQL ejecuta el reintegro en una transacción que primero bloquea la orden
con `SELECT ... FOR UPDATE` y luego revalida estado, importe y saldo antes de escribir el
acumulado y la operación. Dos reintegros concurrentes con claves de idempotencia distintas no
pueden superar el importe capturado: el segundo ve el acumulado actualizado. El adaptador en
memoria reproduce la misma sección crítica sin `await` entre la verificación y la escritura,
pero su garantía depende del hilo único de Node; `tests/integracion/tarifas-reintegros-pg.test.js`
prueba el bloqueo real y el estado final en la base.

### Decisión 17: endpoints HTTP e idempotencia

El corte 4b expone:

- `GET /admin/tarifas/ordenes` — roles `operador` y `administrador`. Lista **todas** las
  órdenes con filtros opcionales `estado`, `tipo` (`viaje`/`cancelacion`), `usuarioId`,
  `viajeId` y días `desde`/`hasta` inclusivos en UTC. Orden `creadoEn DESC, id DESC` con
  cursor-desplazamiento y `total` de todas las coincidencias. Es una lectura: no usa
  `Idempotency-Key`.
- `POST /admin/tarifas/ordenes/{ordenId}/reintegros` — roles `operador` y `administrador`.
  Cuerpo estricto `{ importe, motivo }`; responde `201 { orden, operacion }`. Usa
  `Idempotency-Key` con alcance `tarifas.reintegro:{actorId}:{ordenId}`: repetir la misma clave
  con el mismo cuerpo devuelve el resultado guardado con `idempotent-replayed: true` y no
  registra un segundo reintegro; otro cuerpo con la misma clave responde
  `409 CLAVE_IDEMPOTENCIA_REUTILIZADA`. Un error libera la clave para permitir el reintento.

Ninguno de los dos publica tokens, PAN, CVV, `detalle` ni `actorUsuarioId`; la orden se toma de
la URL y el actor del token, nunca del cuerpo.

### Consecuencias de la adenda

- El historial financiero de RF-7.7 incluye ahora órdenes `viaje` y `cancelacion`, sus
  estados y las operaciones `autorizacion`, `captura`, `rechazo` y `reintegro`.
- El cobro y el reintegro siguen siendo **simulados**: no hay pasarela real, red,
  conciliación bancaria ni devolución de dinero.
- Las **liquidaciones al conductor (RF-7.8)** se agregan en el corte 5a a nivel de dominio y
  persistencia; `comision_centavos` y `neto_centavos` se calculan al capturar y ahora se
  agregan en un asiento de liquidación con pago simulado.
- La API crece con dos endpoints administrativos y sus esquemas Zod; `openapi.yaml` pasa a la
  versión 0.14.0 y `docs/api.md` documenta el contrato.

## Adenda (corte 5a): liquidaciones al conductor

Esta adenda documenta el corte 5a. **RF-7.8 queda implementado a nivel de dominio y
persistencia, con pago simulado**; sus endpoints HTTP son del corte 5b y se documentan en la
adenda siguiente. No se toca `openapi.yaml`, `docs/api.md` ni el README en este corte.

### Decisión 18: qué se liquida y cómo se reparte un reintegro

Una liquidación cubre **un conductor** y un rango de días **inclusivo** `desde`..`hasta` en
UTC, medido sobre `ordenes.capturado_en`. Las candidatas son órdenes `tipo = 'viaje'`, del
conductor, en estado `capturada` o `reintegrada_parcial`, con `capturado_en` dentro de la
ventana y que todavía no pertenecen a ninguna liquidación. Las órdenes `cancelacion` nunca se
liquidan porque no tienen conductor, y una `reintegrada_total` no deja bruto.

Por orden se liquida:

```text
bruto    = importeCentavos - reintegradoCentavos
neto     = netoCentavos - round(reintegradoCentavos * netoCentavos / importeCentavos)
comision = bruto - neto
```

El neto se acota a `[0, netoCentavos]` y una orden de importe cero devuelve cero. El redondeo
ocurre una sola vez por línea y la comisión es la **diferencia exacta**, de modo que
`comision + neto = bruto` en cada línea y, sumando, en el total. Se omiten las líneas con bruto
cero; si no queda ninguna, el alta responde `409 SIN_ORDENES_LIQUIDABLES`. Todas las
candidatas deben compartir `moneda`; si no, `409 MONEDA_INCONSISTENTE`.

La intuición del reintegro proporcional: si se devolvió el 40 % del importe, el conductor
también deja de percibir el 40 % de su neto, sin que la plataforma regale ni retenga centavos
por el redondeo.

### Decisión 19: idempotencia, solapamiento y bloqueo

La clave de negocio es `(conductorUsuarioId, desde, hasta)` y tiene índice único. Repetirla
devuelve la liquidación existente con `creada: false` y **no recalcula** aunque hayan aparecido
órdenes nuevas en el período: un período liquidado es inmutable. Cualquier otro período que se
solape con uno del mismo conductor responde `409 PERIODO_SOLAPADO`; periodos contiguos (`20..20`
y `21..21`) son válidos.

`crearSiFalta` es una sola transacción PostgreSQL:

1. `pg_advisory_xact_lock(hashtext('liquidacion:' || conductorUsuarioId))` serializa todas las
   altas del conductor, incluso de períodos distintos.
2. Busca la clave exacta y devuelve la existente con sus líneas.
3. Rechaza el solapamiento.
4. Bloquea **cada orden candidata con `SELECT ... FOR UPDATE` en orden de `id`** y revalida
   estado, conductor, ventana de captura, `reintegrado_centavos` y que no esté ya incluida. Si
   algo cambió responde `409 LIQUIDACION_DESACTUALIZADA` y el operador debe reintentar.
5. Inserta la liquidación y sus líneas. `UNIQUE (orden_id)` en `liquidacion_ordenes` es la
   última defensa contra incluir dos veces la misma orden.

El bloqueo de una sola orden en el reintegro y el bloqueo del conjunto ordenado por `id` en la
liquidación respetan el orden del ADR 4. Si el reintegro gana, la liquidación detecta el
`reintegrado_centavos` distinto y no escribe; si la liquidación gana, el reintegro que espera el
`FOR UPDATE` encuentra la línea y responde `409 ORDEN_EN_LIQUIDACION`. El adaptador en memoria
reproduce la sección crítica sin `await`, pero la garantía real la da el motor;
`tests/integracion/tarifas-liquidaciones-pg.test.js` la ejercita.

### Decisión 20: pago simulado y guarda del reintegro

`liquidarLiquidacion` pasa la liquidación de `pendiente` a `liquidada` con
`referencia = 'sim-liq-<liquidacionId>'`, `liquidadaEn` y `liquidadaPor`. No hay pasarela,
transferencia ni cuenta bancaria: es el mismo criterio que la captura simulada. El `UPDATE` es
condicional (`WHERE estado = 'pendiente'`), así que repetir el pago devuelve la misma fila sin
pisar la referencia ni la fecha originales; dos pagos concurrentes terminan ambos con el mismo
asiento.

Una orden que pertenece a una liquidación ya no se reintegra: `reintegrarOrden` responde
`409 ORDEN_EN_LIQUIDACION` y **el adaptador de órdenes repite la comprobación dentro de su
transacción**, después del `SELECT ... FOR UPDATE`, leyendo `tarifas.liquidacion_ordenes`. Sin
esa segunda comprobación, un reintegro concurrente podría devolver dinero que ya se liquidó al
conductor.

### Consecuencias de la adenda

- RF-7.8 existe en dominio y persistencia; sus endpoints llegan en el corte 5b y se documentan
  en la adenda siguiente.
- El pago al conductor es **simulado**: no hay transferencia ni conciliación bancaria.
- Se agregan dos tablas y una migración (`022_tarifas_liquidaciones.sql`), más el adaptador
  PostgreSQL, el adaptador en memoria y una prueba de integración real.
- Las liquidaciones no reescriben órdenes: sólo leen su estado, su importe y el acumulado de
  reintegros bajo bloqueo.

## Adenda (corte 5b): endpoints de liquidaciones y cierre de RF-7.7

Esta adenda documenta el corte 5b. **RF-7.8 queda implementado por completo**: no agrega
entidades, tablas ni migraciones, sólo el contrato HTTP sobre el dominio y la persistencia del
corte 5a. Con eso **RF-7.7 también queda completo** en su alcance enumerado (órdenes,
autorizaciones, capturas, rechazos, cargos y reintegros); las liquidaciones no se mezclan con
`tarifas.operaciones` y se consultan en su propio historial.

### Decisión 21: contrato HTTP de las liquidaciones

| Operación | Ruta y roles | Regla |
|---|---|---|
| `listarLiquidacionesConductor` | `GET /tarifas/me/liquidaciones` — sólo `chofer` | Propias, orden `desde DESC, creadoEn DESC, id DESC`, cursor-desplazamiento y `total`. Lectura sin `Idempotency-Key`. |
| `obtenerLiquidacionConductor` | `GET /tarifas/liquidaciones/{liquidacionId}` — `chofer`, `operador`, `administrador` | Conductor dueño o personal; otro conductor `403 LIQUIDACION_AJENA`. Publica `{ liquidacion, ordenes }` con las líneas en `ordenes`. |
| `listarLiquidacionesAdministracionTarifas` | `GET /admin/tarifas/liquidaciones` — `operador`, `administrador` | Filtros `conductorUsuarioId`, `estado` (`pendiente`/`liquidada`), días `desde`/`hasta` inclusivos en UTC sobre `creadoEn`, `limite` y `cursor`. |
| `crearLiquidacionConductor` | `POST /admin/tarifas/liquidaciones` — `operador`, `administrador` | Cuerpo estricto `{ conductorUsuarioId, desde, hasta }`. `201` si `creada: true`; `200` si la clave de negocio ya existía (`creada: false`, sin recálculo). |
| `pagarLiquidacionConductor` | `POST /admin/tarifas/liquidaciones/{liquidacionId}/pago` — `operador`, `administrador` | Pago **simulado**: `sim-liq-<id>`, `liquidadaEn` y `liquidadaPor`. Pagar una ya liquidada devuelve la misma fila. |

Los dos `POST` usan `Idempotency-Key`:

- alta: alcance `tarifas.liquidacion:{actorId}`, para que dos operadores no colisionen;
- pago: alcance `tarifas.liquidacion-pago:{actorId}:{liquidacionId}`, porque el mismo actor puede
  pagar liquidaciones distintas.

Una clave repetida con el mismo cuerpo devuelve la respuesta guardada con
`idempotent-replayed: true`; un cuerpo distinto responde `409 CLAVE_IDEMPOTENCIA_REUTILIZADA` y
un error libera la clave para permitir el reintento. El alta es idempotente además por la clave
de negocio `(conductor, desde, hasta)`, que ya garantiza el adaptador del corte 5a.

Los errores se mapean desde el dominio sin cambios: `400 DATOS_INVALIDOS` / `PERIODO_INVALIDO`,
`403 ROL_INSUFICIENTE` / `LIQUIDACION_AJENA`, `404 LIQUIDACION_NO_ENCONTRADA`,
`409 PERIODO_SOLAPADO` / `SIN_ORDENES_LIQUIDABLES` / `MONEDA_INCONSISTENTE` /
`LIQUIDACION_DESACTUALIZADA` / `CLAVE_IDEMPOTENCIA_REUTILIZADA` / `OPERACION_EN_PROCESO` y
`503 TARIFA_NO_DISPONIBLE`. Ninguna respuesta publica tokens, PAN, CVV, `detalle`,
`reintegradoCentavos` ni `actorUsuarioId`; el pago no guarda cuenta bancaria ni datos de
transferencia.

### Consecuencias de la adenda

- **RF-7.8 queda implementado por completo** y RF-7.7 cierra su alcance enumerado; M7 no tiene
  requisitos pendientes.
- El pago al conductor sigue siendo **simulado**: no hay transferencia, conciliación bancaria ni
  pasarela; sólo un estado, una referencia y la auditoría del actor.
- No hay migraciones nuevas: el corte 5b es sólo HTTP, Zod, contrato y pruebas. `openapi.yaml`
  pasa a la versión 0.15.0.
- El conductor consulta sus liquidaciones sin poder enumerar las de otros: el dueño se toma del
  token y el detalle responde `403 LIQUIDACION_AJENA` para un conductor ajeno.

## Alternativas consideradas

- **Guardar importes como `numeric` y operar en SQL.** Es correcto, pero reparte la aritmética
  entre dominio y base y complica los adaptadores en memoria. Se prefiere centavos enteros y
  cálculo en el dominio.
- **Un mínimo separado de la base.** Se descarta en este corte por no existir en los requisitos
  ni en la configuración; se revisará si aparece una tarifa mínima distinta.
- **Versionar por fecha de vigencia sin cerrar la anterior.** Permitiría solapamientos y dos
  respuestas distintas para el mismo instante. Se descarta; la versión activa es única por
  índice.
- **Que M7 consulte el servicio de ubicación de M4.** Agrega el ciclo ya conocido y no aporta
  nada: sólo se necesita `estimarRuta`.
- **Cobrar dentro de M7 al finalizar el viaje.** Acopla el ciclo de vida a la pasarela y hace
  imposible reintentar un cobro sin volver a transicionar el viaje. Se separa en un corte de
  pagos con su propia idempotencia.

## Consecuencias

### Positivas

- Los precios son configurables, versionados y auditables; cambiar una tarifa no reescribe el
  pasado.
- M6 no cambia su contrato: el adaptador simulado se reemplaza por M7 sin tocar su dominio.
- El reparto compartido suma exactamente el total.
- Memoria y PostgreSQL comparten la misma semántica y la misma versión inicial.
- No se introduce una dependencia nueva entre módulos: M7 usa el puerto de mapas.
- M7 queda completo con los cortes 1a–5b: precios, medios simulados, cobros, cargos,
  reintegros, historial administrativo y liquidaciones con pago simulado, todo expuesto por
  HTTP.

### Negativas

- Una tabla y una migración nuevas, más un adaptador en memoria y otro PostgreSQL. El corte 5a
  suma dos tablas (`liquidaciones` y `liquidacion_ordenes`) y sus dos adaptadores.
- La cotización compartida puede diferir en un centavo de la tarifa final.
- El tipo de vehículo todavía no cambia el precio.
- El cobro, el reintegro y la **liquidación al conductor (RF-7.8)** son simulados: un importe
  con `origen: "tarifas"`, una captura, un reintegro o un pago de liquidación no mueven dinero
  real. El pago de una liquidación sólo deja un estado y una referencia `sim-liq-<id>`.
- Un período ya liquidado no incorpora órdenes que se capturen después: la operación debe
  esperar al siguiente período o corregirse con un reintegro antes de liquidar.

## Criterios de revisión

1. Si aparece una tarifa mínima distinta de la base, se agrega al modelo y a la migración con
   una nueva versión.
2. Si el tipo de vehículo debe cambiar la fórmula, se agregan parámetros por tipo y se decide
   cómo migrar las versiones existentes.
3. Si el reparto compartido debe recalcularse bajo la sección crítica de M6, se revisa el ADR 9,
   decisión 7.
4. Al implementar la pasarela, se agrega su ADR o se amplía este con el contrato del puerto, los
   reintentos y la idempotencia de negocio.
5. Al implementar M9, se decide si una cotización vencida se rechaza o se recalcula al activar
   la reserva.

## Trazabilidad

- **RF-7.1:** cotización con parámetros configurables, distancia, tiempo y versión;
  `crearServicioTarifas` y `tests/dominio/tarifas/cotizaciones.test.js`.
- **RF-7.2:** medios de pago simulados con token opaco y referencia persistida;
  `registrarMetodoPago` y `tests/dominio/tarifas/metodosPago.test.js`.
- **RF-7.3 / RF-7.6:** autorización, captura simulada e idempotencia de negocio;
  `registrarTarifaFinal`, `pagarOrden`, `tests/dominio/tarifas/ordenes.test.js` y
  `tests/integracion/tarifas-ordenes.test.js`.
- **RF-6.6 / RF-7.4:** M6 decide el cargo; M7 lo cotiza y lo registra como orden `cancelacion`
  sin conductor. `calcularCargoCancelacion`, `registrarCargoCancelacion`,
  `tests/dominio/tarifas/ordenes.test.js` e `tests/integracion/tarifas-reintegros-pg.test.js`.
- **RF-7.5:** reintegro total o parcial con saldo reintegrable bajo `SELECT ... FOR UPDATE`,
  estado `reintegrada_parcial`/`reintegrada_total`, operación `reintegro` con referencia
  `sim-ref-<uuid>` y endpoints administrativos. `reintegrarOrden`,
  `tests/dominio/tarifas/reintegros.test.js`, `tests/integracion/tarifas-reintegros.test.js`,
  `tests/seguridad/tarifas-reintegros.test.js` y
  `tests/integracion/tarifas-reintegros-pg.test.js`.
- **RF-7.7:** historial de órdenes y operaciones para pasajero y personal; incluye
  `GET /admin/tarifas/ordenes` y las operaciones `autorizacion`, `captura`, `rechazo` y
  `reintegro`, que cubren el alcance enumerado del requisito. Las liquidaciones al conductor
  (RF-7.8) se consultan por sus propios endpoints y no se mezclan con `tarifas.operaciones`.
- **VC-4 / ADR 9:** estimación por pasajero y reparto exacto en la tarifa final.
- **RNF-08:** una sola versión activa protegida por índice único; reparto sin pérdida de
  centavos.
- **RF-7.8:** liquidación al conductor con bruto, comisión y neto por orden, período inclusivo
  en UTC, clave `(conductor, desde, hasta)`, solapamiento rechazado, advisory lock por conductor
  y `SELECT ... FOR UPDATE` de órdenes en orden de `id`, pago simulado e idempotente y guarda
  `ORDEN_EN_LIQUIDACION` en el reintegro. `crearLiquidacion`, `obtenerLiquidacion`,
  `listarLiquidacionesDeConductor`, `listarLiquidacionesAdministracion` y
  `liquidarLiquidacion`; las rutas `listarLiquidacionesConductor`,
  `obtenerLiquidacionConductor`, `listarLiquidacionesAdministracionTarifas`,
  `crearLiquidacionConductor` (`201`/`200` según `creada`) y `pagarLiquidacionConductor`, con
  `Idempotency-Key` por actor y por actor+liquidación. Pruebas:
  `tests/integracion/tarifas-liquidaciones-pg.test.js`,
  `tests/integracion/tarifas-liquidaciones.test.js`,
  `tests/seguridad/tarifas-liquidaciones.test.js` y
  `tests/integracion/tarifas-liquidaciones-http-pg.test.js`.

## Referencias

- `docs/plan.md`, secciones 4.1 y 7 (fase 2).
- `docs/requisitos2.md`, M7 (RF-7.1 a RF-7.8).
- ADR 6: monolito modular, propiedad de datos y composición.
- ADR 8: ciclo de vida del viaje y política de cargo.
- ADR 9: viajes compartidos, capacidad y reparto.
- `src/dominio/tarifas/`, `src/infra/db/migraciones/018_tarifas_parametros_cotizaciones.sql`,
  `src/infra/db/migraciones/020_tarifas_ordenes_operaciones.sql`,
  `src/infra/db/migraciones/021_tarifas_cancelacion_reintegros.sql`,
  `src/infra/db/migraciones/022_tarifas_liquidaciones.sql`,
  `tests/dominio/tarifas/`, `tests/integracion/tarifas-pg.test.js`,
  `tests/integracion/tarifas-reintegros.test.js`,
  `tests/integracion/tarifas-liquidaciones-pg.test.js`,
  `tests/integracion/tarifas-liquidaciones.test.js`,
  `tests/seguridad/tarifas-liquidaciones.test.js`,
  `tests/integracion/tarifas-liquidaciones-http-pg.test.js`,
  `tests/integracion/tarifas-admin-ordenes.test.js`,
  `tests/integracion/m6-tarifas.test.js`, `openapi.yaml` y `docs/api.md`.
