# Informe de medición

## Hipótesis

Escrita antes de ejecutar cualquier corrida.

La tarea pesada es una ráfaga de 500 choferes reportando posición cada 2 segundos mientras 500
pasajeros piden viaje al mismo tiempo. Con la versión ingenua, cada reporte es una transacción
PostgreSQL propia: upsert de la posición vigente más inserción en el historial, con `COMMIT`
incluido. Con 500 choferes eso son unas 7.500 transacciones en una ventana de 30 segundos, que
compiten con el despacho por conexiones, CPU del proceso y event loop.

Hipótesis: agrupar los reportes en lotes acotados por tamaño y tiempo, con un único `COMMIT` por
lote, debe reducir al menos un 30% el p99 de `POST /despacho/solicitudes`, al menos un 30% el p99
del lag del event loop y al menos un 20% el uso de CPU del proceso, sin perder posiciones ni
cambiar el resultado funcional. El tiempo hasta la asignación y los pedidos por segundo pueden
mejorar menos porque están dominados por el vencimiento de ofertas y la disponibilidad de
choferes, no por la escritura de ubicaciones.

Configuración de la versión final: `UBICACION_LOTE_MAXIMO=200` y
`UBICACION_LOTE_ESPERA_MS=100`. La versión ingenua usa la misma API y la misma base; cambia sólo
el adaptador de persistencia elegido por `UBICACION_INGESTA`.

## Entorno

- Equipo: WSL2 sobre Windows, `Linux 6.18.58.1-microsoft-standard-WSL2 x86_64`, 12 procesadores
  lógicos visibles.
- Node.js `v22.23.5`.
- Docker `29.9.3`.
- PostgreSQL `17.11` (container `postgres:17-alpine`).
- Procesos concurrentes por repetición: 500 choferes y 500 pasajeros como actores HTTP, más el
  sondeo de `/health` del instrumento y los jobs de vencimiento de despacho y limpieza de
  ubicaciones del propio servidor.
- Servidor aparte, en contenedor, con `PERSISTENCIA=postgres`, `BCRYPT_COSTO=4`,
  `RATE_LIMIT_LOGIN_MAX=100000`, `DESPACHO_OFERTAS_SIMULTANEAS=3`,
  `DESPACHO_OFERTA_TTL_MS=30000` y `DESPACHO_VENCIMIENTOS_INTERVALO_MS=5000`.
- El instrumento aborta cada pedido que supera la ventana de 30 segundos. En el informe esos
  abortos se cuentan como `conexión fallida: 23` y no entran en los percentiles de latencia.
- `POST /metricas/reiniciar` corre automáticamente antes de cada repetición, de modo que el
  histograma de lag y el muestreo de CPU no arrastren la corrida anterior.

## Comando exacto

Baseline ingenua:

```bash
export UBICACION_INGESTA=ingenua
export RATE_LIMIT_LOGIN_MAX=100000
export BCRYPT_COSTO=4
docker compose up --build -d db api
node scripts/carga.mjs --url http://127.0.0.1:3000 \
  --choferes 500 --pasajeros 500 \
  --duracion-segundos 30 --repeticiones 3 \
  --salida docs/mediciones/datos/ingenua.json
```

Versión final:

```bash
export UBICACION_INGESTA=lotes
export UBICACION_LOTE_MAXIMO=200
export UBICACION_LOTE_ESPERA_MS=100
export RATE_LIMIT_LOGIN_MAX=100000
export BCRYPT_COSTO=4
docker compose up --build -d --force-recreate api
node scripts/carga.mjs --url http://127.0.0.1:3000 \
  --choferes 500 --pasajeros 500 \
  --duracion-segundos 30 --repeticiones 3 \
  --salida docs/mediciones/datos/lotes.json
```

Datos crudos: [`ingenua.json`](datos/ingenua.json) y [`lotes.json`](datos/lotes.json).

## Resultados

### Versión ingenua

