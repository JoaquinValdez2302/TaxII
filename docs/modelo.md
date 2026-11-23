# Modelo de dominio

Este documento describe las entidades e invariantes implementadas. Se amplía en cada incremento.
Estado actual: **M1 — Identidad y acceso**, **M2 — Clientes**, **M3 — Conductores y
vehículos**, **M4 — Ubicación**, **M5 — Solicitud y despacho**, **M6 — Viajes y ciclo de
vida**, incluida la **variante C de viajes compartidos** (ADR 9), **M7 — Tarifas**, en sus
cortes de parámetros, cotizaciones, medios de pago simulados, órdenes con
autorización/captura simuladas, cargos de cancelación, reintegros y liquidaciones al conductor
(ADR 11), y **M8 — Notificaciones, documentos y soporte**, como consumidor de eventos durables
con QR de verificación, comprobantes PDF, tickets y seguimiento de entregas (ADR 12 y ADR 13).
El historial financiero administrativo y el alta de reintegros se consultan por HTTP
(corte 4b), y las liquidaciones al conductor se crean, listan, detallan y pagan de forma
simulada (corte 5b).

## Principios

- El dominio no conoce Express, PostgreSQL ni librerías de infraestructura.
- Cada módulo es dueño de su esquema y no consulta tablas de otro módulo.
- Los casos de uso dependen de puertos; la composición elige adaptadores reales o en memoria.
- Las reglas se validan en el dominio aunque la capa HTTP también valide con Zod.

## Entidades de M1

### Usuario

| Campo | Tipo | Regla |
|---|---|---|
| `id` | UUID | Generado en el servidor |
| `email` | texto | Único, normalizado a minúsculas, máximo 254 caracteres |
| `nombre` | texto | Entre 2 y 100 caracteres |
| `rol` | enum | `pasajero`, `chofer`, `operador`, `administrador` |
| `hashContrasena` | texto | bcrypt con costo configurable (12 por defecto); nunca se expone |
| `estado` | enum | `activo`, `bloqueado` |
| `creadoEn` / `actualizadoEn` | timestamptz | Auditoría básica |

Invariantes:

- No puede existir más de un usuario con el mismo email normalizado.
- Sólo `pasajero` y `chofer` pueden autorregistrarse.
- Un usuario bloqueado no puede iniciar sesión, refrescar ni usar un token vigente.
- La contraseña cumple longitud 8–72 y contiene mayúscula, minúscula y número.

### Listado administrativo de cuentas

