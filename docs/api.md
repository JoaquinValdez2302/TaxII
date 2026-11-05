# API — Módulos M1 (Identidad), M2 (Clientes), M3 (Conductores) y M4 (Ubicación)

Base URL local: `http://localhost:3000`.
Todas las respuestas son `application/json`, salvo `204 No Content`.
El contrato completo de estos módulos está en [`openapi.yaml`](../openapi.yaml).

## Autenticación

Las operaciones protegidas requieren:

```
Authorization: Bearer <token-de-acceso>
```

El token de acceso es un JWT HS256 con `sub`, `rol`, `sid` (sesión), `iss`, `aud`, `iat`, `exp` y
`jti`. Duración por defecto: **15 minutos**. Cada petición autenticada verifica además que la
sesión siga vigente, de modo que cerrar sesión o revocar sesiones invalida el acceso de inmediato.

El token de refresco es opaco, dura **30 días** por defecto, se guarda hasheado (SHA-256) y rota en
cada uso. Reutilizar un refresco anterior devuelve `401`.

## Formato de error

```json
{
  "error": {
    "codigo": "DATOS_INVALIDOS",
    "mensaje": "La petición contiene datos inválidos.",
    "detalles": [{ "campo": "email", "mensaje": "Email inválido" }],
    "requestId": "5f1d7f0e-..."
  }
}
```

`detalles` es opcional. `requestId` coincide con el encabezado `x-request-id` y con los logs
estructurados. Nunca se devuelven stack traces ni mensajes crudos de PostgreSQL.

## Idempotencia

Las operaciones que crean recursos o disparan efectos externos aceptan:

```
Idempotency-Key: <clave única por intención>
```

- Misma clave + mismo cuerpo → se devuelve la respuesta original con `idempotent-replayed: true`.
- Misma clave + cuerpo distinto → `409 CLAVE_IDEMPOTENCIA_REUTILIZADA`.
- Dos pedidos concurrentes con la misma clave → uno ejecuta y el otro recibe
  `409 OPERACION_EN_PROCESO`; el reintento posterior devuelve la respuesta guardada.
- Clave inválida → `400 CLAVE_IDEMPOTENCIA_INVALIDA`.

Las claves se guardan por `alcance + clave` durante 24 horas por defecto (`IDEMPOTENCIA_TTL_MS`).

## Endpoints

### `POST /auth/registro`

Público. Crea una cuenta de pasajero o chofer.

```json
{
  "email": "nueva@ejemplo.com",
  "nombre": "Nueva Persona",
  "contrasena": "Segura123!",
  "rol": "pasajero"
}
```

- `rol`: sólo `pasajero` o `chofer`.
- Contraseña: 8 a 72 caracteres, al menos una mayúscula, una minúscula y un número.

Respuestas:

| Código | Descripción |
|---|---|
| `201` | `{ "usuario": { ... } }` |
| `400` | `DATOS_INVALIDOS`, `ROL_NO_PERMITIDO`, `CLAVE_IDEMPOTENCIA_INVALIDA` |
| `409` | `EMAIL_YA_REGISTRADO`, `CLAVE_IDEMPOTENCIA_REUTILIZADA`, `OPERACION_EN_PROCESO` |

### `POST /auth/login`

Público. Limitado por IP y ruta (`RATE_LIMIT_LOGIN_MAX` intentos por ventana).

```json
{ "email": "pasajero1@taxii.test", "contrasena": "Passenger123!" }
```

Respuesta `200`:

```json
{
  "usuario": {
    "id": "uuid",
    "email": "pasajero1@taxii.test",
    "nombre": "Pasajero Uno",
    "rol": "pasajero",
    "estado": "activo",
    "creadoEn": "2026-10-28T00:00:00.000Z"
  },
  "tokens": {
    "tipo": "Bearer",
    "acceso": "eyJ...",
    "refresco": "opaco...",
    "expiraEnAcceso": "2026-10-28T00:15:00.000Z",
    "expiraEnRefresco": "2026-11-27T00:00:00.000Z"
  }
}
```