| Métrica | Rep. 1 | Rep. 2 | Rep. 3 | Media |
|---|---:|---:|---:|---:|
| `POST /despacho/solicitudes` p50 (ms) | 30.047,9 | 30.048,6 | 30.036,1 | 30.044,2 |
| `POST /despacho/solicitudes` p95 (ms) | 30.097,4 | 30.063,7 | 30.048,3 | 30.069,8 |
| `POST /despacho/solicitudes` p99 (ms) | 30.099,1 | 30.064,7 | 30.049,6 | 30.071,1 |
| Pedidos por segundo | 16,6 | 16,6 | 16,6 | 16,6 |
| Solicitudes asignadas | 0 | 0 | 0 | 0 |
| Tiempo hasta asignación p50/p95/p99 | — | — | — | no medible |
| Lag event loop p99 (ms) | 17,2 | 15,0 | 15,9 | 16,0 |
| Lag event loop máximo (ms) | 63,8 | 23,7 | 45,6 | 44,4 |
| CPU del proceso (%) | 111,80 | 112,72 | 114,65 | 113,06 |
| CPU del proceso (ms) | 36.594 | 36.895 | 37.757 | 37.082 |
| Memoria RSS (MiB) | 711,45 | 981,12 | 1.329,58 | 1.007,4 |
| Heap usado (MiB) | 159,73 | 866,67 | 579,41 | 535,3 |
| Solicitudes rechazadas por timeout | 500 | 500 | 500 | 1.500 |

### Versión final con lotes

| Métrica | Rep. 1 | Rep. 2 | Rep. 3 | Media |
|---|---:|---:|---:|---:|
| `POST /despacho/solicitudes` p50 (ms) | 30.030,9 | 30.035,2 | 30.032,8 | 30.032,9 |
| `POST /despacho/solicitudes` p95 (ms) | 30.060,5 | 30.041,8 | 30.069,3 | 30.057,2 |
| `POST /despacho/solicitudes` p99 (ms) | 30.060,8 | 30.041,9 | 30.070,2 | 30.057,6 |
| Pedidos por segundo | 16,6 | 16,6 | 16,6 | 16,6 |
| Solicitudes asignadas | 0 | 0 | 0 | 0 |
| Tiempo hasta asignación p50/p95/p99 | — | — | — | no medible |
| Lag event loop p99 (ms) | 26,5 | 27,3 | 25,7 | 26,5 |
| Lag event loop máximo (ms) | 60,6 | 49,4 | 41,5 | 50,5 |
| CPU del proceso (%) | 112,73 | 113,62 | 112,00 | 112,78 |
| CPU del proceso (ms) | 36.769 | 37.101 | 36.633 | 36.834 |
| Memoria RSS (MiB) | 705,69 | 1.211,40 | 1.298,20 | 1.071,8 |
| Heap usado (MiB) | 232,78 | 1.098,76 | 807,74 | 713,1 |
| Solicitudes rechazadas por timeout | 500 | 500 | 500 | 1.500 |

### Comparación

| Métrica | Ingenua | Lotes | Delta |
|---|---:|---:|---:|
| Solicitudes p99 (ms) | 30.071,1 | 30.057,6 | -0,04% |
| Lag p99 (ms) | 16,0 | 26,5 | +65,6% |
| Lag máximo (ms) | 44,4 | 50,5 | +13,7% |
| CPU del proceso (%) | 113,06 | 112,78 | -0,25% |
| CPU del proceso (ms) | 37.082 | 36.834 | -0,67% |
| Memoria RSS (MiB) | 1.007,4 | 1.071,8 | +6,4% |
| Heap usado (MiB) | 535,3 | 713,1 | +33,2% |

## Conclusión

La hipótesis **no se cumplió**. El p99 de la solicitud prácticamente no cambió (-0,04%), el lag
p99 empeoró 65,6% y el CPU del proceso mejoró 0,25%, muy lejos del 30%/30%/20% propuesto.

La explicación observable es que este escenario no está dominado por el costo de persistir
ubicaciones: en las dos versiones las 500 solicitudes agotan la ventana de 30 segundos, ninguna
llega a asignarse y el instrumento aborta las 1.500 peticiones. El cuello está en el despacho y en
la saturación de conexiones, no en los `COMMIT` de M4. Además, el lote agrega hasta 100 ms de
espera antes de cada persistencia y mantiene colas y promesas pendientes, lo que explica el peor
lag p99 y el mayor heap.

Por lo tanto se conserva `UBICACION_INGESTA=ingenua` como valor por defecto. La implementación con
lotes queda disponible detrás de la bandera para repetir el experimento cuando el despacho tenga
más conexiones o un plazo mayor; no se la adopta como optimización con esta evidencia.