`GET /admin/usuarios` es una vista de lectura de `identidad.usuarios`, no una entidad nueva.
M1 aplica los filtros `rol`, `estado` y `buscar` (email o nombre, sin distinguir mayúsculas y
con `%`, `_` y `\` tratados como literales mediante `ILIKE ... ESCAPE '\'`) y ordena por
`creadoEn DESC` con `id DESC` como desempate estable. `total` cuenta todas las coincidencias,
no sólo la página, y el cursor es un desplazamiento en texto. La proyección de administración
incluye `actualizadoEn` y nunca `hashContrasena`, sesiones ni tokens. Los índices
`identidad_usuarios_cola_idx` e `identidad_usuarios_rol_estado_cola_idx` de la migración
`016_identidad_usuarios_cola_administracion.sql` cubren el orden y los filtros frecuentes; la
búsqueda con comodín inicial se acepta acotada al volumen actual.

### Sesión

Representa un refresh token emitido.

| Campo | Tipo | Regla |
|---|---|---|
| `id` | UUID | Identificador de sesión incluido en el JWT como `sid` |
| `usuarioId` | UUID | Referencia al usuario |
| `hashRefresco` | texto | SHA-256 del refresh opaco; único |
| `expiraEn` | timestamptz | 30 días por defecto |
| `creadaEn` | timestamptz | — |
| `revocadaEn` | timestamptz | `NULL` mientras está activa |

Invariantes:

- Un refresh sólo sirve una vez: al rotar se reemplaza el hash de forma atómica.
- Una sesión revocada o expirada invalida el token de acceso asociado.
- Logout, bloqueo de cuenta y recuperación de contraseña revocan las sesiones afectadas.

### Token de recuperación

| Campo | Tipo | Regla |
|---|---|---|
| `id` | UUID | — |
| `usuarioId` | UUID | Dueño del token |
| `hashToken` | texto | SHA-256 del token enviado; único |
| `expiraEn` | timestamptz | 30 minutos por defecto |
| `usadoEn` | timestamptz | `NULL` hasta su uso |

Invariantes:

- Es de un solo uso; el consumo es atómico.
- Al emitir uno nuevo se invalidan los pendientes del mismo usuario.
- Al confirmar se actualiza el hash de contraseña y se revocan todas las sesiones.

### Clave de idempotencia

| Campo | Tipo | Regla |
|---|---|---|
| `id` | UUID | — |
| `alcance` | texto | Ruta lógica de la operación |
| `clave` | texto | Valor de `Idempotency-Key` |
| `huella` | texto | SHA-256 del cuerpo de la petición |
| `estado` | enum | `en_proceso`, `completada` |
| `estadoHttp` / `respuesta` | entero / jsonb | Respuesta original cacheada |
| `expiraEn` | timestamptz | 24 horas por defecto |

Invariantes:

- `(alcance, clave)` es único.
- Misma clave y misma huella devuelve la respuesta original.
- Misma clave y huella distinta produce `409 CLAVE_IDEMPOTENCIA_REUTILIZADA`.
- Una operación fallida libera la reserva para permitir el reintento.

## Entidades de M2

Un cliente es un usuario con rol `pasajero`. M2 guarda sólo datos propios en el esquema
`clientes`; el email, nombre, rol y estado se proyectan desde identidad.

### Perfil de cliente

| Campo | Tipo | Regla |
|---|---|---|
| `id` | UUID | Generado en el servidor |
| `usuarioId` | UUID | Único; referencia lógica al usuario de identidad |
| `telefono` | texto | Opcional, 6–20 caracteres, al menos 6 dígitos |
| `fechaNacimiento` | date | Opcional, formato `YYYY-MM-DD`, no futura |
| `creadoEn` / `actualizadoEn` | timestamptz | Auditoría básica |

Invariantes:

- Sólo un pasajero puede crear o actualizar su perfil.
- `PUT /clientes/me` funciona como upsert y conserva `id` y `creadoEn`.
- El estado de bloqueo no se duplica: se consulta al puerto de identidad.

### Dirección frecuente

| Campo | Tipo | Regla |
|---|---|---|
| `id` | UUID | Generado en el servidor |
| `clienteId` | UUID | Dueño de la dirección |
| `etiqueta` | texto | 1–50 caracteres; única por cliente sin distinguir mayúsculas |
| `direccion` | texto | 1–200 caracteres |
| `tipo` | enum | `origen`, `destino`, `ambos` |
| `latitud` / `longitud` | número | Opcionales; se envían juntas; rangos válidos |
| `favorita` | booleano | Por defecto `false` |
| `ultimoUsoEn` | timestamptz | Reservado para integración con viajes |
| `creadoEn` / `actualizadoEn` | timestamptz | Auditoría básica |

Invariantes:

- Máximo 20 direcciones por cliente.
- No se puede operar una dirección de otro cliente; se responde `404`.
- Al eliminar el perfil, sus direcciones se eliminan en cascada.

### Preferencias del cliente

| Campo | Tipo | Regla |
|---|---|---|
| `clienteId` | UUID | Clave primaria; una fila por cliente |
| `tipoVehiculo` | enum | `auto`, `moto`, `cualquiera` |
| `canalComunicacion` | enum | `email`, `push`, `sms` |
| `requiereAccesibilidad` | booleano | Por defecto `false` |
| `detalleAccesibilidad` | texto | Opcional, máximo 200 caracteres; se limpia si no requiere accesibilidad |
| `actualizadoEn` | timestamptz | Auditoría |

Si no existe fila, la consulta devuelve los valores por defecto sin crearla.

### Calificación de conductor

| Campo | Tipo | Regla |
|---|---|---|
| `id` | UUID | Generado en el servidor |
| `clienteId` | UUID | Cliente que califica |
| `viajeId` | UUID | Viaje calificado; único junto con `clienteId` |
| `conductorId` | UUID | Derivado del viaje; nunca se acepta desde el cuerpo |
| `puntaje` | entero | 1–5 |
| `comentario` | texto | Opcional, máximo 500 caracteres |
| `creadoEn` | timestamptz | Auditoría |

Invariantes:

- Sólo se califican viajes finalizados y propios.
- Un cliente no puede calificar dos veces el mismo viaje.
- El historial y las calificaciones dependen del puerto `ServicioViajes`; hasta integrar M6, el
  adaptador real responde `503 DEPENDENCIA_NO_DISPONIBLE`.

## Entidades de M3

El módulo `conductores` es dueño de un esquema PostgreSQL separado, sin claves foráneas
ni consultas directas a las tablas de identidad o viajes. El rol y el bloqueo de usuario
se obtienen a través del puerto `ServicioIdentidad`.

### Perfil de conductor

- `id` UUID y `usuarioId` UUID lógico de M1; un solo perfil por usuario `chofer`.
- `telefono`, `biografia`, marcas de creación y actualización.
- `estadoHabilitacion`: `pendiente`, `observado`, `habilitado`, `suspendido` o `rechazado`.
- `estadoOperativo`: `desconectado`, `no_disponible`, `disponible`, `reservado` u `ocupado`.
- `vehiculoActivoId`: vehículo seleccionado al publicar disponibilidad.

El conductor jamás puede aprobarse a sí mismo. La habilitación exige licencia vigente;
un administrador registra cada decisión con motivo y actor en un historial inmutable
desde la API. Una suspensión impide nuevas reservas, pero no borra el registro de un
viaje ya reservado u ocupado; su cierre debe coordinarse con M5/M6.

### Vehículo

Cada vehículo pertenece a un conductor, con patente única, marca, modelo, año,
tipo `auto`/`moto`, accesibilidad y capacidad máxima de pasajeros.

- Moto: exactamente un pasajero y sin atributo de accesibilidad especial.
- Auto: entre uno y seis pasajeros (capacidad explícita, no calculada a partir de butacas).
- Al registrarse o editarse queda `pendiente`; sólo un administrador lo habilita.
- El vehículo necesita licencia vigente del conductor, seguro y cédula vigentes.
- Editar datos o documentación revoca una aprobación previa y retira la disponibilidad.

### Documento

Sólo se guardan metadatos (`tipo`, `referencia`, `venceEn`); no imágenes ni documentos
identificatorios. `licencia` pertenece al perfil; `seguro` y `cedula` a un vehículo.
La vigencia se verifica en cada alta de disponibilidad y reserva, no sólo cuando
el administrador aprobó el registro. El documento es válido durante todo su día de vencimiento (UTC).

### Revisión y calificación

- Cada decisión administrativa registra el estado anterior, el nuevo, el actor,
  el motivo y una marca temporal. No existen endpoints de edición ni eliminación.
- La calificación del cliente se asocia a `(conductorId, viajeId, clienteUsuarioId)`;
  un conductor puede valorar a cada pasajero de un viaje compartido una sola vez,
  sólo tras la finalización confirmada por M6.

### Cola de habilitación

El listado `GET /admin/conductores` es una vista de lectura, no una entidad nueva. M3
pagina y cuenta sus perfiles por `creadoEn ASC` (desempate por `id`) y calcula
`licenciaVigente`, `vehiculos` y `vehiculosPendientes` con sus propias tablas. La
identidad (`nombre`, `email`, `estadoUsuario`) se compone después, en el caso de uso,
mediante el puerto `ServicioIdentidad`; no se hace JOIN entre `identidad.usuarios` y
`conductores.*`. El cursor es un desplazamiento en texto y `total` cuenta todos los
perfiles que cumplen los filtros. No se exponen hashes, sesiones, tokens ni referencias
documentales.

`GET /admin/vehiculos` es la vista equivalente para la aprobación de vehículos. M3
pagina y cuenta sus propios vehículos por `creadoEn ASC` (desempate por `id`), filtra
por estado de habilitación y por usuario conductor dentro de su esquema, y calcula
`licenciaVigente`, `seguroVigente` y `cedulaVigente` con la misma regla de fecha que la
elegibilidad: `venceEn >= hoy` (UTC). `documentacionCompleta` es la conjunción de las
tres. El nombre del conductor se compone en el caso de uso con el puerto
`ServicioIdentidad`; no hay JOIN entre esquemas ni se devuelven referencias o archivos
documentales. El índice de orden y filtro vive en la migración
`012_conductores_vehiculos_cola_administracion.sql`.

### Contrato con M4/M5/M6

- M4 es dueño de las ubicaciones con TTL y de la proximidad; consulta la elegibilidad
  de M3 y no modifica directamente sus tablas.
- M5 llama `reservar` (actualización atómica `disponible → reservado`) y luego
  `ocupar` (`reservado → ocupado`) al consolidar la asignación.
- M6 llama `liberar` (`ocupado/reservado → no_disponible`) al terminar o cancelar.
- M5 debe implementar la asignación atómica de su solicitud junto con una estrategia
  de compensación/reconciliación de la reserva de M3; la reserva de M3 por sí sola no
  hace transaccionales dos módulos diferentes.
- Para viajes compartidos, M6 es dueño de la ocupación de plazas y de sus carreras
  de último asiento. M3 sólo publica la capacidad del vehículo.

### Historial de viajes del conductor

`GET /conductores/me/viajes` es una vista de lectura de M3, no una entidad nueva. M3 no
consulta `viajes.*`: pide la página y el total al puerto `ServicioViajes` de M6 y arma el
cursor-desplazamiento con las reglas comunes de `src/dominio/paginacion.js`. El repositorio
de M6 filtra por `conductorUsuarioId` —el usuario del actor autenticado, nunca un
identificador de la URL—, ordena por `creadoEn DESC` con `id DESC` como desempate estable y
sólo lee el esquema `viajes`. La proyección es la misma del historial del pasajero
(`aVistaDeViaje`), sin datos personales del pasajero ni hashes o códigos del viaje. La
respuesta no incluye `total`: sólo `viajes` y `siguienteCursor`.

## Entidades de M4

El módulo `ubicacion` es dueño del esquema `ubicacion`. No consulta tablas de otros módulos:
el estado de conexión y la elegibilidad de un conductor se obtienen por los puertos de M3
(`consultarEstadoOperativo`, `evaluarCandidato`). La decisión de búsqueda geográfica, TTL y
retención está documentada en el ADR 5.

### Posición vigente

| Campo | Tipo | Regla |
|---|---|---|
| `conductorUsuarioId` | UUID | Clave primaria; una fila por conductor |
| `latitud` / `longitud` | número | Rangos válidos (-90/90, -180/180) |
| `exactitudM` | número | Opcional, no negativo |
| `rumbo` | número | Opcional, 0 ≤ rumbo < 360 |
| `geohash` | texto | Derivado de las coordenadas; interno, nunca se expone |
| `registradaEn` | timestamptz | Marca del dispositivo |
| `recibidaEn` | timestamptz | Marca del servidor |

Invariantes:

- Sólo un conductor conectado (según M3) puede reportar posición.
- El upsert es last-write-wins: una posición con `registradaEn` anterior a la vigente se rechaza
  (`POSICION_ANTIGUA`), también bajo ingesta concurrente.
- Una marca temporal futura más allá de 60 segundos se rechaza (`MARCA_TEMPORAL_INVALIDA`).
- La posición se considera vigente sólo mientras `recibidaEn` esté dentro del TTL
  (`UBICACION_TTL_MS`); la limpieza periódica elimina las expiradas.

### Historial de posiciones

Tabla append-only con una fila por posición aceptada. Retención configurable
(`UBICACION_RETENCION_DIAS`, 7 días por defecto) con poda periódica, cumpliendo RF-4.7.
M6 lo usará para el recorrido y el cierre del viaje, y M7 para la tarifa final.

### Conductor cercano

Proyección calculada, sin persistencia. Expone `conductorUsuarioId`, `vehiculoId`, `tipo`,
`plazas`, `accesible`, `distanciaMetros` y `etaSegundos`, y **nunca** coordenadas: la búsqueda
es una operación interna de M5 y el pasajero sólo verá la posición del conductor de su viaje
cuando M6 habilite la vista de participante.

Invariantes de la búsqueda:

- Candidatos por celda geohash (índice btree) + filtro fino Haversine con el radio pedido.
- Sólo se consideran posiciones frescas (TTL) de conductores elegibles según M3
  (habilitación, disponibilidad, tipo de vehículo, plazas y accesibilidad).
- El orden de resultados es por distancia ascendente.

## Solicitud de despacho (M5)

Esquema `despacho`, tabla `solicitudes`.

| Campo | Tipo | Notas |
|---|---|---|
| `id` | UUID | Identidad de la solicitud |
| `clienteUsuarioId` | UUID | Pasajero que solicita; único entre las solicitudes activas |
| `reservaId` | UUID | Nulo en una solicitud inmediata; único, para la activación idempotente de M9 |
| `origen` / `destino` | punto | Latitud, longitud y dirección opcional |
| `tipoVehiculo` | enum \| nulo | `auto` o `moto`; nulo significa cualquiera habilitado |
| `plazas` | entero | 1 a 6; una moto admite una sola |
| `estado` | enum | `buscando`, `asignada`, `cancelada`, `sin_conductores`, `completada` |
| `conductorUsuarioId` / `vehiculoId` | UUID | Obligatorios con estado `asignada`; se conservan como historial al cerrar |
| `buscaHasta` | timestamptz | Fin de la ventana de búsqueda |

Invariantes, sostenidos también por índices únicos parciales:

- Un cliente no tiene dos solicitudes activas, ni con dos peticiones simultáneas.
- Un conductor no figura asignado a dos solicitudes a la vez.
- Una solicitud tiene a lo sumo una oferta `aceptada`.
- La asignación es única ante respuestas concurrentes (ADR 4).
- Una solicitud `asignada` termina como `completada` al finalizar el viaje o como `cancelada`
  al cancelarlo. M6 fija el cierre a través del puerto de M5, nunca con SQL sobre este esquema.

`completada` y `cancelada` son terminales y quedan fuera de los índices únicos parciales
(`despacho_solicitud_activa_idx` y `despacho_conductor_asignado_idx`), de modo que el cliente y
el conductor pueden volver a operar de inmediato. La cancelación del conductor antes de que el
viaje comience es la excepción: la solicitud vuelve a `buscando` mediante `reabrirSolicitud`.

Las ofertas (`despacho.ofertas`) tienen vigencia propia y vencen por una tarea periódica, con
independencia de que el conductor tenga la aplicación abierta. La bitácora
(`despacho.eventos`) registra búsqueda, oferta, rechazo, vencimiento, aceptación, cancelación,
agotamiento, reapertura y cierre por finalización (`solicitud_completada`).

La cola de operación de solicitudes (`GET /operador/solicitudes`) es un modelo de lectura de
M5: pagina, cuenta y ordena dentro de `despacho.*`, con índices propios, y no consulta
`conductores` ni `viajes` ni ningún otro esquema. Ordena por `creadoEn ASC` con `id` como
desempate estable, para atender primero las búsquedas más antiguas. Los conteos
`ofertasEmitidas` y `ofertasVigentes` se calculan sobre `despacho.ofertas`; el segundo exige
`estado = 'ofrecida'` y `venceEn` posterior al instante de la consulta, de modo que no depende
de que la tarea de vencimientos ya haya marcado las ofertas expiradas.

## Viaje (M6)

Esquema `viajes`, tabla `viajes`.

| Campo | Tipo | Notas |
|---|---|---|
| `id` | UUID | Identidad del viaje |
| `solicitudId` | UUID | Solicitud de M5 de la que nace; **único**, de ahí la idempotencia |
| `clienteUsuarioId` / `conductorUsuarioId` | UUID | Partes del viaje; únicos entre los viajes activos |
| `vehiculoId` | UUID | Vehículo con el que se presta el servicio |
| `estado` | enum | `asignado`, `arribado`, `en_curso`, `finalizado`, `cancelado` |
| `capacidadPasajeros` | entero | Congelada desde M3 al abrir; incluye al pasajero principal |
| `estimacion` | distancia y duración | Copiada de la solicitud al abrir el viaje |
| `recorrido` | distancia, duración, observaciones | Sólo con estado `finalizado` |
| `codigoHash` | texto | SHA-256 del código de inicio; **nunca el código en claro** |
| `codigoEmitido` | booleano | Si el pasajero ya emitió un código vigente |
| `intentosCodigo` / `inicioBloqueado` | entero, booleano | Límite de fuerza bruta sobre el código |
| `canceladoPor` | enum \| nulo | `cliente`, `conductor` u `operador` |
| `cargoCancelacion` | jsonb | Decisión de M6 e importe del puerto de tarifas |

Invariantes:

- Un viaje nace únicamente de una solicitud `asignada`, y una solicitud produce un solo viaje.
- Ni el cliente ni el conductor tienen dos viajes activos a la vez.
- Un viaje `finalizado` tiene fecha de finalización y distancia recorrida; uno `cancelado`
  tiene fecha, actor y motivo. Ambas condiciones están declaradas como `CHECK`.
- El código de inicio es de un solo uso: al acertar se consume. Cada emisión invalida la
  anterior y reinicia el contador de intentos.
- Las transiciones se autorizan contra la tabla `TRANSICIONES` del dominio, y el `UPDATE` es
  condicional, de modo que dos peticiones simultáneas no pueden ambas avanzar el viaje.
- Los acompañantes activos no pueden superar `capacidadPasajeros`, y al cerrar el viaje pasan a
  `finalizado` o `cancelado` según corresponda.

### Pasajero de viaje compartido (variante C)

Esquema `viajes`, tabla `pasajeros`; el pasajero principal sigue siendo
`viajes.viajes.cliente_usuario_id`.

| Campo | Tipo | Notas |
|---|---|---|
| `id` | UUID | Identidad de la incorporación |
| `viajeId` / `clienteUsuarioId` | UUID | Viaje compartido y acompañante; único por viaje |
| `origen` / `destino` | coordenadas y dirección | Puntos declarados por el acompañante |
| `estado` | enum | `activo`, `finalizado`, `cancelado` |
| `desvioMetros` / `demoraSegundos` | número | Diferencia contra la ruta principal al incorporarse |
| `precio` | jsonb | Importe, moneda, origen y regla de reparto |
| `incorporadoEn` | timestamptz | Instante de la incorporación |

Invariantes:

- Un cliente no participa en dos viajes activos, ni como principal ni como acompañante. La regla
  se verifica en dominio, pero los índices únicos de principal y acompañante no cruzan ambas
  tablas; el riesgo residual se documenta en el ADR 9, decisión 7.
- Sólo se incorpora con el viaje en `asignado` o `arribado` y si la ruta es compatible.
- La incorporación se serializa con la fila del viaje en PostgreSQL; el índice único parcial
  sobre acompañantes `activo` es la última defensa de Q-4.
- La capacidad se cuenta y se inserta en la misma sección crítica, pero el precio se calcula
  antes: dos incorporaciones simultáneas pueden conservar el reparto cotizado aunque el conteo
  final cambie (ADR 9, decisión 7).
- Al finalizar o cancelar el viaje, sus acompañantes dejan de estar activos y quedan libres
  para otro viaje.

El historial (`viajes.transiciones`) es de sólo inserción: nunca se actualiza ni se borra.
Cada fila lleva una `secuencia` monótona por viaje, que además es el identificador de los
eventos SSE y lo que permite recuperar por `Last-Event-ID`.

### Token QR de inicio (RF-8.3)

Esquema `viajes`, tabla `qr_tokens`. El QR envuelve un token opaco emitido por M6, no el
código de seis dígitos (ADR 13, decisión 2).

| Campo | Tipo | Notas |
|---|---|---|
| `id` | UUID | Identidad del token emitido |
| `viajeId` | UUID | Viaje al que habilita el inicio; borrado en cascada |
| `tokenHash` | texto | SHA-256 del token; **nunca el token en claro** |
| `emitidoEn` | timestamptz | Instante de emisión |
| `expiraEn` | timestamptz | Vencimiento (`VIAJES_QR_TTL_MS`, 5 minutos por omisión) |
| `consumidoEn` | timestamptz \| nulo | Nulo mientras está vigente; el instante del consumo (o de la invalidación por una emisión nueva) después |
| `creadoPor` | UUID | Usuario pasajero que lo emitió, sin FK a `identidad` (sin FK entre esquemas) |

Invariantes:

- El token en claro se entrega una única vez, al pasajero que lo emite; después sólo existe
  su hash.
- Un solo token vigente por viaje: la emisión nueva invalida la anterior y el índice único
  parcial `qr_tokens_activo_por_viaje` (sobre `viaje_id` con `consumido_en IS NULL`) es la
  última defensa ante dos emisiones simultáneas.
- El consumo es de un solo uso y atómico: sólo si el hash coincide, `consumido_en` es nulo y
  `expiraEn > ahora`. Un token vencido, usado o inexistente responde `QR_NO_VALIDO` al
  intentar iniciar.
- Emitir un QR no es una transición del viaje: no registra historial ni toca el código, sus
  intentos ni su bloqueo.

El panel de operación (`GET /operador/viajes`) es un modelo de lectura de M6: pagina, cuenta y
ordena dentro de su propio esquema (`viajes.viajes` y sus acompañantes en `viajes.pasajeros`),
con índices propios, y no consulta `despacho` ni ningún otro esquema. Ordena por
`creadoEn DESC` con `id` como desempate estable; el filtro por cliente incluye al pasajero
principal y a los acompañantes, y el estado por omisión agrupa los tres estados activos.

## Tarifas (M7)

Esquema `tarifas`. Los cortes 1a, 1b, 2, 3a, 3b, 4a, 4b, 5a y 5b implementan **parámetros
versionados, cotizaciones, medios de pago simulados, órdenes de cobro con autorización/captura
simuladas, el cargo de cancelación como orden, los reintegros totales o parciales, el historial
financiero administrativo y las liquidaciones al conductor** (RF-7.1 a RF-7.8). No hay
pasarela real ni llamada de red; el pago de una liquidación también es simulado.

Expuestos por HTTP (cortes 1b, 2, 3b, 4b y 5b): `POST /tarifas/cotizaciones` (sólo `pasajero`,
acepta `Idempotency-Key` con alcance por dueño) y `GET /tarifas/cotizaciones/{cotizacionId}`
(sólo el dueño, agrega `expirada`); `GET`/`POST /tarifas/me/metodos-pago` y
`PATCH`/`DELETE /tarifas/me/metodos-pago/{metodoId}` (sólo `pasajero` y sólo el dueño; el
`POST` acepta `Idempotency-Key` por pasajero); `GET /tarifas/viajes/{viajeId}` y
`GET /tarifas/ordenes/{ordenId}` (pagador, conductor del viaje y personal de operación, con
autorización por recurso en el dominio); `GET /tarifas/me/pagos` (historial del pasajero, con
cursor-desplazamiento); `POST /tarifas/me/ordenes/{ordenId}/pago` (sólo el pagador, acepta
`Idempotency-Key` con alcance por pasajero y orden); `GET`/`PUT /admin/tarifas/parametros`
(sólo `administrador`, el `PUT` acepta `Idempotency-Key` con alcance por administrador);
`GET /admin/tarifas/ordenes` (operadores y administradores, filtros por estado, tipo, pagador,
viaje y días, con cursor-desplazamiento) y
`POST /admin/tarifas/ordenes/{ordenId}/reintegros` (operadores y administradores, acepta
`Idempotency-Key` con alcance por actor y orden). El corte 3b no agrega entidades ni tablas:
expone por HTTP las órdenes y operaciones ya persistidas en el 3a.

El **corte 5b** expone las liquidaciones al conductor: `GET /tarifas/me/liquidaciones` (sólo
rol `chofer`, siempre las propias), `GET /tarifas/liquidaciones/{liquidacionId}` (conductor
dueño y personal de operación), `GET`/`POST /admin/tarifas/liquidaciones` (operadores y
administradores; el alta responde `201` si crea y `200` si la clave de negocio ya existía y
acepta `Idempotency-Key` por actor) y
`POST /admin/tarifas/liquidaciones/{liquidacionId}/pago` (pago simulado e idempotente por
estado y por `Idempotency-Key`). No agrega entidades, tablas ni migraciones: sólo HTTP.

El **corte 4a** agrega el registro del cargo de cancelación como orden `cancelacion` y el
reintegro total o parcial en dominio y persistencia. El **corte 4b** expone el alta del
reintegro y el historial administrativo de órdenes. M6 registra el cargo al cancelar
(`POST /viajes/{id}/cancelacion-*`) y publica `ordenId` y `estado` dentro de `cargoCancelacion`.
Ningún endpoint publica tokens, PAN, CVV, `detalle` ni `actorUsuarioId`.

### Parámetros tarifarios

Tabla `tarifas.parametros`. Los importes viven en **centavos enteros**; la vista pública los
convierte a números con dos decimales (ADR 11).

| Campo | Tipo | Regla |
|---|---|---|
| `id` | UUID | Identidad de la versión |
| `version` | entero | Único y creciente; la versión activa es la de mayor número |
| `vigenteDesde` / `vigenteHasta` | timestamptz | `vigenteHasta` nulo sólo en la versión activa |
| `moneda` | char(3) | Código ISO en mayúsculas, por omisión `ARS` |
| `cargoCancelacion.base` | centavos | Base del cargo de cancelación |
| `cargoCancelacion.porKm` | centavos | Costo por kilómetro estimado |
| `cargoCancelacion.maximo` | centavos | Tope del cargo |
| `viaje.base` | centavos | Base del viaje y, en este corte, **mínimo** |
| `viaje.porKm` | centavos | Costo por kilómetro recorrido o estimado |
| `viaje.porMinuto` | centavos | Costo por minuto |
| `comisionPct` | numeric(5,2) | Comisión de la plataforma, entre 0 y 100; se usa al liquidar |
| `creadoEn` / `creadoPor` | timestamptz / UUID | Auditoría de la versión |

Invariantes:

- Existe **como máximo una versión activa**, garantizado por un índice único parcial sobre
  `vigente_hasta IS NULL`. Un índice común no alcanza porque PostgreSQL considera distintos los
  `NULL`.
- Una versión no se edita: reemplazarla cierra la vigente y crea la siguiente con
  `version + 1`, en una transacción con `SELECT ... FOR UPDATE`.
- Sólo un administrador puede reemplazar parámetros; la regla vive en el caso de uso y no sólo
  en la futura ruta HTTP.
- Los importes nunca son negativos y la comisión está entre 0 y 100, ambos declarados como
  `CHECK`.
- En PostgreSQL la base es la fuente de verdad. Las variables `TARIFAS_*` son el valor por
  omisión del adaptador en memoria y de la documentación.

### Cotización

Tabla `tarifas.cotizaciones`. Es una estimación persistida con vencimiento, no una reserva ni
un cobro.

| Campo | Tipo | Regla |
|---|---|---|
| `id` | UUID | Identidad de la cotización |
| `usuarioId` | UUID | Dueño; sólo él puede leerla |
| `origen` / `destino` | coordenadas y dirección | Puntos validados; no se comparten con terceros |
| `tipoVehiculo` | enum \| nulo | `auto` o `moto`; hoy no cambia la fórmula |
| `plazas` | entero | 1 a 6; una moto admite una sola |
| `accesible` | booleano | Preferencia declarada |
| `distanciaMetros` / `duracionSegundos` | número | Resultado de `ServicioMapas.estimarRuta` |
| `totalCentavos` | centavos | Total calculado con la versión vigente |
| `moneda` | char(3) | Moneda de la versión |
| `desglose` | jsonb | Base, tarifas unitarias, distancia, tiempo, subtotal, mínimo y total, en centavos |
| `reglaReparto` | texto | Hoy sólo `partes_iguales` |
| `parametrosId` / `versionParametros` | UUID / entero | Versión que produjo el precio |
| `expiraEn` | timestamptz | `creadoEn + TARIFAS_COTIZACION_TTL_MS` (600 000 ms por omisión) |
| `creadoEn` | timestamptz | — |

Fórmula y reparto:

```text
totalCentavos = max(viaje.base, viaje.base
                    + round(viaje.porKm * km)
                    + round(viaje.porMinuto * min))

reparto(n): floor(total / n) para cada pasajero y el residuo al último
```

Invariantes:

- La cotización exige parámetros vigentes y `ServicioMapas`; si falta cualquiera de los dos,
  responde `503 TARIFA_NO_DISPONIBLE`.
- Una cotización vencida no se borra: se marca `expirada` al leerla. No promete el precio de un
  viaje futuro.
- `calcularTarifaFinal` usa el recorrido real (`viaje.recorrido`), reparte en centavos y no
  persiste un cobro. `estimarViajeCompartido` devuelve una estimación por pasajero redondeada al
  centavo; la tarifa final es la que garantiza que la suma sea exactamente el total.
- M6 decide si corresponde un cargo de cancelación (ADR 8) y M7 sólo calcula el importe con la
  versión vigente y el tope. El campo `origen` vale `tarifas` en los importes de M7; no implica
  que se haya cobrado.
- M7 usa el puerto `ServicioMapas` directamente y no el servicio de ubicación de M4, para no
  agregar el ciclo M3 → M6 → M7 → M4 → M3 (ADR 11, decisión 6).

### Métodos de pago

Tabla `tarifas.metodos_pago`. Son medios de pago **simulados**: no hay pasarela real, cobro ni
orden asociada en este corte. El token que envía el pasajero es opaco y lo canjea un
tokenizador local por una referencia no sensible; el token original no se persiste.

| Campo | Tipo | Regla |
|---|---|---|
| `id` | UUID | Identidad estable para futuras órdenes |
| `usuarioId` | UUID | Dueño; la pertenencia se valida en el dominio |
| `tipo` | texto | Sólo `tarjeta_simulada` |
| `marca` | texto | Derivada del token (`visa`, `mastercard`, `simulada`) |
| `ultimos4` | char(4) | Sólo dígitos; única parte del número que se conserva |
| `token` | texto | **Referencia tokenizada** (`sim-visa-4242`); nunca el token original |
| `alias` | texto \| nulo | Nombre visible, 1 a 50 caracteres; opcional en el alta |
| `predeterminado` | booleano | Como máximo uno activo por usuario |
| `estado` | texto | `activo` o `eliminado`; el borrado es lógico |
| `creadoEn` / `actualizadoEn` | timestamptz | Auditoría básica |

Invariantes:

- **Un solo predeterminado activo por usuario**, garantizado por un índice único parcial
  `(usuario_id) WHERE predeterminado AND estado = 'activo'`.
- El **primer método activo** es predeterminado automáticamente. Marcar otro desmarca el
  anterior en una transacción con `SELECT ... FOR UPDATE` sobre los métodos activos del
  usuario. Desmarcar el actual es válido y deja al usuario sin predeterminado.
- Hay un tope de **10 métodos activos** por pasajero. El alta toma un advisory lock por
  usuario para que dos altas concurrentes no superen el tope ni creen dos predeterminados.
- El borrado es **lógico**: `estado = 'eliminado'` y `predeterminado = false`. La fila se
  conserva para que una orden futura mantenga la referencia por identificador.
- El token original, el PAN y el CVV no se guardan, no se devuelven por HTTP ni se registran
  en logs. `aPublico()` publica únicamente `id`, `tipo`, `marca`, `ultimos4`, `alias`,
  `predeterminado`, `estado` y las marcas de tiempo.

### Órdenes de cobro

Tabla `tarifas.ordenes`. Una orden representa la deuda de **un pagador** por un viaje (o por
una reserva, en M9). Se emiten al finalizar un viaje (`viaje`) y al cobrar una cancelación
fuera de la ventana de gracia (`cancelacion`); el importe vive en centavos y la vista pública
lo expone con dos decimales.

| Campo | Tipo | Regla |
|---|---|---|
| `id` | UUID | Identidad de la orden |
| `usuarioId` | UUID | Pagador; sólo él puede pagar la orden |
| `conductorUsuarioId` | UUID \| nulo | Conductor del viaje, para que pueda leerla; **nulo** en una orden `cancelacion`, que no genera liquidación |
| `viajeId` / `reservaId` | UUID \| nulo | Origen de la deuda; al menos uno no nulo |
| `cotizacionId` | UUID \| nulo | Cotización que originó el viaje, si existe |
| `tipo` | texto | `viaje` (tarifa final) o `cancelacion` (cargo de RF-7.4); `reserva` queda para M9 |
| `estado` | texto | `pendiente`, `autorizada`, `capturada`, `reintegrada_parcial`, `reintegrada_total` o `cancelada` |
| `importeCentavos` | entero | Parte del pagador; la suma de las órdenes es el total del viaje |
| `moneda` | char(3) | Moneda de la versión de parámetros |
| `comisionCentavos` / `netoCentavos` | entero \| nulo | Se completan en la captura y suman exactamente el importe |
| `reintegradoCentavos` | entero | Acumulado de reintegros (RF-7.5); `0 <= reintegradoCentavos <= importeCentavos` |
| `metodoPagoId` | UUID \| nulo | Método usado o último intentado; no expone el token |
| `reglaReparto` | texto | Hoy sólo `partes_iguales` |
| `detalle` | jsonb | Auditoría interna: versión de parámetros, desglose, cantidad de pagadores o base y tope del cargo de cancelación |
| `motivoEstado` | texto \| nulo | `SIN_METODO_PAGO`, `PAGO_RECHAZADO` o `CAPTURA_NO_DISPONIBLE` |
| `creadoEn` / `actualizadoEn` / `capturadoEn` | timestamptz | Auditoría de la orden |

Invariantes:

- **Una orden por pagador y viaje** (`viaje_id`, `usuario_id`, `tipo`), garantizado por un
  índice único parcial. El mismo patrón queda preparado para `reserva_id` en M9. Reintentar la
  finalización devuelve la orden existente y nunca crea otra (RF-7.6).
- El reparto es el de ADR 9: `floor(total / n)` para cada pagador y el residuo al último. La
  suma de `importeCentavos` es exactamente el total de la tarifa final.
- La comisión se calcula con la versión vigente al capturar:
  `round(importe * comisionPct / 100)`; el neto es la diferencia y ambos suman el importe.
- Un **rechazo no es terminal**: la orden sigue `pendiente`, con `motivoEstado =
  PAGO_RECHAZADO` y una operación `rechazo` en el historial, para que el pagador reintente con
  otro método. Sin método queda `pendiente` con `SIN_METODO_PAGO`.
- La captura es condicional: `UPDATE ... WHERE estado = 'pendiente'`. Dos pagos concurrentes
  de la misma orden no pueden capturarla dos veces; el segundo lee la fila ya capturada.
- **M6 no depende de M7 para finalizar**: si M7 o la pasarela fallan, el viaje queda
  finalizado y la orden se reconcilia reintentando `registrarTarifaFinal` (idempotente) o
  `pagarOrden`.
- **Cargo de cancelación (RF-7.4):** una orden por viaje, pagador y tipo `cancelacion`, sin
  conductor. El importe se calcula con la misma base, costo por kilómetro estimado y tope que
  `calcularCargoCancelacion`; si el pagador tiene método predeterminado se captura, y si no
  queda `pendiente` con `SIN_METODO_PAGO`. Repetir la llamada devuelve la orden existente y no
  vuelve a cobrar.
- **Reintegro (RF-7.5):** sólo una orden `capturada` o `reintegrada_parcial` es reintegrable.
  El importe debe ser positivo y no superar `importeCentavos - reintegradoCentavos`; un intento
  mayor responde `REINTEGRO_INVALIDO` y uno sobre un estado no reintegrable,
  `ORDEN_NO_REINTEGRABLE`. El acumulado nunca supera el importe: el PostgreSQL adaptador
  bloquea la fila con `SELECT ... FOR UPDATE` y revalida estado y saldo antes de escribir, de
  modo que dos reintegros concurrentes con claves distintas no pueden pasarse. Un reintegro
  parcial deja `reintegrada_parcial` y el que agota el saldo, `reintegrada_total`.
- **Referencia del reintegro:** el dominio genera `sim-ref-<uuid>` y la guarda como operación
  `reintegro` con `datos = { motivo }`. No hay llamada de red ni reintegro real en una pasarela;
  la operación es un evento contable. La unicidad `(orden_id, tipo, referencia)` evita
  duplicarla.
- **Historial administrativo (RF-7.7):** `GET /admin/tarifas/ordenes` lista todas las órdenes
  para operadores y administradores, con filtros opcionales por `estado`, `tipo`, `usuarioId`,
  `viajeId` y días `desde`/`hasta` inclusivos en UTC (`creado_en >= $desde::date` y
  `creado_en < ($hasta::date + interval '1 day')`). Orden `creadoEn DESC, id DESC` y `total` de
  todas las coincidencias. RF-7.7 cubre el alcance enumerado (órdenes y operaciones); las
  liquidaciones al conductor tienen su propio historial `GET /admin/tarifas/liquidaciones` y no
  se mezclan con las órdenes.

### Operaciones e historial financiero

Tabla `tarifas.operaciones`. Es un historial **append-only** de autorizaciones, capturas,
rechazos y reintegros. Cada fila referencia la orden y la versión de parámetros usada
indirectamente por el importe.

| Campo | Tipo | Regla |
|---|---|---|
| `id` | UUID | Identidad del evento |
| `ordenId` | UUID | Orden a la que pertenece; FK dentro del esquema `tarifas` |
| `tipo` | texto | `autorizacion`, `captura`, `rechazo` o `reintegro` |
| `estado` | texto | `aprobada`, `rechazada`, `capturada` o `reintegrada` |
| `importeCentavos` / `moneda` | entero / char(3) | Importe de la operación; en un reintegro, el importe devuelto |
| `referencia` | texto | Referencia determinista de la pasarela (`sim-aut-…`, `sim-cap-…`, `sim-rechazo-…`) o `sim-ref-<uuid>` para un reintegro; nunca un token ni PAN |
| `datos` | jsonb | Metadatos internos, por ejemplo el motivo del rechazo o del reintegro; no se publica |
| `ocurridoEn` | timestamptz | Instante del evento |
| `actorUsuarioId` | UUID \| nulo | Quién disparó el pago o el reintegro, si fue una acción humana |

Invariantes:

- La clave `(orden_id, tipo, referencia)` es **única**: repetir una autorización, captura,
  rechazo o reintegro no duplica el historial (RF-7.6).
- Las filas no se actualizan ni se borran; los cambios de estado se expresan como eventos
  nuevos. La lectura pública (`OperacionPago.aPublico()`) no expone `datos` ni el actor.
- La operación de captura y la actualización de la orden se escriben en la misma transacción
  del adaptador PostgreSQL; la llamada a la pasarela queda fuera de esa transacción. El
  reintegro también escribe el acumulado y la operación en una sola transacción con
  `SELECT ... FOR UPDATE` sobre la orden.

### Liquidaciones al conductor

Tablas `tarifas.liquidaciones` y `tarifas.liquidacion_ordenes` (cortes 5a y 5b, RF-7.8). Una
liquidación agrupa las órdenes de viaje de **un conductor** en un período inclusivo
`desde`..`hasta` en UTC, medido sobre `ordenes.capturado_en`, y calcula el bruto, la comisión y
el neto que le corresponden. El alta, el historial administrativo, el detalle y el pago
simulado se exponen por HTTP desde el corte 5b; el conductor consulta sus propias liquidaciones
y el detalle.

| Campo (`liquidaciones`) | Tipo | Regla |
|---|---|---|
| `id` | UUID | Identidad de la liquidación |
| `conductorUsuarioId` | UUID | Conductor liquidado |
| `desde` / `hasta` | date | Días inclusivos en UTC; `hasta >= desde` |
| `estado` | texto | `pendiente` o `liquidada` |
| `moneda` | char(3) | Única para todas las órdenes del período |
| `totalBrutoCentavos` | entero | Suma de los brutos de las líneas |
| `comisionCentavos` / `totalNetoCentavos` | entero | Reparten exactamente el bruto: `comision + neto = bruto` |
| `cantidadOrdenes` | entero | Cantidad de líneas |
| `referencia` | texto \| nulo | `sim-liq-<liquidacionId>` al pagar; nunca una transferencia real |
| `creadoPor` / `liquidadaPor` | UUID \| nulo | Actor del alta y del pago simulado |
| `creadoEn` / `actualizadoEn` / `liquidadaEn` | timestamptz | Auditoría |

| Campo (`liquidacion_ordenes`) | Tipo | Regla |
|---|---|---|
| `id` | UUID | Identidad de la línea |
| `liquidacionId` | UUID | FK a `liquidaciones` |
| `ordenId` | UUID | FK a `ordenes`; **único**, una orden en una sola liquidación |
| `viajeId` | UUID \| nulo | Viaje de la orden, para el detalle |
| `importeCentavos` | entero | Bruto liquidado: `importeCentavos - reintegradoCentavos` |
| `comisionCentavos` / `netoCentavos` | entero | `comision + neto = importe` por línea |
| `moneda` | char(3) | Moneda de la orden |
| `capturadoEn` | timestamptz \| nulo | Instante de captura que ubicó la orden en el período |
| `creadoEn` | timestamptz | Alta de la línea |

Invariantes:

- **Una liquidación por `(conductor, desde, hasta)`**, garantizada por índice único. Repetir la
  clave devuelve la liquidación existente con `creada: false` y **no recalcula**: las órdenes
  que hayan aparecido después no se incorporan a un período ya liquidado.
- **Un período del mismo conductor no puede solaparse con otro**: responde
  `409 PERIODO_SOLAPADO`. El período es inclusivo, así que `20..20` y `21..21` son contiguos y
  válidos, pero `20..21` y `21..22` se rechazan.
- **Una orden pertenece a una sola liquidación**, garantizado por `UNIQUE (orden_id)`. Sólo son
  candidatas las órdenes `tipo = 'viaje'`, `capturada` o `reintegrada_parcial`, del conductor,
  con `capturado_en` en la ventana y todavía sin liquidar. Una orden `cancelacion` no tiene
  conductor y nunca se liquida; una `reintegrada_total` no deja bruto.
- **Aritmética por línea:** `bruto = importe - reintegrado` y
  `neto = netoOriginal - round(reintegrado * netoOriginal / importe)`, acotado a
  `[0, netoOriginal]`; la comisión es la diferencia exacta. Se omiten las líneas con bruto
  cero; sin líneas, `409 SIN_ORDENES_LIQUIDABLES`. Las monedas distintas responden
  `409 MONEDA_INCONSISTENTE`.
- **Alta concurrente:** el adaptador PostgreSQL toma un advisory lock por conductor, devuelve
  la clave existente o rechaza el solapamiento, y bloquea cada orden candidata con
  `SELECT ... FOR UPDATE` en orden de `id` para revalidar estado, conductor, ventana y
  `reintegrado_centavos`. Si una orden cambió entre el cálculo y la escritura responde
  `409 LIQUIDACION_DESACTUALIZADA`; el operador debe reintentar.
- **Pago simulado:** `pendiente` → `liquidada` con `referencia = sim-liq-<id>`, `liquidadaEn` y
  `liquidadaPor`. Pagar una liquidación ya liquidada la devuelve sin cambios. No hay
  transferencia, cuenta bancaria ni pasarela real.
- **Una orden liquidada no se reintegra:** responde `409 ORDEN_EN_LIQUIDACION`. La comprobación
  se hace en el dominio y **también** dentro de la transacción de `RepositorioOrdenes.reintegrar`,
  después del `SELECT ... FOR UPDATE`, para que la carrera con el alta de la liquidación no
  deje un asiento inconsistente.
- La vista pública (`Liquidacion.aPublico()`, `LineaLiquidacion.aPublico()`) expone importes
  decimales y fechas `AAAA-MM-DD`; no expone `reintegradoCentavos` (dato interno de
  revalidación), tokens, PAN, CVV ni el `detalle` de las órdenes.

## Notificaciones (M8)

Esquema `notificaciones`. M8 es un **consumidor de eventos, no un orquestador** (ADR 13,
decisión 1): no consulta tablas de otros módulos; recibe los eventos durables del outbox
(ADR 12) y pide datos a los módulos dueños por los puertos `ServicioViajesConsulta`,
`ServicioQrViajes`, `ServicioTarifasConsulta` y `ServicioContactos` (armado en composición
sobre M1, M2 y M3). Los estados y las transiciones viven como datos en
`src/dominio/notificaciones/modelos.js`.

### Notificación

Tabla `notificaciones.notificaciones`, una fila por `(evento, destinatario, tipo)`.

| Campo | Tipo | Regla |
|---|---|---|
| `id` | UUID | Generado en el servidor |
| `eventoId` | UUID | Evento del outbox que la originó |
| `destinatarioUsuarioId` | UUID | Dueño del buzón; referencia opaca a identidad |
| `tipo` | enum | `VIAJE_CREADO`, `CONDUCTOR_ASIGNADO`, `CONDUCTOR_ARRIBO`, `VIAJE_INICIADO`, `VIAJE_FINALIZADO`, `VIAJE_CANCELADO`, `PAGO_CAPTURADO`, `PAGO_RECHAZADO`, `REINTEGRO_EMITIDO`, `COMPROBANTE` |
| `canal` | enum | `email`, `push`, `sms`; sale de las preferencias del cliente, `email` por omisión |
| `estado` | enum | `pendiente`, `enviada`, `fallida` |
| `reintentos` | entero | Acumulado de reintentos, para el backoff; no negativo |
| `creadoEn` / `actualizadoEn` / `enviadoEn` | timestamptz | Auditoría; `enviadoEn` sólo con estado `enviada` |

Invariantes:

- `UNIQUE (evento_id, destinatario_usuario_id, tipo)` (ADR 12/13): un redelivery no duplica la
  notificación aunque la fila de deduplicación no hubiera alcanzado a confirmarse.
- `actualizado_en >= creado_en` y `enviado_en >= creado_en`, declarados como `CHECK`.
- El destinatario ve sólo las suyas; el personal no tiene lista administrativa de
  notificaciones (la autorización es siempre por pertenencia).

### Intento de notificación

Tabla `notificaciones.intentos_notificacion`. Registra cada envío con su resultado (RF-8.6).

| Campo | Tipo | Regla |
|---|---|---|
| `id` | UUID | — |
| `notificacionId` | UUID | Notificación dueña, borrado en cascada |
| `numero` | entero | Número de envío, desde 1; lo asigna el repositorio de forma atómica (`COALESCE(MAX(numero), 0) + 1`) |
| `estado` | enum | `enviado`, `fallido` |
| `errorCodigo` | texto \| nulo | Código del fallo, sólo en intentos fallidos |
| `creadoEn` | timestamptz | — |

Invariantes:

- `UNIQUE (notificacion_id, numero)`: última defensa ante dos registros simultáneos; el
  perdedor recalcula el número y reintenta la inserción.
- Append-only: los intentos no se editan ni se borran; el reenvío manual crea un intento nuevo
  bajo `Idempotency-Key`, sin duplicar la notificación.

### Emisión de QR de verificación

Tabla `notificaciones.qrs` (RF-8.3, ADR 13, decisión 2). Guarda la **referencia** de la
emisión, nunca el secreto.

| Campo | Tipo | Regla |
|---|---|---|
| `id` | UUID | Identidad de la emisión |
| `viajeId` | UUID | Viaje al que habilita el inicio |
| `tokenId` | UUID | Referencia al token de M6 (`viajes.qr_tokens`); el token y su hash nunca se persisten en M8 |
| `expiraEn` | timestamptz | Vencimiento (`VIAJES_QR_TTL_MS`, 5 minutos por omisión); `expira_en > creado_en` |
| `creadoPor` / `creadoEn` | UUID / timestamptz | Emisor y auditoría |

El token opaco vive en M6, en `viajes.qr_tokens` (migración 024; ver la sección
[Token QR de inicio (RF-8.3)](#token-qr-de-inicio-rf-83)): sólo su hash se guarda, se entrega
una única vez al pasajero que lo emite y se consume atómicamente. El estado derivado del QR es
`vigente` (hasta `expiraEn` y sin consumir), `usado` (consumido en M6) o `expirado`. El texto
que codifica el QR viaja una sola vez, del servidor al pasajero; nunca entra en RabbitMQ, logs,
métricas ni respuestas idempotentes.

### Comprobante

Tabla `notificaciones.comprobantes` (RF-8.4 y RF-8.5).

| Campo | Tipo | Regla |
|---|---|---|
| `id` | UUID | — |
| `referenciaTipo` | enum | `VIAJE`, `PAGO` o `REINTEGRO` |
| `referenciaId` | UUID | Viaje u orden referenciada |
| `usuarioId` | UUID | Dueño del comprobante |
| `pdf` | bytea | Bytes del PDF; viven en el repositorio, no en la vista pública |
| `hashPdf` | texto | SHA-256 hexadecimal (64 caracteres), para verificar la copia |
| `creadoEn` | timestamptz | — |

Invariantes:

- `UNIQUE (referencia_tipo, referencia_id, usuario_id)`: **un PDF por clave de negocio**; pedir
  de nuevo el comprobante devuelve el existente y nunca lo regenera.
- El PDF se genera con `pdf-lib` detrás del puerto `GeneradorComprobante`, de forma
  determinista para los mismos datos, y se entrega por HTTP con `Content-Type: application/pdf`
  y autorización por dueño. No contiene el código de inicio ni datos de otros participantes.

### Ticket de soporte

Tablas `notificaciones.tickets` y `notificaciones.historial_tickets` (RF-8.7).

| Campo | Tipo | Regla |
|---|---|---|
| `id` | UUID | — |
| `referenciaTipo` | enum | `viaje` o `general`; un ticket `viaje` exige `referenciaId` |
| `referenciaId` | UUID \| nulo | Viaje referenciado |
| `motivo` | enum | `PROBLEMA_VIAJE`, `PROBLEMA_PAGO`, `CONSULTA`, `OTRO` |
| `descripcion` | texto | 1 a 1000 caracteres |
| `estado` | enum | `abierto`, `en_proceso`, `resuelto`, `cerrado` |
| `creadoPorUsuarioId` / `asignadoAUsuarioId` | UUID | Creador y responsable de la atención |
| `creadoEn` / `actualizadoEn` / `cerradoEn` | timestamptz | Auditoría; `cerrado_en` sólo al cerrar |

Los estados y las transiciones viven como datos en `TRANSICIONES_TICKET`
(`src/dominio/notificaciones/modelos.js`), sin cadenas de `if` en los casos de uso:

| Transición | Desde | Hacia |
|---|---|---|
| `atender` | `abierto` | `en_proceso` |
| `resolver` | `en_proceso` | `resuelto` |
| `cerrar` | `abierto`, `en_proceso` | `cerrado` |
| `reabrir` | `resuelto` | `en_proceso` |

Invariantes:

- La transición se autoriza contra la tabla y el repositorio la revalida con un `UPDATE`
  condicional (`WHERE estado = esperado`): dos cambios simultáneos no pueden avanzar el ticket
  dos veces; el perdedor recibe `TRANSICION_TICKET_NO_PERMITIDA`.
- Sólo el personal de operación o el responsable asignado (para `resolver`) cambian el estado;
  abrir un ticket de viaje exige ser participante de ese viaje.
- `historial_tickets` es **append-only**: cada cambio guarda estado anterior, estado nuevo,
  actor e instante; la fila de creación lleva `estado_anterior` nulo. Nunca se edita ni se
  borra.

### Evento procesado

Tabla `notificaciones.eventos_procesados`: `evento_id` (clave primaria), `tipo` y
`procesado_en`. Es la deduplicación previa a cualquier efecto (ADR 12, decisión 2): un mensaje
redelivered por RabbitMQ no repite notificaciones ni comprobantes. La marca se confirma
después de persistir los efectos, y las claves de negocio (`notificaciones`, `comprobantes`)
la refuerzan si la marca no alcanzó a confirmarse.

### Outbox transaccional

Tablas `despacho.outbox_eventos`, `tarifas.outbox_eventos` y `viajes.outbox_eventos`
(migración 023), una por módulo emisor: `id`, `tipo` (`{modulo}.{tipo}`), `agregado_id`,
`datos` (jsonb con identificadores y valores no sensibles; nunca el código de inicio, tokens
ni coordenadas), `request_id`, `traceparent`, `creado_en`, `publicado_en`, `intentos`,
`proximo_intento_en` y `error`.

Invariantes:

- La fila se inserta **en la misma transacción** que el hecho de negocio; nunca se llama a
  RabbitMQ dentro de una transacción (ADR 12).
- Un relay por módulo reclama las filas sin publicar con `FOR UPDATE SKIP LOCKED`, las publica
  al exchange `taxii.eventos` con routing key `{modulo}.{tipo}` y marca `publicado_en`; si la
  publicación falla, incrementa `intentos` y reagenda `proximo_intento_en` con backoff acotado
  `min(base · 2^intentos, 60 s)`.
- El modo memoria entrega el evento al consumidor M8 en proceso, post-commit, con la misma
  interfaz y el mismo contrato de mensaje.

## Estados

### Usuario

```mermaid
stateDiagram-v2
    [*] --> activo: registro
    activo --> bloqueado: administrador bloquea
    bloqueado --> activo: administrador reactiva
```

### Sesión

```mermaid
stateDiagram-v2
    [*] --> activa: login
    activa --> activa: refresh (rota hash)
    activa --> revocada: logout / bloqueo / recuperación
    activa --> expirada: vence el refresh
    revocada --> [*]
    expirada --> [*]
```

### Token de recuperación

```mermaid
stateDiagram-v2
    [*] --> pendiente: solicitud
    pendiente --> usado: confirmación
    pendiente --> invalidado: nueva solicitud
    pendiente --> vencido: pasa el TTL
    usado --> [*]
    invalidado --> [*]
    vencido --> [*]
```

### Orden de cobro

```mermaid
stateDiagram-v2
    [*] --> pendiente: tarifa final del viaje o cargo de cancelación
    pendiente --> pendiente: rechazo recuperable (PAGO_RECHAZADO)
    pendiente --> capturada: autorización + captura
    pendiente --> autorizada: autorización sin captura (conciliación)
    autorizada --> capturada: captura posterior
    capturada --> reintegrada_parcial: reintegro parcial (RF-7.5)
    capturada --> reintegrada_total: reintegro total (RF-7.5)
    reintegrada_parcial --> reintegrada_parcial: nuevo reintegro parcial
    reintegrada_parcial --> reintegrada_total: reintegro del saldo
    pendiente --> cancelada: anulación (corte posterior)
    reintegrada_parcial --> [*]
    reintegrada_total --> [*]
    cancelada --> [*]
```

El rechazo de la pasarela no es terminal: la orden vuelve a quedar `pendiente` con
`motivoEstado = PAGO_RECHAZADO` y el pagador puede reintentar con otro método. La captura sólo
ocurre una vez por orden, garantizada por el `UPDATE ... WHERE estado = 'pendiente'`. Una orden
`reintegrada_parcial` conserva saldo y admite nuevos reintegros; `reintegrada_total` ya no.
El bloqueo de la fila y la revalidación del saldo impiden que dos reintegros concurrentes
superen el importe capturado.

## Relaciones

```mermaid
erDiagram
    USUARIO ||--o{ SESION : tiene
    USUARIO ||--o{ TOKEN_RECUPERACION : solicita
    USUARIO {
        uuid id PK
        text email UK
        text nombre
        text rol
        text hash_contrasena
        text estado
        timestamptz creado_en
        timestamptz actualizado_en
    }
    SESION {
        uuid id PK
        uuid usuario_id FK
        text refresh_hash UK
        timestamptz expira_en
        timestamptz creada_en
        timestamptz revocada_en
    }
    TOKEN_RECUPERACION {
        uuid id PK
        uuid usuario_id FK
        text token_hash UK
        timestamptz expira_en
        timestamptz usado_en
    }
```

## Propiedad de datos

M1 es dueño del esquema `identidad`. M2 es dueño del esquema `clientes`. M3 es dueño del
esquema `conductores` y M4 del esquema `ubicacion`. Ningún módulo debe consultar las tablas de
otro directamente. Los módulos validan identidad y rol mediante el JWT y, cuando necesiten datos
de perfil, deben solicitarlos por un puerto o API del módulo correspondiente.

M5 es dueño del esquema `despacho`, M6 del esquema `viajes`, M7 del esquema `tarifas` y M8 del
esquema `notificaciones`. M8 no consulta tablas de otros módulos: recibe eventos durables del
outbox (`despacho`/`viajes`/`tarifas.outbox_eventos`) y resuelve participantes, token QR,
órdenes y contactos por los puertos `ServicioViajesConsulta`, `ServicioQrViajes`,
`ServicioTarifasConsulta` y `ServicioContactos`.

M2 compone el perfil de cliente con los datos de identidad mediante el puerto `ServicioIdentidad` y
usa el puerto `ServicioViajes` para historial y calificaciones. M3 también consume
`ServicioViajes` para el historial del conductor, sin consultar `viajes.*`. M4 consulta a M3 por los puertos
`consultarEstadoOperativo` y `evaluarCandidato`, y usa el puerto `ServicioMapas` para ETA y
geocodificación. M5 reclama conductores a M3 (`reservar`, `ocupar`, `liberarReserva`) y pide
candidatos a M4. M6 lee la asignación de M5 (`obtenerAsignacion`), le pide reabrir la solicitud
(`reabrirSolicitud`), libera al conductor en M3, obtiene de M3 la capacidad del vehículo
(`obtenerCapacidadVehiculo`), calcula compatibilidad con `ServicioMapas` y consulta el importe
del cargo o de la tarifa compartida al puerto `ServicioTarifas`, que implementa M7. M7 usa el
puerto `ServicioMapas` directamente para no sumar la arista M7 → M4 al ciclo de composición.
No hay claves foráneas ni joins entre esquemas. La cola administrativa de conductores también
compone M3 con M1 por el puerto `ServicioIdentidad` (`obtenerUsuarios` en lote) y nunca consulta
el esquema `identidad`.

M6 es quien implementa `ServicioViajes`, de modo que M2 y M3 dependen de M6 y M6 depende de
M3: es un ciclo real, que se rompe con una referencia diferida en el punto de composición y no
en el dominio (ADR 8, decisión 6).

### Viaje

```mermaid
stateDiagram-v2
    [*] --> asignado: POST /viajes desde una solicitud asignada
    asignado --> arribado: conductor declara arribo
    arribado --> en_curso: código del pasajero verificado
    en_curso --> finalizado: conductor registra el recorrido
    asignado --> cancelado: cliente, conductor u operador
    arribado --> cancelado: cliente, conductor u operador
    en_curso --> cancelado: sólo operador
    finalizado --> [*]
    cancelado --> [*]
```

El arribo es obligatorio antes del inicio, y con el viaje en curso sólo un operador puede
cancelar. La cancelación del conductor antes del inicio devuelve la solicitud al despacho.

## Próximos módulos

M9 (reservas) se agregará a este documento en su fase, junto con sus invariantes y diagramas.
M8 está implementado: notificaciones por eventos durables, QR de un solo uso, comprobantes
PDF, tickets con historial y seguimiento de entregas (ADR 12 y ADR 13). M7 está implementado
por completo (cortes 1a–5b): parámetros, cotizaciones, medios de pago simulados, órdenes con
autorización/captura simuladas, cargos de cancelación, reintegros, su historial administrativo
y las **liquidaciones al conductor** (RF-7.8), incluidos sus endpoints HTTP y el pago simulado
(ADR 11). La variante C ya está implementada en M6: capacidad congelada, acompañantes,
compatibilidad de ruta, precio calculado por M7 a través de `ServicioTarifas` y participantes
compartidos en el historial y las calificaciones.