| Código | Descripción |
|---|---|
| `200` | Credenciales válidas |
| `400` | `DATOS_INVALIDOS` |
| `401` | `CREDENCIALES_INVALIDAS`, `CUENTA_BLOQUEADA` |
| `429` | `DEMASIADOS_INTENTOS` con `retry-after` y `x-ratelimit-*` |

### `POST /auth/refresh`

Público. Rota el token de refresco.

```json
{ "refresco": "token-opaco" }
```

| Código | Descripción |
|---|---|
| `200` | Misma forma que el login, con tokens nuevos |
| `400` | `DATOS_INVALIDOS` |
| `401` | `REFRESCO_INVALIDO` |

### `POST /auth/logout`

Requiere autenticación y cuerpo vacío `{}`. Revoca la sesión actual.

| Código | Descripción |
|---|---|
| `204` | Sesión revocada |
| `401` | Token ausente, inválido o sesión revocada |

### `GET /auth/me`

Requiere autenticación. Devuelve el perfil propio.

| Código | Descripción |
|---|---|
| `200` | `{ "usuario": { ... } }` |
| `401` | Token inválido, sesión revocada o cuenta bloqueada |

### `GET /auth/usuarios/:id`

Requiere autenticación. Un usuario sólo puede consultarse a sí mismo; un administrador puede
consultar a cualquiera.

| Código | Descripción |
|---|---|
| `200` | Perfil solicitado |
| `403` | `NO_PUEDE_VER_USUARIO` |
| `404` | `USUARIO_NO_ENCONTRADO` |

### `PATCH /auth/usuarios/:id/estado`

Sólo administrador. Bloquea o reactiva una cuenta.

```json
{ "estado": "bloqueado" }
```

| Código | Descripción |
|---|---|
| `200` | Usuario con el nuevo estado |
| `403` | `ROL_INSUFICIENTE` |
| `404` | `USUARIO_NO_ENCONTRADO` |
| `409` | `NO_PUEDE_BLOQUEARSE_A_SI_MISMO` |

Bloquear una cuenta invalida de inmediato sus tokens de acceso y refresco.

### `POST /auth/revocar`

Requiere autenticación. Sin cuerpo revoca las sesiones propias; con `usuarioId` requiere rol
administrador.

```json
{ "usuarioId": "uuid-opcional" }
```

| Código | Descripción |
|---|---|
| `200` | `{ "revocadas": 3 }` |
| `403` | `NO_PUEDE_REVOCAR_SESIONES_AJENAS` |
| `404` | `USUARIO_NO_ENCONTRADO` |

### `POST /auth/recuperacion`

Público. Solicita un token de recuperación. Responde siempre `202` para no revelar si la cuenta
existe. Acepta `Idempotency-Key`.

```json
{ "email": "pasajero1@taxii.test" }
```

Respuesta `202`: `{ "enviado": true }`.

El envío se hace por el puerto `NotificadorRecuperacion`; en desarrollo se registra un aviso sin
exponer el token. El token dura 30 minutos y es de un solo uso.

### `POST /auth/recuperacion/confirmar`

Público.

```json
{ "token": "token-recibido", "nuevaContrasena": "NuevaClave123" }
```

| Código | Descripción |
|---|---|
| `200` | `{ "restablecida": true }` |
| `400` | `TOKEN_RECUPERACION_INVALIDO`, `CONTRASENA_INVALIDA` |

Al confirmar se revocan todas las sesiones del usuario.

### `GET /health` y `GET /ready`

- `/health`: `200 { "estado": "vivo", "uptimeSegundos": 12 }`. No consulta dependencias.
- `/ready`: `200 { "estado": "listo" }` si PostgreSQL responde y el esquema existe; `503` en caso
  contrario.

## Roles y permisos del módulo

| Operación | Público | Pasajero | Chofer | Operador | Administrador |
|---|---:|---:|---:|---:|---:|
| Registro, login, refresh, recuperación | ✅ | — | — | — | — |
| `GET /auth/me` | — | ✅ | ✅ | ✅ | ✅ |
| Logout y revocación propia | — | ✅ | ✅ | ✅ | ✅ |
| `GET /auth/usuarios/:id` propio | — | ✅ | ✅ | ✅ | ✅ |
| `GET /auth/usuarios/:id` ajeno | — | ❌ | ❌ | ❌ | ✅ |
| `PATCH /auth/usuarios/:id/estado` | — | ❌ | ❌ | ❌ | ✅ |
| Revocar sesiones ajenas | — | ❌ | ❌ | ❌ | ✅ |

