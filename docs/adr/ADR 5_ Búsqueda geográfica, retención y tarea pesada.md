# ADR 5: Búsqueda geográfica, retención de ubicaciones y estrategia de la tarea pesada

- **Estado:** Aceptado
- **Fecha:** 5 de noviembre de 2026
- **Participantes:** Joaquín Rubén Valdez, Ian Gabriel Hakanson, Lucas Rabinovich

## Contexto

El módulo M4 recibe posiciones de conductores conectados (RF-4.1), debe buscar conductores
disponibles próximos a un origen (RF-4.2), excluir ubicaciones antiguas mediante un TTL configurable
(RF-4.3), obtener o estimar distancia y ETA (RF-4.6) y limitar la conservación y la exposición de
coordenadas (RF-4.7). El enunciado original agrega tres exigencias de profundidad: la tarea pesada de
500 conductores enviando ubicación cada 2 segundos con versión ingenua y versión final, la
justificación de la búsqueda geográfica comparando al menos dos opciones y su costo, y una política
de retención de ubicaciones documentada.

Restricciones vigentes: Node.js 22, Express, PostgreSQL con SQL puro (ADR 2), monolito modular con un
esquema por módulo (ADR 6) y Redis recién en TP2 (RNF-11). El M6 necesita el historial de posiciones
para el cierre del viaje y el M7 para la tarifa final.

## Opciones consideradas

### 1. Índice para la búsqueda de conductores cercanos

- **PostGIS con índice GiST.** Ofrece kNN espacial, polígonos y funciones maduras. Costo: agrega una
  extensión a operar, migraciones con tipos espaciales y una dependencia que contradice la
  simplicidad elegida en el ADR 2; para un radio de candidatos con filtro fino posterior es capacidad
  que no se usa.
- **Estructura en memoria en el proceso.** Rápida y sin I/O. Costo: pierde el dato al reiniciar, no
  funciona con varias instancias, duplica la fuente de verdad y obliga a repoblar desde PostgreSQL
  en cada arranque.
- **Geohash con índice btree y filtro fino Haversine.** Se calcula el geohash de cada posición y se
  consulta por prefijo sobre un índice btree común; los candidatos del vecindario se descartan con
  Haversine y el radio exacto. Costo: precisión acotada por celda, que se compensa con el filtro
  fino; no admite consultas poligonales arbitrarias.

### 2. Almacenamiento de la posición vigente

- **Insertar todo y agregar por conductor.** Simple de escribir, pero la lectura de la última
  posición se vuelve costosa y la tabla crece sin control.
- **Una fila por conductor con upsert last-write-wins.** Escritura O(1), lectura por clave primaria,
  búsqueda acotada y migración natural a Redis en TP2 (`SET clave valor EX ttl`). El upsert descarta
  posiciones fuera de orden para que un evento viejo no regrese la posición vigente.

### 3. Vencimiento y retención

- **TTL sólo en lectura.** Filtrar `recibida_en` contra el TTL evita conductores fantasma, pero deja
  filas muertas y degrada los índices.
- **TTL en lectura más purga periódica.** Se excluyen posiciones viejas en la consulta y un
  `setInterval` del proceso elimina las expiradas y poda el historial según la política de retención.
  Se adopta esta opción: el historial conserva el recorrido durante un período configurable
  (`UBICACION_RETENCION_DIAS`, 7 días por defecto) y se poda en el mismo ciclo, cumpliendo RF-4.7.

### 4. Tarea pesada: 500 conductores, una posición cada 2 segundos

- **Versión ingenua.** Un upsert y una inserción de historial por petición HTTP. Se implementa
  primero y se mide: es la línea de base que exige el enunciado.
- **Versión final.** Se decide después de medir la ingenua, entre escribir en lote (cola en memoria
  con flush por lotes dentro de transacciones acotadas) y mover la posición vigente a Redis con
  persistencia diferida en TP2. Se descarta optimizar antes de medir.

### 5. Mapas, ETA y geocodificación

- **Proveedor HTTP real en TP1.** Agrega red, timeouts y fallas desde el inicio, sin aportar reglas
  de negocio en esta fase.
- **Puerto `ServicioMapas` con adaptador local.** Haversine para distancia, velocidad media
  configurable para ETA y geocodificación simulada determinista. El proveedor real podrá reemplazar
  el adaptador detrás del mismo puerto en TP2 sin tocar el dominio.

## Decisión

1. **Búsqueda geográfica con geohash** (precisión configurable `GEOHASH_PRECISION`, 6 por defecto,
   celda de ~1,2 km), índice btree por prefijo y filtro fino Haversine con el radio pedido. No se
   adopta PostGIS ni una estructura en memoria.
2. **Una fila por conductor en `ubicacion.posiciones_vigentes`** con upsert last-write-wins que
   descarta timestamps fuera de orden, más `ubicacion.historial_posiciones` append-only para el
   recorrido.
