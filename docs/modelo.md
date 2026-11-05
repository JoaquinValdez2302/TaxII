# Modelo de dominio

Este documento describe las entidades e invariantes implementadas. Se amplía en cada incremento.
Estado actual: **M1 — Identidad y acceso**, **M2 — Clientes** y **M3 — Conductores y vehículos**.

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

M2 compone el perfil de cliente con los datos de identidad mediante el puerto `ServicioIdentidad` y
usa el puerto `ServicioViajes` para historial y calificaciones. M4 consulta a M3 por los puertos
`consultarEstadoOperativo` y `evaluarCandidato`, y usa el puerto `ServicioMapas` para ETA y
geocodificación. No hay claves foráneas ni joins entre esquemas.

## Próximos módulos

M5 (despacho), M6 (viajes), M7 (tarifas), M8 (notificaciones) y M9 (reservas) se agregarán a
este documento en sus respectivas fases, junto con sus invariantes y diagramas.