El rol `operador` no tiene permisos adicionales en M1; en M2 puede consultar perfiles de clientes.

## Módulo M2: Clientes

Un cliente es un usuario con rol `pasajero`. M2 es dueño del esquema `clientes` y compone la
respuesta del perfil con los datos de identidad; no duplica el estado de bloqueo ni el email.

### `GET /clientes/me`

Requiere rol `pasajero`. Devuelve el perfil compuesto:

```json
{
  "usuario": {
    "id": "uuid",
    "email": "pasajero@ejemplo.com",
    "nombre": "Pasajero",
    "rol": "pasajero",
    "estado": "activo",
    "creadoEn": "2026-01-01T10:00:00.000Z"
  },
  "perfil": {
    "id": "uuid",
    "usuarioId": "uuid",
    "telefono": "+54 11 5555-1234",
    "fechaNacimiento": "1990-01-02",
    "creadoEn": "2026-01-01T10:00:00.000Z",
    "actualizadoEn": "2026-01-01T10:00:00.000Z"
  }
}
```

| Código | Descripción |
|---|---|
| `200` | Perfil compuesto |
| `403` | `ROL_INSUFICIENTE` |
| `404` | `PERFIL_NO_ENCONTRADO` |

### `PUT /clientes/me`

Requiere rol `pasajero`. Crea o reemplaza el perfil. Acepta `Idempotency-Key`.

```json
{ "telefono": "+54 11 5555-1234", "fechaNacimiento": "1990-01-02" }
```

Los campos son opcionales. `fechaNacimiento` usa `YYYY-MM-DD` y no puede ser futura. Enviar un
campo ausente lo deja en `null` (reemplazo completo).

| Código | Descripción |
|---|---|
| `200` | Perfil creado o actualizado |
| `400` | `TELEFONO_INVALIDO`, `FECHA_NACIMIENTO_INVALIDA`, `DATOS_INVALIDOS` |
| `403` | `ROL_INSUFICIENTE`, `USUARIO_NO_ES_CLIENTE` |
| `409` | `CLAVE_IDEMPOTENCIA_REUTILIZADA`, `OPERACION_EN_PROCESO` |

### `GET /clientes/me/estado-cuenta`

Requiere rol `pasajero`. Proyecta el estado desde identidad:

```json
{ "usuarioId": "uuid", "estado": "activo", "bloqueado": false, "perfilExiste": true }
```

### `GET /clientes/:usuarioId`

Requiere rol `operador` o `administrador`. Devuelve el mismo formato que `GET /clientes/me` para
el cliente indicado. Un pasajero no puede consultar el perfil de otro cliente.

| Código | Descripción |
|---|---|
| `200` | Perfil compuesto |
| `403` | `ROL_INSUFICIENTE` |
| `404` | `CLIENTE_NO_ENCONTRADO`, `PERFIL_NO_ENCONTRADO` |

### `GET /clientes/:usuarioId/estado-cuenta`

Requiere rol `operador` o `administrador`. Devuelve el estado de cuenta del cliente indicado.

### Direcciones frecuentes

| Método | Ruta | Descripción |
|---|---|---|
| `GET` | `/clientes/me/direcciones` | Lista las direcciones propias |
| `POST` | `/clientes/me/direcciones` | Crea una dirección; acepta `Idempotency-Key` |
| `PATCH` | `/clientes/me/direcciones/:direccionId` | Actualiza parcialmente una dirección propia |
| `DELETE` | `/clientes/me/direcciones/:direccionId` | Elimina una dirección propia |

Cuerpo de creación:

```json
{
  "etiqueta": "Casa",
  "direccion": "Av. Siempre Viva 742",
  "tipo": "ambos",
  "latitud": -34.6,
  "longitud": -58.4,
  "favorita": true
}
```

- `tipo`: `origen`, `destino` o `ambos` (por defecto `ambos`).
- Latitud y longitud se envían juntas o ambas ausentes/null.
- Máximo 20 direcciones por cliente.
- La etiqueta es única por cliente sin distinguir mayúsculas/minúsculas.