3. **TTL `UBICACION_TTL_MS`** (30 segundos por defecto) aplicado en lectura y en una purga periódica
   del proceso; **retención del historial `UBICACION_RETENCION_DIAS`** (7 días por defecto) con poda
   en el mismo ciclo.
4. **Ingesta sin rate limit ni Idempotency-Key**: el upsert es idempotente por naturaleza y el
   endpoint es el más frecuente del sistema.
5. **Privacidad (RF-4.7):** la búsqueda de cercanos es una operación interna para M5 y no expone
   coordenadas; la posición exacta sólo se entrega al conductor propio, al operador/administrador y,
   cuando M6 lo habilite, a los participantes del viaje. Las coordenadas no se registran en logs.
6. **Tarea pesada:** se implementa la versión ingenua, se miden p50/p95/p99, tiempo de ingesta,
   pedidos por segundo, lag del event loop y memoria (`docs/mediciones.md`), y recién entonces se
   construye la versión final en TP2 con la hipótesis escrita antes de medir.

## Consecuencias

- **Gana el sistema:** cero extensiones de PostgreSQL, SQL puro consistente con el ADR 2, búsqueda
  acotada y reproducible, cumplimiento de RF-4.3 y RF-4.7, y un camino directo a Redis en TP2.
- **Pierde el sistema:** precisión acotada a la celda del geohash (compensada con Haversine), una
  tabla de historial que crece con la retención configurada y una purga dependiente del reloj del
  proceso.
- **Queda más difícil:** mantener sincronizados el TTL y la retención con los requisitos de M6/M7,
  decidir la versión final de la tarea pesada sólo con mediciones y sostener la disciplina de que la
  búsqueda de cercanos no filtre coordenadas.

## Qué nos haría cambiar de decisión

- Que las mediciones de la tarea pesada muestren que el upsert individual no cumple la meta de
  latencia o throughput, lo que activaría la versión final con lotes o Redis.
- Que aparezcan consultas espaciales complejas (áreas de servicio, polígonos, rutas) que justifiquen
  PostGIS.
- Que la retención del historial exceda lo que PostgreSQL puede podar sin bloquear escrituras.
- Que la privacidad exija una granularidad de acceso a coordenadas que el modelo actual no exprese.

## Trazabilidad

- **RF-4.1, RF-4.2, RF-4.3 y RF-4.7:** ingesta, búsqueda por geohash, TTL y privacidad (secciones
  1–5).
- **RF-4.5 y RF-4.6:** geocodificación y ETA detrás del puerto `ServicioMapas` (sección 5).
- **RNF-11:** camino de migración de la posición vigente a Redis con TTL (sección 2).
- **Tarea pesada del enunciado original (500 choferes, 2 s):** versión ingenua medida antes que la
  final (sección 4).

## Adenda: decisión final de la tarea pesada

La versión final se implementó como un decorador del puerto `RepositorioUbicaciones`, seleccionable
con `UBICACION_INGESTA=lotes`. Agrupa posiciones por conductor, persiste el lote en una sola
transacción con upsert multi-fila e historial, y hace flush antes de leer y al cerrar la
aplicación. La versión ingenua sigue siendo el valor por defecto.

La comparación se ejecutó con 500 choferes y 500 pasajeros, tres repeticiones de 30 segundos por
escenario, contra PostgreSQL 17 en Docker. Los datos están en `docs/mediciones.md`. La hipótesis
de reducir al menos 30% el p99 de solicitudes y el lag, y 20% el CPU, **no se cumplió**: el p99
cambió -0,04%, el lag p99 empeoró 65,6% y el CPU mejoró 0,25%. En los dos escenarios las 500
solicitudes agotaron la ventana sin asignarse, así que el cuello observado fue el despacho y la
saturación de conexiones, no los `COMMIT` de M4.

Se conserva la versión ingenua como configuración por defecto. El modo lotes queda como una
alternativa instrumentada para nuevas mediciones; no se adopta como optimización hasta que un
cambio en el despacho permita medir el efecto de la ingesta sin que la ráfaga entera expire.

## Actualización (Fase 2, ADR 12)

Con el ADR 12, la posición vigente y su TTL pasan a vivir en Redis
(`CACHE_ADAPTADOR=redis`): es la fuente de verdad de `ubicacion:vigente:{id}` (con `EXPIRE`
igual a `UBICACION_TTL_MS`) y de las celdas `ubicacion:celda:{geohash}`, con la misma semántica
last-write-wins que este ADR fijó para PostgreSQL. El historial y la retención
(`UBICACION_RETENCION_DIAS`) siguen en PostgreSQL. Las mediciones que siguen en
`docs/mediciones.md` comparan la variante Redis contra las dos variantes de este ADR; las
conclusiones de las secciones anteriores describen la variante PostgreSQL y deben leerse con
ese contexto.
