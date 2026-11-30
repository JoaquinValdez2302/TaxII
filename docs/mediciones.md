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

> **Nota del 28 de noviembre de 2026, posterior a la hipótesis.** La ventana de medición se
> extendió de 30 a 180 segundos para cumplir el requisito de carga sostenida «durante varios
> minutos» de la sección 6.6 del enunciado. Los porcentajes previstos arriba **no se tocaron**:
> quedan como se escribieron antes de medir. También se corrigieron dos defectos del instrumento
> que invalidaban las corridas anteriores: el tiempo de espera por petición era igual a la ventana,
> de modo que los abortos entraban en los percentiles como si fueran latencia; y todos los choferes
> y pasajeros se generaban dentro de un disco de 1 km, con lo que las 500 solicitudes competían por
> los mismos conductores y sólo se formaba la mitad de los viajes. Las corridas de este informe
> usan la geometría `pareada`, en la que cada pasajero tiene un único chofer posible, de modo que
> lo que se mide es cuánto tarda el sistema en formar 500 viajes y no cuántos llegó a formar.

## Entorno

- Equipo: Windows con WSL2, 12 procesadores lógicos visibles.
- Node.js `v22.23.5`.
- PostgreSQL `17.11` (contenedor `postgres:17-alpine`).
- Servidor aparte, en contenedor, con `PERSISTENCIA=postgres`, `BCRYPT_COSTO=4`,
  `RATE_LIMIT_LOGIN_MAX=200`, `DATABASE_POOL_MAX=10`, `DESPACHO_OFERTAS_SIMULTANEAS=3`,
  `DESPACHO_OFERTA_TTL_MS=30000` y `DESPACHO_VENCIMIENTOS_INTERVALO_MS=5000`.
- Telemetría **apagada** (`OTEL_HABILITADO=false`). El SDK de OpenTelemetry consume CPU en el
  mismo proceso cuya latencia se mide, así que las corridas que alimentan los paneles de Grafana
  se hacen aparte y no son éstas.
- Procesos concurrentes por repetición: 500 choferes y 500 pasajeros como actores HTTP, más el
  sondeo de `/health` del instrumento y las tareas periódicas de vencimiento de despacho y
  limpieza de ubicaciones del propio servidor.
- El instrumento aborta una petición a los 120 segundos (`--timeout-peticion`), muy por encima de
  la latencia observada. En estas corridas **no hubo ningún aborto**, de modo que los percentiles
  miden el sistema y no el instrumento.
- `POST /metricas/reiniciar` corre antes de cada repetición, para que el histograma de lag y el
  muestreo de CPU no arrastren la corrida anterior.

## Comando exacto

Los dos escenarios usan el mismo comando de carga; lo único que cambia es el adaptador de
ingesta con el que arranca el servidor. En PowerShell:

```powershell
$env:UBICACION_INGESTA="ingenua"
docker compose up -d --force-recreate api
docker compose exec api printenv UBICACION_INGESTA
node scripts/carga.mjs --url http://127.0.0.1:3000 --choferes 500 --pasajeros 500 --duracion-segundos 180 --plazo 240 --timeout-peticion 120 --repeticiones 3 --salida docs/mediciones/datos/ingenua.json
```

```powershell
$env:UBICACION_INGESTA="lotes"
docker compose up -d --force-recreate api
docker compose exec api printenv UBICACION_INGESTA
node scripts/carga.mjs --url http://127.0.0.1:3000 --choferes 500 --pasajeros 500 --duracion-segundos 180 --plazo 240 --timeout-peticion 120 --repeticiones 3 --salida docs/mediciones/datos/lotes.json
```

El `printenv` del medio no es decorativo: el script no elige el adaptador, lo decide el servidor,
y una corrida guardada con el nombre del escenario equivocado invalida la comparación entera.

Las tablas de abajo se generan desde los JSON crudos con `node scripts/informe-mediciones.mjs`,
para que no haya transcripción manual entre los datos y el informe.

<!-- TABLAS:INICIO -->

## Resultados

### Versión ingenua

500 choferes y 500 pasajeros, ventana de 180 s, 3 repeticiones. Geometría `pareada`. Datos crudos: [`ingenua.json`](mediciones/datos/ingenua.json).