| Código | Descripción |
|---|---|
| `201` | Dirección creada |
| `200` | Dirección actualizada |
| `204` | Dirección eliminada |
| `400` | `ETIQUETA_INVALIDA`, `DIRECCION_INVALIDA`, `TIPO_DIRECCION_INVALIDO`, `COORDENADAS_INVALIDAS` |
| `404` | `PERFIL_NO_ENCONTRADO`, `DIRECCION_NO_ENCONTRADA` |
| `409` | `DIRECCION_LIMITE_ALCANZADO`, `DIRECCION_ETIQUETA_DUPLICADA` |

### Preferencias

`GET /clientes/me/preferencias` devuelve las preferencias guardadas o los valores por defecto sin
crear una fila. `PUT /clientes/me/preferencias` las actualiza:

```json
{
  "tipoVehiculo": "auto",
  "canalComunicacion": "push",
  "requiereAccesibilidad": true,
  "detalleAccesibilidad": "Silla de ruedas"
}
```

- `tipoVehiculo`: `auto`, `moto` o `cualquiera`.
- `canalComunicacion`: `email`, `push` o `sms`.
- Si `requiereAccesibilidad` es `false`, `detalleAccesibilidad` se guarda como `null`.

### `GET /clientes/me/viajes?limite=20&cursor=...`

Requiere rol `pasajero`. Devuelve una página del historial resumido:

```json
{ "viajes": [ { "id": "uuid", "usuarioId": "uuid", "conductorId": "uuid", "estado": "finalizado" } ], "siguienteCursor": null }
```

`limite` está entre 1 y 50. Mientras M6 no esté integrado, el adaptador real responde
`503 DEPENDENCIA_NO_DISPONIBLE`.

### Calificaciones

`POST /clientes/me/calificaciones` califica al conductor de un viaje finalizado propio. Acepta
`Idempotency-Key`.

```json
{ "viajeId": "uuid", "puntaje": 5, "comentario": "Excelente" }
```

- `puntaje` es un entero de 1 a 5.
- `conductorId` se obtiene del viaje; nunca se acepta desde el cuerpo.
- Sólo se puede calificar una vez cada viaje.
- `GET /clientes/me/calificaciones?limite=50` lista las calificaciones propias.

| Código | Descripción |
|---|---|
| `201` | Calificación registrada |
| `400` | `PUNTAJE_INVALIDO`, `COMENTARIO_INVALIDO`, `DATOS_INVALIDOS` |
| `403` | `VIAJE_NO_PERTENECE_AL_CLIENTE` |
| `404` | `VIAJE_NO_ENCONTRADO`, `PERFIL_NO_ENCONTRADO` |
| `409` | `VIAJE_NO_FINALIZADO`, `CALIFICACION_DUPLICADA` |
| `503` | `DEPENDENCIA_NO_DISPONIBLE` |

### Roles y permisos de M2

| Operación | Pasajero | Chofer | Operador | Administrador |
|---|---:|---:|---:|---:|
| `/clientes/me` y subrutas | ✅ | ❌ | ❌ | ❌ |
| `GET /clientes/:usuarioId` | ❌ | ❌ | ✅ | ✅ |
| `GET /clientes/:usuarioId/estado-cuenta` | ❌ | ❌ | ✅ | ✅ |
| Modificar perfiles, direcciones o preferencias ajenas | ❌ | ❌ | ❌ | ❌ |

Los roles `operador` y `administrador` tienen acceso de sólo lectura a perfiles de clientes en M2.

## Módulo M3: Conductores y vehículos

Todas las rutas requieren JWT. La identidad es propiedad de M1; M3 sólo acepta
usuarios con rol `chofer` para editar su perfil. No se permite seleccionar
arbitrariamente un `conductorId` ni cambiar habilitaciones desde rutas personales.

### Perfil

| Método y ruta | Rol | Resultado |
|---|---|---|
| `PUT /conductores/me` | Chofer | Crea/actualiza `telefono` y `biografia`; no modifica habilitación. |
| `GET /conductores/me` | Chofer | Devuelve usuario y perfil. |
| `GET /conductores/{usuarioId}` | Titular, operador, administrador | Lectura con control de propiedad. |

