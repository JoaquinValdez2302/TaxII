# ADR 11: Tarifas, cobros y liquidaciones

- **Estado:** Aceptado.
- **Fecha:** 21 de noviembre de 2026.
- **Módulos afectados:** M7 (tarifas), M6 (viajes), M4 (ubicación/mapas), M9 (reservas).
- **Requisitos:** RF-7.1 implementado en este corte; RF-7.2 a RF-7.8 pendientes.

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

### Negativas

- Una tabla y una migración nuevas, más un adaptador en memoria y otro PostgreSQL.
- La cotización compartida puede diferir en un centavo de la tarifa final.
- El tipo de vehículo todavía no cambia el precio.
- El cobro, el historial financiero y la liquidación siguen pendientes: un importe con
  `origen: "tarifas"` no es un pago.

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
- **RF-6.6 / RF-7.4 (sólo cálculo):** M6 decide el cargo y M7 lo cotiza;
  `calcularCargoCancelacion` y los tests de M6.
- **VC-4 / ADR 9:** estimación por pasajero y reparto exacto en la tarifa final.
- **RNF-08:** una sola versión activa protegida por índice único; reparto sin pérdida de
  centavos.
- **RF-7.2 a RF-7.8:** pendientes de los cortes de pagos, historial financiero y liquidaciones.

## Referencias

- `docs/plan.md`, secciones 4.1 y 7 (fase 2).
- `docs/requisitos2.md`, M7 (RF-7.1 a RF-7.8).
- ADR 6: monolito modular, propiedad de datos y composición.
- ADR 8: ciclo de vida del viaje y política de cargo.
- ADR 9: viajes compartidos, capacidad y reparto.
- `src/dominio/tarifas/`, `src/infra/db/migraciones/018_tarifas_parametros_cotizaciones.sql`,
  `tests/dominio/tarifas/`, `tests/integracion/tarifas-pg.test.js` y
  `tests/integracion/m6-tarifas.test.js`.