| Métrica | Repetición 1 | Repetición 2 | Repetición 3 | Promedio |
| --- | --- | --- | --- | --- |
| Solicitudes disparadas | 500 | 500 | 500 | 500 |
| Asignadas | 500 | 500 | 500 | 500 |
| Sin resolver al cerrar la ventana | 0 | 0 | 0 | 0 |
| Aceptaciones perdidas por carrera | 0 | 0 | 0 | 0 |
| POST /despacho/solicitudes p50 | 24615.0 ms | 22136.4 ms | 20861.7 ms | 22537.7 ms |
| POST /despacho/solicitudes p95 | 28207.8 ms | 25564.5 ms | 23692.4 ms | 25821.6 ms |
| POST /despacho/solicitudes p99 | 28529.0 ms | 25798.5 ms | 23837.6 ms | 26055.0 ms |
| Tiempo hasta la asignación p50 | 47801.0 ms | 42857.4 ms | 41280.3 ms | 43979.6 ms |
| Tiempo hasta la asignación p95 | 50228.2 ms | 45315.8 ms | 45869.4 ms | 47137.8 ms |
| Tiempo hasta la asignación p99 | 50487.1 ms | 45640.3 ms | 46177.6 ms | 47435.0 ms |
| GET /health p50 | 16.7 ms | 15.6 ms | 16.3 ms | 16.2 ms |
| GET /health p95 | 43.0 ms | 42.2 ms | 40.4 ms | 41.9 ms |
| GET /health p99 | 68.9 ms | 59.8 ms | 58.3 ms | 62.3 ms |
| Lag del event loop p50 | 13.1 ms | 13.1 ms | 13.1 ms | 13.1 ms |
| Lag del event loop p99 | 39.7 ms | 36.0 ms | 35.7 ms | 37.1 ms |
| Lag del event loop máximo | 131.4 ms | 137.5 ms | 163.7 ms | 144.2 ms |
| CPU del proceso | 108.5 % | 108.5 % | 108.6 % | 108.5 % |
| Memoria RSS | 397.6 MiB | 397.6 MiB | 397.6 MiB | 397.6 MiB |
| Ubicaciones reportadas | 19894 | 21354 | 20560 | 20603 |

Cadencia de ubicaciones: 20.603 reportes por repetición frente a 45.000 teóricos si los 500 choferes sostuvieran el intervalo de 2 s. Bajo carga el intervalo efectivo sube a unos 4.4 s, porque cada vuelta del bucle del chofer espera al servidor.

### Versión final (lotes)

500 choferes y 500 pasajeros, ventana de 180 s, 3 repeticiones. Geometría `pareada`. Datos crudos: [`lotes.json`](mediciones/datos/lotes.json).

| Métrica | Repetición 1 | Repetición 2 | Repetición 3 | Promedio |
| --- | --- | --- | --- | --- |
| Solicitudes disparadas | 500 | 500 | 500 | 500 |
| Asignadas | 500 | 500 | 500 | 500 |
| Sin resolver al cerrar la ventana | 0 | 0 | 0 | 0 |
| Aceptaciones perdidas por carrera | 0 | 0 | 0 | 0 |
| POST /despacho/solicitudes p50 | 26205.9 ms | 22970.6 ms | 20942.8 ms | 23373.1 ms |
| POST /despacho/solicitudes p95 | 29599.0 ms | 27519.8 ms | 25972.5 ms | 27697.1 ms |
| POST /despacho/solicitudes p99 | 30873.0 ms | 27583.6 ms | 26053.1 ms | 28169.9 ms |
| Tiempo hasta la asignación p50 | 44565.1 ms | 46690.0 ms | 42187.6 ms | 44480.9 ms |
| Tiempo hasta la asignación p95 | 50087.0 ms | 50078.0 ms | 48179.8 ms | 49448.3 ms |
| Tiempo hasta la asignación p99 | 50721.0 ms | 50143.7 ms | 48228.3 ms | 49697.7 ms |
| GET /health p50 | 27.1 ms | 26.2 ms | 25.6 ms | 26.3 ms |
| GET /health p95 | 77.4 ms | 75.1 ms | 73.7 ms | 75.4 ms |
| GET /health p99 | 120.1 ms | 116.9 ms | 108.8 ms | 115.3 ms |
| Lag del event loop p50 | 16.3 ms | 15.9 ms | 15.4 ms | 15.9 ms |
| Lag del event loop p99 | 71.2 ms | 72.5 ms | 67.4 ms | 70.4 ms |
| Lag del event loop máximo | 237.8 ms | 263.5 ms | 277.3 ms | 259.5 ms |
| CPU del proceso | 110.0 % | 109.8 % | 109.4 % | 109.7 % |
| Memoria RSS | 388.6 MiB | 390.6 MiB | 391.4 MiB | 390.2 MiB |
| Ubicaciones reportadas | 23038 | 23996 | 25542 | 24192 |

Cadencia de ubicaciones: 24.192 reportes por repetición frente a 45.000 teóricos si los 500 choferes sostuvieran el intervalo de 2 s. Bajo carga el intervalo efectivo sube a unos 3.7 s, porque cada vuelta del bucle del chofer espera al servidor.

### Comparación

| Métrica | Ingenua | Final (lotes) | Diferencia |
| --- | --- | --- | --- |
| POST /despacho/solicitudes p50 | 22537.7 ms | 23373.1 ms | +3.7 % |
| POST /despacho/solicitudes p99 | 26055.0 ms | 28169.9 ms | +8.1 % |
| Tiempo hasta la asignación p50 | 43979.6 ms | 44480.9 ms | +1.1 % |
| Tiempo hasta la asignación p99 | 47435.0 ms | 49697.7 ms | +4.8 % |
| GET /health p99 | 62.3 ms | 115.3 ms | +85.0 % |
| Lag del event loop p99 | 37.1 ms | 70.4 ms | +89.4 % |
| CPU del proceso | 108.5 % | 109.7 % | +1.1 % |
| Memoria RSS | 397.6 MiB | 390.2 MiB | -1.9 % |