Ejemplo de perfil:

```json
{ "telefono": "+54 11 4444-3333", "biografia": "Conducción responsable" }
```

El perfil se crea en estado `pendiente` y `desconectado`.

### Vehículos

| Método y ruta | Rol | Resultado |
|---|---|---|
| `POST /conductores/me/vehiculos` | Chofer | Registra un vehículo `pendiente`. |
| `GET /conductores/me/vehiculos` | Chofer | Lista vehículos propios. |
| `PATCH /conductores/me/vehiculos/{vehiculoId}` | Chofer titular | Edita y exige nueva aprobación. |
| `GET /conductores/{usuarioId}/vehiculos` | Titular, operador, administrador | Lista para administración. |

```json
{
  "tipo": "auto", "patente": "AB123CD", "marca": "Toyota",
  "modelo": "Etios", "anio": 2020, "capacidadPasajeros": 4,
  "accesible": false
}
```

- Una patente se puede registrar una sola vez, entre todos los conductores.
- `moto`: exactamente un pasajero. `auto`: entre uno y seis pasajeros.
- La capacidad indica pasajeros, no incluye al conductor. En viajes compartidos
  M6 controla el número de asientos ocupados; M3 publica el máximo.
- No se puede cambiar el vehículo activo durante una reserva o viaje.

### Documentos

| Método y ruta | Descripción |
|---|---|
| `PUT /conductores/me/documentos/licencia` | Licencia del conductor. |
| `PUT /conductores/me/vehiculos/{vehiculoId}/documentos/{tipo}` | `tipo` es `seguro` o `cedula`. |
| `GET /conductores/me/documentos` | Documentos propios. |
| `GET /conductores/{usuarioId}/documentos` | Documentos propios o para operador autorizado. |

```json
{ "referencia": "identificador-de-archivo-externo", "venceEn": "2028-12-31" }
```

Se guarda únicamente referencia externa y vencimiento. Un documento no demuestra
por sí solo autenticidad: el administrador verifica sus evidencias antes de aprobar.
Actualizar la licencia devuelve el conductor a `pendiente`; actualizar seguro o
cédula devuelve **ese vehículo** a `pendiente`. Si estaba disponible, se lo retira
de la búsqueda. No se modifican documentos durante una reserva o viaje activo.

### Habilitación administrativa

| Método y ruta | Rol |
|---|---|
| `PATCH /conductores/{usuarioId}/habilitacion` | Administrador |
| `PATCH /conductores/vehiculos/{vehiculoId}/habilitacion` | Administrador |
| `GET /conductores/me/revisiones` | Titular |
| `GET /conductores/{usuarioId}/revisiones` | Titular, operador, administrador |

```json
{ "estado": "habilitado", "motivo": "Documentación revisada" }
```

Estados: `pendiente`, `observado`, `habilitado`, `suspendido`, `rechazado`.
Sólo se habilita un conductor con licencia vigente, y un vehículo con licencia,
seguro y cédula vigentes. Toda decisión registra `estadoAnterior`, `estadoNuevo`,
`actorId`, `motivo` y `creadoEn`, sin endpoint de borrado.

### Disponibilidad operativa

`PUT /conductores/me/disponibilidad`, rol `chofer`:

```json
{ "conectado": true, "disponible": true, "vehiculoId": "uuid-del-vehiculo" }
```

Estados operativos: `desconectado`, `no_disponible`, `disponible`, `reservado`,
`ocupado`. Sólo se permite `disponible` si identidad, perfil, vehículo y
documentación son aptos. Una reserva o viaje impide al chofer desconectarse
manualmente. M5 reclama la disponibilidad usando el puerto interno atómico;
M6 lo libera a `no_disponible` para evitar disponibilidades obsoletas.

M4 debe verificar además que la posición esté vigente (TTL), requisito que
no pertenece a M3. El puerto se documenta en `src/dominio/conductores/puertos.js`.

### Calificaciones de clientes

`POST /conductores/me/calificaciones`, rol `chofer`:

```json
{ "viajeId": "uuid-del-viaje", "clienteUsuarioId": "uuid-del-cliente", "puntaje": 5 }
```

Debe existir un viaje `finalizado`, con el conductor autenticado y el cliente
indicado como participantes. La unicidad es por conductor, viaje y pasajero,
por lo que un viaje compartido puede tener varias calificaciones.
`GET /conductores/me/calificaciones` devuelve las últimas 100.
**Hasta integrar M6, el adaptador real devuelve `503 DEPENDENCIA_NO_DISPONIBLE`.**

### Errores relevantes de M3

| Estado | Ejemplos |
|---|---|
| `400` | `DATOS_INVALIDOS`, `DATO_CONDUCTOR_INVALIDO` |
| `401` | `NO_AUTENTICADO` |
| `403` | `ROL_INSUFICIENTE`, `CONDUCTOR_AJENO`, `VIAJE_AJENO` |
| `404` | `CONDUCTOR_NO_ENCONTRADO`, `VEHICULO_NO_ENCONTRADO`, `VIAJE_NO_ENCONTRADO` |
| `409` | `PATENTE_DUPLICADA`, `LICENCIA_NO_VIGENTE`, `DOCUMENTACION_NO_VIGENTE`, `TRANSICION_OPERATIVA_INVALIDA`, `CALIFICACION_DUPLICADA` |
| `503` | `DEPENDENCIA_NO_DISPONIBLE` (M6 aún no integrado) |

Las mutaciones admiten `Idempotency-Key` como encabezado opcional. Se rechazan
campos desconocidos mediante Zod. Los errores mantienen el formato de M1/M2.

## Módulo M4: Ubicación

M4 es dueño del esquema `ubicacion` y no consulta tablas de otros módulos: el estado de
conexión y la elegibilidad se verifican mediante puertos de M3. La posición exacta sólo se
expone al conductor propio y al operador/administrador; la búsqueda de cercanos es una
operación interna de M5 y no filtra coordenadas (RF-4.7).

### Ingesta de posición

`PUT /ubicaciones/conductores/me`, rol `chofer`:

```json
{ "latitud": -34.6037, "longitud": -58.3816, "exactitudMetros": 5, "rumbo": 90, "registradaEn": "2026-11-05T12:00:00.000Z" }
```

- Requiere que el conductor esté conectado en M3; si no, `409 CONDUCTOR_NO_CONECTADO`.
- La ingesta es un upsert idempotente por naturaleza: **no requiere** `Idempotency-Key` y no
  tiene rate limit (es el endpoint más frecuente del sistema).
- Una posición con `registradaEn` anterior a la vigente se rechaza con `409 POSICION_ANTIGUA`.
- Una marca temporal futura más allá de 60 segundos devuelve `400 MARCA_TEMPORAL_INVALIDA`.

Respuesta `200`: `{ "posicion": { "conductorUsuarioId", "latitud", "longitud", "exactitudMetros",
"rumbo", "registradaEn", "recibidaEn" } }`. El `geohash` es interno y nunca se expone.

| Código | Descripción |
|---|---|
| `200` | Posición aceptada como vigente |
| `400` | `COORDENADAS_INVALIDAS`, `EXACTITUD_INVALIDA`, `RUMBO_INVALIDO`, `MARCA_TEMPORAL_INVALIDA`, `DATOS_INVALIDOS` |
| `401` | Token inválido o sesión revocada |
| `403` | `ROL_INSUFICIENTE`, `USUARIO_NO_ES_CONDUCTOR` |
| `409` | `CONDUCTOR_NO_CONECTADO`, `POSICION_ANTIGUA` |

### Consulta de posición vigente

| Método y ruta | Rol | Resultado |
|---|---|---|
| `GET /ubicaciones/conductores/me` | Chofer | Posición propia; `404 POSICION_NO_REGISTRADA` si no hay vigente. |
| `GET /ubicaciones/conductores/{usuarioId}` | Operador, administrador | Posición del conductor indicado. |

Un pasajero u otro conductor recibe `403` (`ROL_INSUFICIENTE`), nunca la posición ajena. Cuando
M6 esté integrado, los participantes de un viaje podrán consultar la posición del conductor
asignado mediante un puerto interno.

### Conductores cercanos (interno de M5)