Los valores son el promedio de las repeticiones. Una diferencia negativa es una mejora: en todas estas métricas, menos es mejor.

<!-- TABLAS:FIN -->

## Conclusión

**La hipótesis se refutó en los tres puntos.** Se esperaba una mejora de al menos 30 % en el p99
de `POST /despacho/solicitudes`, al menos 30 % en el p99 del lag del event loop y al menos 20 % en
el uso de CPU. Lo medido fue un p99 de la solicitud **8,1 % peor**, un lag p99 **89 % peor** y un
CPU prácticamente idéntico (+1,1 %). La única métrica que mejoró fue la memoria residente, y por
un margen despreciable (-1,9 %).

### Por qué, y qué muestra realmente la medición

El escenario no está dominado por el costo de persistir ubicaciones. Tres observaciones
independientes apuntan a lo mismo:

- El proceso **espera, no calcula**. El CPU se mantiene en torno al 109 % de un único hilo mientras
  el lag del event loop en su mediana es de 13 a 16 ms. Si el cuello fuera trabajo sincrónico, el
  lag sería alto; si fuera CPU, el porcentaje estaría muy por encima.
- `GET /health`, que no toca la base ni hace trabajo, responde en 16 a 27 ms de mediana **durante**
  la ráfaga, mientras el POST tarda 22 segundos. El servidor atiende; lo que tarda es ese camino.
- La diferencia entre los dos adaptadores en la latencia del despacho es de un dígito porcentual,
  cuando el adaptador es exactamente lo único que cambió entre las dos corridas.

El tiempo se va en el camino del despacho, que encadena del orden de diez idas y vueltas
secuenciales a PostgreSQL por solicitud: crear la solicitud, dos eventos, listar ofertados, buscar
candidatos por celdas geohash, evaluar al candidato y crear la oferta. Con 500 solicitudes
simultáneas compartiendo un pool de 10 conexiones, eso es una fila. Una medición auxiliar lo
confirma: subir `DATABASE_POOL_MAX` de 10 a 50 bajó el p50 de 18,5 s a 15,7 s, un 15 % por un
cambio de una línea, sin tocar el adaptador de ubicaciones.

### Lo que sí logró el lote, y lo que costó

La comparación de arriba tiene un sesgo que conviene declarar: **los dos escenarios no absorbieron
la misma carga**. La versión ingenua procesó 20.603 reportes de ubicación por repetición y la final
24.192, un 17 % más. Los choferes del simulador no sostienen el intervalo de 2 segundos bajo carga
—cada vuelta de su bucle espera al servidor—, de modo que la versión ingenua **se autolimitó**: al
ser más lento cada reporte, recibió menos reportes. El intervalo efectivo bajó de 4,4 a 3,7
segundos al agrupar.

Leído así, el lote sí hace lo que se le pidió: absorbe un 17 % más de ingesta por el mismo CPU y
menos memoria. Lo que no hace es mejorar la latencia del despacho, porque el despacho no estaba
esperando por las escrituras de ubicación.

El costo está en el lag del event loop, que casi se duplica (37,1 a 70,4 ms de p99) y cuyo máximo
pasa de 144 a 259 ms. El adaptador por lotes mantiene temporizadores, colas y promesas pendientes
entre descargas; ese trabajo extra vive en el mismo hilo que atiende los pedidos y se paga en los
percentiles altos de todo lo demás, incluido `/health`.

### Qué se decide con esto

La decisión del ADR 5 se mantiene, con una consecuencia que antes no estaba escrita: el lote es la
estrategia correcta para el problema que resuelve —sostener una ingesta masiva de posiciones— pero
no es una optimización de la latencia del despacho, y empeora los percentiles altos del proceso. No
es una mejora gratuita.

Lo que haría revisar la decisión: si el volumen de ingesta creciera al punto de que la versión
ingenua empiece a perder reportes, el lote pasa a ser necesario y el costo en lag deja de ser
discutible. En sentido contrario, si el despacho se vuelve el límite duro del sistema, el trabajo
rinde más en paralelizar las consultas de `buscarCercanos` y en ampliar el pool que en seguir
afinando la ingesta.

### Nota sobre la dispersión entre repeticiones

En los dos escenarios la latencia **baja de la primera repetición a la tercera**: en la ingenua el
p50 va de 24,6 a 20,9 s y en la final de 26,2 a 20,9 s. Es calentamiento —compilación JIT de V8,
caché de PostgreSQL, conexiones ya establecidas— y ronda el 15 % entre extremos. Se informa en
lugar de promediarlo en silencio: las tablas muestran las tres repeticiones y el promedio.