`GET /ubicaciones/cercanos?latitud=-34.6037&longitud=-58.3816&radio=3000&tipoVehiculo=auto&plazas=1&accesible=false`

- Por HTTP sólo responden `operador` y `administrador`; M5 lo consumirá como puerto interno.
- Filtra por geohash + Haversine, TTL de frescura (`UBICACION_TTL_MS`) y elegibilidad de M3
  (habilitación, disponibilidad, tipo de vehículo, plazas y accesibilidad).
- La respuesta `{ "origen", "radio", "candidatos": [{ "conductorUsuarioId", "vehiculoId", "tipo",
  "plazas", "accesible", "distanciaMetros", "etaSegundos" }] }` **no contiene coordenadas**.

| Código | Descripción |
|---|---|
| `200` | Candidatos ordenados por distancia |
| `400` | `ORIGEN_INVALIDO`, `DATOS_INVALIDOS` |
| `401` / `403` | Sin autenticación o sin rol permitido |

### ETA y distancia

`GET /ubicaciones/eta?origenLatitud=-34.6037&origenLongitud=-58.3816&destinoLatitud=-34.6137&destinoLongitud=-58.3816`

Responde `200 { "origen", "destino", "distanciaMetros", "duracionSegundos" }`. La estimación se
calcula con Haversine y la velocidad media `ETA_VELOCIDAD_PROMEDIO_KMH` detrás del puerto
`ServicioMapas`; con distancia cero, `duracionSegundos` es 1. Disponible para cualquier usuario
autenticado; la misma función servirá a M5 (despacho), M7 (tarifa) y M9 (reservas).

### Geocodificación

`POST /ubicaciones/geocodificar`, cualquier usuario autenticado:

```json
{ "direccion": "Av. Siempre Viva 742" }
```

Respuesta `200 { "direccionNormalizada", "latitud", "longitud" }`. El proveedor es simulado y
determinista: la misma dirección resuelve siempre a las mismas coordenadas. Una dirección vacía
devuelve `400`; un proveedor real se sustituirá detrás del mismo puerto en TP2.

### Roles y permisos de M4

| Operación | Pasajero | Chofer | Operador | Administrador |
|---|---:|---:|---:|---:|
| `PUT/GET /ubicaciones/conductores/me` | ❌ | ✅ | ❌ | ❌ |
| `GET /ubicaciones/conductores/{usuarioId}` | ❌ | ❌ | ✅ | ✅ |
| `GET /ubicaciones/cercanos` (HTTP) | ❌ | ❌ | ✅ | ✅ |
| `GET /ubicaciones/eta`, `POST /ubicaciones/geocodificar` | ✅ | ✅ | ✅ | ✅ |

## Variables relevantes

| Variable | Uso |
|---|---|
| `JWT_TTL_ACCESO_SEGUNDOS` | Duración del token de acceso (por defecto 900) |
| `JWT_TTL_REFRESCO_SEGUNDOS` | Duración del refresco (por defecto 2592000) |
| `BCRYPT_COSTO` | Factor de costo de bcrypt (por defecto 12) |
| `RATE_LIMIT_LOGIN_MAX` | Intentos de login por ventana (por defecto 5) |
| `RATE_LIMIT_LOGIN_VENTANA_MS` | Ventana del límite (por defecto 60000) |
| `RECUPERACION_TTL_MS` | Vigencia del token de recuperación (por defecto 1800000) |
| `IDEMPOTENCIA_TTL_MS` | Vigencia de las claves de idempotencia (por defecto 86400000) |
| `UBICACION_TTL_MS` | Vigencia de la posición para búsqueda de cercanos (por defecto 30000) |
| `UBICACION_RADIO_BUSQUEDA_M` | Radio por defecto de la búsqueda (por defecto 3000) |
| `UBICACION_RETENCION_DIAS` | Retención del historial de posiciones (por defecto 7) |
| `GEOHASH_PRECISION` | Precisión de la celda geohash (por defecto 6) |
| `ETA_VELOCIDAD_PROMEDIO_KMH` | Velocidad media para estimar ETA (por defecto 25) |
| `MAPAS_ADAPTADOR` | Proveedor de mapas: `haversine` o `falso` (por defecto `haversine`) |
