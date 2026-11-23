# API — Módulos M1 (Identidad), M2 (Clientes), M3 (Conductores), M4 (Ubicación), M5 (Despacho), M6 (Viajes), M7 (Tarifas) y M8 (Notificaciones, documentos y soporte)

Base URL local: `http://localhost:3000`.
Todas las respuestas son `application/json`, salvo `204 No Content` y el PDF de los
comprobantes (`application/pdf`).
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

Excepción deliberada: `POST /documentos/qr/viajes/{viajeId}` **no** acepta `Idempotency-Key`
porque cada llamada emite un token QR nuevo de un solo uso y la idempotencia persistiría la
imagen derivada del secreto para devolverla en cada replay (ADR 13, decisión 2; ver M8).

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

### `GET /admin/usuarios`

Sólo rol `administrador`. Lista las cuentas para bloqueo, reactivación y auditoría sin
necesitar conocer UUIDs de antemano:

```text
GET /admin/usuarios?rol=pasajero&estado=activo&buscar=passenger&limite=20&cursor=0
Authorization: Bearer <token-de-administrador>
```

Respuesta `200`:

```json
{
  "usuarios": [
    {
      "id": "uuid",
      "email": "passenger1@taxii.test",
      "nombre": "Pasajero Uno",
      "rol": "pasajero",
      "estado": "activo",
      "creadoEn": "2026-11-20T10:00:00.000Z",
      "actualizadoEn": "2026-11-20T10:00:00.000Z"
    }
  ],
  "siguienteCursor": null,
  "total": 6
}
```

Reglas:

- `rol` (`pasajero`, `chofer`, `operador`, `administrador`), `estado` (`activo`,
  `bloqueado`), `buscar`, `limite` y `cursor` son opcionales. Los campos desconocidos se
  rechazan con `400 DATOS_INVALIDOS`.
- `buscar` se aplica a email o nombre sin distinguir mayúsculas. El texto es literal: `%`,
  `_` y `\` se buscan como caracteres y no como comodines, de modo que buscar `%` no
  devuelve todas las cuentas. Un valor vacío o sólo con espacios equivale a no filtrar.
  La consulta usa SQL parametrizado (`ILIKE` con `%` sólo alrededor del valor y
  `ESCAPE '\'`), nunca concatenación de SQL.
- El orden es `creadoEn DESC` con `id DESC` como desempate estable.
- `limite` es un entero entre 1 y 100 (por defecto 20). `cursor` es un desplazamiento en
  texto (`0`, `20`, `40`...); un cursor mal formado responde `400 CURSOR_INVALIDO` y un
  límite fuera de rango, `400 LIMITE_INVALIDO`.
- `siguienteCursor` es `string | null`. `total` cuenta todas las cuentas que cumplen los
  filtros, no sólo la página; un cursor más allá del final sigue informando el total real.
- La respuesta no expone `hashContrasena`, sesiones, tokens ni otros campos internos. La
  gestión de estado sigue usando `PATCH /auth/usuarios/:id/estado`.
- Es una lectura acotada (máximo 100 filas, con índices de orden y de rol/estado) sin
  efectos externos, por lo que no exige `Idempotency-Key`. No se agrega un rate limit
  específico: el costo está acotado por la paginación y el endpoint queda detrás de
  autenticación y autorización.

### `POST /admin/usuarios`

Sólo rol `administrador`. Es la única vía por HTTP para crear cuentas con rol `operador` o
`administrador`.

```text
POST /admin/usuarios
Authorization: Bearer <token-de-administrador>
Idempotency-Key: alta-operador-2026-11-21
Content-Type: application/json

{
  "email": "operador2@taxii.test",
  "nombre": "Operador Dos",
  "contrasena": "Operator456!",
  "rol": "operador"
}
```

Respuesta `201`:

```json
{
  "usuario": {
    "id": "uuid",
    "email": "operador2@taxii.test",
    "nombre": "Operador Dos",
    "rol": "operador",
    "estado": "activo",
    "creadoEn": "2026-11-21T21:00:00.000Z"
  }
}
```

Reglas:

- `rol` admite los cuatro valores. El registro público de `POST /auth/registro` sigue
  limitado a `pasajero` y `chofer`: dejar que el cuerpo del pedido elija el rol convertiría
  el alta en una escalada de privilegios, que es lo primero que busca un atacante.
- La autorización se verifica en el middleware y otra vez en el dominio
  (`SOLO_ADMINISTRADOR`), porque el caso de uso también se puede invocar fuera de HTTP.
- La cuenta nace `activo` y con la contraseña hasheada con bcrypt. La respuesta usa la vista
  pública del usuario y nunca incluye `hashContrasena`.
- El email se normaliza igual que en el registro, así que un alta con el mismo email en otra
  combinación de mayúsculas o con espacios responde `409 EMAIL_YA_REGISTRADO`.
- Los campos desconocidos se rechazan con `400 DATOS_INVALIDOS` (`z.strictObject`).
- Crea un recurso, por lo que acepta `Idempotency-Key`: un reintento con la misma clave y el
  mismo cuerpo devuelve la respuesta guardada en lugar de crear una segunda cuenta.
- **Arranque en frío:** esta operación exige un administrador autenticado, así que no puede
  crear el primero. Sobre una base recién migrada se usa `npm run crear-usuario`, que escribe
  por el mismo puerto `RepositorioUsuarios` y no expone nada por HTTP.

| Código | Descripción |
|---|---|
| `400 DATOS_INVALIDOS` | Cuerpo inválido, campo desconocido o rol fuera de los cuatro válidos. |
| `401 TOKEN_REQUERIDO` | Falta la sesión. |
| `403 ROL_INSUFICIENTE` | El actor no es administrador. |
| `409 EMAIL_YA_REGISTRADO` | Ya existe una cuenta con ese email. |

| Código | Descripción |
|---|---|
| `200` | Página del listado de cuentas |
| `400` | `DATOS_INVALIDOS`, `CURSOR_INVALIDO`, `LIMITE_INVALIDO` |
| `401` | Token ausente, inválido o sesión revocada |
| `403` | `ROL_INSUFICIENTE` si el rol no es `administrador` |

Roles: `pasajero` ❌, `chofer` ❌, `operador` ❌, `administrador` ✅.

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
| `GET /admin/usuarios` | — | ❌ | ❌ | ❌ | ✅ |
| `POST /admin/usuarios` | — | ❌ | ❌ | ❌ | ✅ |
| Revocar sesiones ajenas | — | ❌ | ❌ | ❌ | ✅ |

El rol `operador` no tiene permisos adicionales en M1. Desde M2 consulta perfiles de clientes, y en M4 a M7 suma monitoreo, cancelación con motivo, reintegros y liquidaciones: el detalle está en la sección «Qué puede hacer el operador» del README.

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

### Cola de habilitación (administración)

`GET /admin/conductores` — sólo rol `administrador`. Es el listado de lectura que usa la
pantalla de revisión para no depender de UUIDs conocidos de antemano:

```text
GET /admin/conductores?estadoHabilitacion=pendiente&estadoOperativo=desconectado&limite=20&cursor=0
Authorization: Bearer <token-de-administrador>
```

Respuesta `200`:

```json
{
  "conductores": [
    {
      "usuarioId": "uuid",
      "nombre": "Chofer Uno",
      "email": "driver1@taxii.test",
      "telefono": "+54 11 5555-1234",
      "estadoUsuario": "activo",
      "estadoHabilitacion": "pendiente",
      "motivoHabilitacion": null,
      "estadoOperativo": "desconectado",
      "licenciaVigente": true,
      "vehiculos": 2,
      "vehiculosPendientes": 1,
      "creadoEn": "2026-11-20T10:00:00.000Z",
      "actualizadoEn": "2026-11-20T10:00:00.000Z"
    }
  ],
  "siguienteCursor": "20",
  "total": 3
}
```

Reglas:

- Ambos filtros son opcionales. El orden es `creadoEn ASC` con `id` como desempate estable.
- `limite` es un entero entre 1 y 100 (por defecto 20). `cursor` es un desplazamiento en
  texto (`0`, `20`, `40`...); si no es un entero no negativo responde
  `400 CURSOR_INVALIDO`, y un límite fuera de rango responde `400 LIMITE_INVALIDO`.
- `siguienteCursor` es `string | null`; `total` cuenta todos los conductores que cumplen
  los filtros, no sólo la página.
- `nombre`, `email` y `estadoUsuario` provienen de M1 por el puerto `ServicioIdentidad`.
  No hay JOIN entre `identidad.usuarios` y `conductores.*`.
- `licenciaVigente` indica que existe una licencia del conductor con `venceEn >= hoy` (UTC).
  `vehiculos` es la cantidad total y `vehiculosPendientes` la de vehículos en estado
  `pendiente`.
- La respuesta no expone `hashContrasena`, tokens, sesiones, referencias de documentos ni
  coordenadas. El detalle sigue usando `GET /conductores/{usuarioId}`, `/vehiculos`,
  `/documentos` y `/revisiones`.
- Es una lectura acotada (máximo 100 filas, con índice de orden) y no crea efectos externos,
  por lo que no exige `Idempotency-Key`. No se agrega un rate limit específico: el costo está
  acotado por la paginación y el endpoint sigue detrás de autenticación y autorización.

| Código | Descripción |
|---|---|
| `200` | Página de la cola de habilitación |
| `400` | `DATOS_INVALIDOS`, `CURSOR_INVALIDO`, `LIMITE_INVALIDO` |
| `401` | Token ausente, inválido o sesión revocada |
| `403` | `ROL_INSUFICIENTE` si el rol no es `administrador` |

Roles: `pasajero` ❌, `chofer` ❌, `operador` ❌, `administrador` ✅.

### Cola de habilitación de vehículos (administración)

`GET /admin/vehiculos` — sólo rol `administrador`. Es el listado de lectura que usa la
pantalla de revisión para aprobar vehículos sin conocer UUIDs de antemano:

```text
GET /admin/vehiculos?estadoHabilitacion=pendiente&conductorUsuarioId=uuid&limite=20&cursor=0
Authorization: Bearer <token-de-administrador>
```

Respuesta `200`:

```json
{
  "vehiculos": [
    {
      "id": "uuid",
      "conductorUsuarioId": "uuid",
      "conductorNombre": "Chofer Uno",
      "tipo": "auto",
      "patente": "AB123CD",
      "marca": "Toyota",
      "modelo": "Corolla",
      "anio": 2022,
      "capacidadPasajeros": 4,
      "accesible": false,
      "estadoHabilitacion": "pendiente",
      "motivoHabilitacion": null,
      "licenciaVigente": true,
      "seguroVigente": true,
      "cedulaVigente": true,
      "documentacionCompleta": true,
      "creadoEn": "2026-11-20T10:00:00.000Z",
      "actualizadoEn": "2026-11-20T10:00:00.000Z"
    }
  ],
  "siguienteCursor": null,
  "total": 1
}
```

Reglas:

- Ambos filtros son opcionales. El orden es `creadoEn ASC` con `id` como desempate estable.
- `limite` es un entero entre 1 y 100 (por defecto 20). `cursor` es un desplazamiento en
  texto (`0`, `20`, `40`...); si no es un entero no negativo responde
  `400 CURSOR_INVALIDO`, y un límite fuera de rango responde `400 LIMITE_INVALIDO`.
- `conductorUsuarioId` filtra por el usuario dueño del perfil (M1); un UUID inexistente
  devuelve una página vacía con `total: 0`, no `404`.
- `siguienteCursor` es `string | null`; `total` cuenta todos los vehículos que cumplen
  los filtros, no sólo la página.
- `conductorNombre` proviene de M1 por el puerto `ServicioIdentidad`; no hay JOIN entre
  `identidad.usuarios` y `conductores.*`.
- `licenciaVigente` exige una licencia del conductor con `venceEn >= hoy` (UTC);
  `seguroVigente` y `cedulaVigente` exigen el documento del vehículo con la misma regla.
  `documentacionCompleta` es la conjunción de las tres.
- La respuesta no expone referencias de documentos, archivos, emails, teléfonos,
  hashes ni coordenadas. La aprobación sigue usando
  `PATCH /conductores/vehiculos/{vehiculoId}/habilitacion`.
- Es una lectura acotada (máximo 100 filas, con índice de orden y filtro) y no crea
  efectos externos, por lo que no exige `Idempotency-Key`.

| Código | Descripción |
|---|---|
| `200` | Página de la cola de vehículos |
| `400` | `DATOS_INVALIDOS`, `CURSOR_INVALIDO`, `LIMITE_INVALIDO` |
| `401` | Token ausente, inválido o sesión revocada |
| `403` | `ROL_INSUFICIENTE` si el rol no es `administrador` |

Roles: `pasajero` ❌, `chofer` ❌, `operador` ❌, `administrador` ✅.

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

### Historial de viajes del chofer

`GET /conductores/me/viajes?limite=20&cursor=0` — sólo rol `chofer`. Devuelve una página
del historial propio, sin necesitar ningún identificador en la URL:

```text
GET /conductores/me/viajes?limite=2&cursor=0
Authorization: Bearer <token-de-chofer>
```

Respuesta `200`:

```json
{
  "viajes": [
    {
      "id": "uuid",
      "usuarioId": "uuid-del-pasajero-principal",
      "conductorId": "uuid-del-chofer",
      "estado": "finalizado",
      "origen": { "latitud": -34.6037, "longitud": -58.3816, "direccion": "Av. de Mayo 1370" },
      "destino": { "latitud": -34.5889, "longitud": -58.3930, "direccion": "Av. Córdoba 1200" },
      "estimacion": { "distanciaMetros": 3200, "duracionSegundos": 720 },
      "recorrido": { "distanciaMetros": 3300, "duracionSegundos": 760 },
      "capacidadPasajeros": 4,
      "creadoEn": "2026-11-20T10:00:00.000Z",
      "finalizadoEn": "2026-11-20T10:20:00.000Z"
    }
  ],
  "siguienteCursor": null
}
```

Reglas:

- El endpoint pertenece a M3 y consume el puerto `ServicioViajes` de M6. M3 no consulta
  `viajes.*`: pide la página y el total, y calcula el `siguienteCursor` con las reglas
  comunes de `src/dominio/paginacion.js`. El repositorio filtra por el usuario del actor; el
  endpoint no acepta un `conductorUsuarioId` por query ni por URL.
- El orden es `creadoEn DESC` con `id DESC` como desempate estable.
- `limite` es un entero entre 1 y 100 (por defecto 20). `cursor` es un desplazamiento en texto
  (`0`, `20`, `40`...); si no es un entero no negativo responde `400 CURSOR_INVALIDO`, y un
  límite fuera de rango responde `400 LIMITE_INVALIDO`.
- **La respuesta no incluye `total`**: sólo `viajes` y `siguienteCursor` (`string | null`).
  El total se usa internamente para decidir si hay página siguiente.
- Cada ítem reutiliza la misma proyección que `GET /clientes/me/viajes` (`aVistaDeViaje` de
  M6): no se arma una segunda vista. Sólo expone el `usuarioId` del pasajero principal; no
  incluye nombre, email, teléfono, hashes, tokens, documentos ni el código de inicio.
- Exige que el actor tenga perfil de conductor; si no existe, responde
  `404 CONDUCTOR_NO_ENCONTRADO`.
- Es una lectura acotada (máximo 100 filas) y sin efectos externos, por lo que **no exige
  `Idempotency-Key`**. No se agrega un rate limit específico: el costo está acotado por la
  paginación y el endpoint sigue detrás de autenticación y autorización.

| Código | Descripción |
|---|---|
| `200` | Página del historial del chofer |
| `400` | `DATOS_INVALIDOS`, `CURSOR_INVALIDO`, `LIMITE_INVALIDO` |
| `401` | Token ausente, inválido o sesión revocada |
| `403` | `ROL_INSUFICIENTE` en HTTP (rol distinto de `chofer`); `USUARIO_NO_ES_CONDUCTOR` desde el dominio |
| `404` | `CONDUCTOR_NO_ENCONTRADO` si el actor no tiene perfil |

Roles: `pasajero` ❌, `chofer` ✅, `operador` ❌, `administrador` ❌.

### Errores relevantes de M3

| Estado | Ejemplos |
|---|---|
| `400` | `DATOS_INVALIDOS`, `DATO_CONDUCTOR_INVALIDO`, `CURSOR_INVALIDO`, `LIMITE_INVALIDO` |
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
autenticado; la misma función servirá a M5 (despacho), M7 (tarifa, por el puerto `ServicioMapas`)
y M9 (reservas).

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

## Módulo M5: Solicitud y despacho

M5 es propietario de las solicitudes de viaje, las ofertas y la bitácora de despacho
(esquema `despacho`). Consume a M3 por los puertos `evaluarCandidato`, `reservar`, `ocupar`,
`liberarReserva` y `liberar`, y a M4 por `buscarCercanos` y `estimarRuta`. El orden de
adquisición de recursos y la justificación de la asignación única están en el
[ADR 4](<adr/ADR 4_ Resolución de la carrera de asignación.md>).

Estados de una solicitud: `buscando` → `asignada` → `completada` (viaje finalizado) o
`cancelada` (viaje cancelado). Una búsqueda agotada termina en `sin_conductores`, y la
cancelación del conductor antes del inicio la devuelve a `buscando`. `completada`, `cancelada`
y `sin_conductores` son terminales; M6 cierra o reabre la solicitud a través del puerto de M5,
nunca con SQL sobre el esquema `despacho`.

### Estimación previa

`POST /despacho/estimaciones`, cualquier usuario autenticado:

```json
{ "origen": { "latitud": -34.6037, "longitud": -58.3816 },
  "destino": { "latitud": -34.5889, "longitud": -58.3930 } }
```

Responde `200 { "origen", "destino", "estimacion": { "distanciaMetros", "duracionSegundos" } }`.
Usa la misma función que la solicitud, de modo que lo estimado y lo registrado coinciden.
No crea ningún recurso. Un recorrido menor a 50 metros devuelve `400`.

### Solicitud de viaje

`POST /despacho/solicitudes`, sólo pasajeros, admite `Idempotency-Key`:

```json
{ "origen": { "latitud": -34.6037, "longitud": -58.3816, "direccion": "Av. de Mayo 1370" },
  "destino": { "latitud": -34.5889, "longitud": -58.3930 },
  "tipoVehiculo": "auto",
  "plazas": 2,
  "accesible": false }
```

Responde `201 { "solicitud", "ofertasEmitidas" }`. La solicitud nace en `buscando` y el
sistema emite de inmediato la primera ronda de ofertas a los conductores cercanos elegibles.
`ofertasEmitidas` puede ser `0` sin que eso sea un error: la búsqueda sigue abierta hasta
`buscaHasta` y las rondas posteriores las dispara la tarea de vencimientos.

`tipoVehiculo` es opcional; si se omite, cualquier tipo habilitado sirve. Una moto no admite
más de una plaza. El cliente no puede tener dos solicitudes activas: la segunda recibe
`409 SOLICITUD_ACTIVA`, y esa restricción también está declarada como índice único parcial en
el esquema, de modo que dos peticiones simultáneas tampoco la burlan.

### Activación desde una reserva

`POST /despacho/solicitudes/desde-reserva`, sólo operadores y administradores. Agrega
`reservaId` y `clienteUsuarioId` al cuerpo anterior. Es el punto de entrada que usará M9
(RF-9.9). Es idempotente respecto de `reservaId`: repetir la activación devuelve la misma
solicitud con `reutilizada: true` y nunca crea una segunda (RF-9.10).

### Ofertas del conductor

`GET /despacho/ofertas/me`, sólo choferes. Devuelve `200 { "ofertas": [...] }` con las ofertas
en estado `ofrecida` que todavía no vencieron. Cada oferta incluye `distanciaMetros`,
`etaSegundos` y `venceEn`, nunca las coordenadas del cliente.

`POST /despacho/ofertas/{ofertaId}/respuesta`, sólo el conductor dueño de la oferta, admite
`Idempotency-Key`:

```json
{ "decision": "aceptada" }
```

Con `"aceptada"` responde `200 { "oferta", "solicitud" }` y la solicitud queda `asignada`.
Con `"rechazada"` responde `200 { "oferta", "solicitud": null }` y dispara una nueva ronda
hacia otros conductores.

Errores posibles:

| Código | Estado | Cuándo |
|---|---:|---|
| `OFERTA_NO_ENCONTRADA` | 404 | La oferta no existe |
| `OFERTA_AJENA` | 403 | La oferta pertenece a otro conductor |
| `OFERTA_NO_VIGENTE` | 409 | Ya fue respondida, o quedó descartada porque la solicitud se cerró antes de esta respuesta |
| `OFERTA_VENCIDA` | 409 | Venció antes de que llegara la respuesta |
| `CONDUCTOR_NO_DISPONIBLE` | 409 | El conductor no está disponible: ya tiene un viaje activo, perdió la habilitación o su documentación venció |
| `SOLICITUD_NO_DISPONIBLE` | 409 | La solicitud dejó de estar disponible mientras se procesaba esta respuesta: otro conductor ganó la asignación, o el cliente canceló en paralelo |

La diferencia entre los dos últimos códigos es temporal. Si la solicitud ya estaba cerrada
cuando llegó la respuesta, las ofertas pendientes fueron descartadas y la respuesta recibe
`OFERTA_NO_VIGENTE`. `SOLICITUD_NO_DISPONIBLE` es el rechazo de la carrera propiamente dicha:
la oferta seguía vigente al empezar a procesarla y la solicitud se cerró mientras tanto.

Perder la carrera **no** saca al conductor de turno: la reserva se deshace con
`liberarReserva` y vuelve a `disponible`, listo para la siguiente oferta.

### Cancelación

`POST /despacho/solicitudes/{solicitudId}/cancelacion`, el cliente dueño o un operador,
admite `Idempotency-Key`:

```json
{ "motivo": "Conseguí otro transporte" }
```

Responde `200 { "solicitud" }` con la solicitud en `cancelada`. Si ya había un conductor
asignado, se lo libera y queda `no_disponible` hasta que vuelva a anunciarse, igual que al
terminar un viaje. Una solicitud ya cerrada responde `409 SOLICITUD_NO_CANCELABLE`, y una
ajena, `403 SOLICITUD_AJENA`.

### Consulta y bitácora

- `GET /despacho/solicitudes/{solicitudId}`: el cliente, el conductor asignado y la operación.
- `GET /despacho/solicitudes/me`: las últimas veinte solicitudes del cliente.
- `GET /despacho/clientes/{usuarioId}/solicitudes`: lo mismo, para la operación.
- `GET /despacho/solicitudes/{solicitudId}/eventos`: bitácora de despacho (RF-5.9), con los
  tipos `solicitud_creada`, `busqueda_iniciada`, `oferta_emitida`, `oferta_aceptada`,
  `oferta_rechazada`, `oferta_vencida`, `solicitud_asignada`, `solicitud_cancelada`,
  `busqueda_agotada`, `solicitud_reabierta` y `solicitud_completada`.
- `POST /despacho/solicitudes/{solicitudId}/ofertas`: fuerza una nueva ronda; sólo operación,
  y sólo sobre solicitudes que siguen en `buscando`.

### Vencimientos y cierre de la búsqueda

Una tarea periódica (`src/infra/despacho/vencimientos.js`, cada
`DESPACHO_VENCIMIENTOS_INTERVALO_MS`) hace tres cosas, con independencia de que el conductor
tenga la aplicación abierta:

1. Vence las ofertas cuyo `venceEn` ya pasó (RF-5.4).
2. Cierra como `sin_conductores` las solicitudes cuyo `buscaHasta` se agotó (RF-5.8).
3. Vuelve a ofertar a las solicitudes que siguen buscando y se quedaron sin ofertas vigentes.

### Panel de operación de solicitudes

`GET /operador/solicitudes` — roles `operador` y `administrador`. Es la cola que usa el panel
de operación para ver búsquedas abiertas y cerrarlas sin conocer UUIDs de antemano:

```text
GET /operador/solicitudes?estado=buscando&clienteUsuarioId=uuid&limite=20&cursor=0
Authorization: Bearer <token-de-operador-o-administrador>
```

Respuesta `200`:

```json
{
  "solicitudes": [
    {
      "id": "uuid",
      "clienteUsuarioId": "uuid",
      "reservaId": null,
      "origen": { "latitud": -34.6037, "longitud": -58.3816, "direccion": "Av. de Mayo 1370" },
      "destino": { "latitud": -34.5889, "longitud": -58.3930, "direccion": "Av. Córdoba 1200" },
      "tipoVehiculo": "auto",
      "plazas": 1,
      "accesible": false,
      "estado": "buscando",
      "conductorUsuarioId": null,
      "vehiculoId": null,
      "estimacion": { "distanciaMetros": 3200, "duracionSegundos": 720 },
      "buscaHasta": "2026-11-20T10:03:00.000Z",
      "asignadaEn": null,
      "cerradaEn": null,
      "motivoCierre": null,
      "ofertasEmitidas": 3,
      "ofertasVigentes": 2,
      "creadoEn": "2026-11-20T10:00:00.000Z",
      "actualizadoEn": "2026-11-20T10:00:00.000Z"
    }
  ],
  "siguienteCursor": null,
  "total": 1
}
```

Reglas:

- Por defecto `estado=buscando`. `activas` agrupa `buscando` y `asignada`; `todas` no filtra
  por estado, por lo que incluye las terminales `cancelada`, `sin_conductores` y
  `completada`. `completada` **no** es un valor de filtro: sólo aparece dentro de `todas`.
- El orden es `creadoEn ASC` con `id ASC` como desempate estable, para atender primero las
  búsquedas más antiguas.
- `clienteUsuarioId` filtra por el pasajero principal de la solicitud.
- `ofertasEmitidas` cuenta todas las ofertas de la solicitud y `ofertasVigentes` sólo las que
  siguen `ofrecida` con `venceEn` posterior al instante de la consulta. El segundo conteo no
  confía en que la tarea de vencimientos ya haya corrido: una oferta vencida sigue sumando en
  `ofertasEmitidas` pero no en `ofertasVigentes`.
- Cada ítem es la vista pública de M5 (`SolicitudDespacho.aPublico()`) más los dos conteos:
  no se crea una segunda proyección ni se incluye la lista completa de ofertas. La respuesta
  no expone emails, teléfonos ni nombres del pasajero.
- `limite` es un entero entre 1 y 100 (por defecto 20). `cursor` es un desplazamiento en texto
  (`0`, `20`, `40`...); si no es un entero no negativo responde `400 CURSOR_INVALIDO`, y un
  límite fuera de rango responde `400 LIMITE_INVALIDO`.
- `siguienteCursor` es `string | null`; `total` cuenta todas las solicitudes que cumplen los
  filtros, no sólo la página. Un cursor más allá del final devuelve `solicitudes: []` con el
  `total` real.
- El listado sale del repositorio de despacho de M5 y sólo consulta `despacho.*`: no lee
  `conductores`, `viajes` ni ningún otro esquema. La reoferta sigue usando
  `POST /despacho/solicitudes/{id}/ofertas` y la cancelación
  `POST /despacho/solicitudes/{id}/cancelacion`.
- Es una lectura acotada (máximo 100 filas, con índices de orden, estado y ofertas) sin
  efectos externos, por lo que no exige `Idempotency-Key` y no se agrega un rate limit
  específico.

| Código | Descripción |
|---|---|
| `200` | Página de la cola de operación de solicitudes |
| `400` | `DATOS_INVALIDOS`, `CURSOR_INVALIDO`, `LIMITE_INVALIDO` |
| `401` | Token ausente, inválido o sesión revocada |
| `403` | `ROL_INSUFICIENTE` si el rol no es `operador` ni `administrador` |

Roles: `pasajero` ❌, `chofer` ❌, `operador` ✅, `administrador` ✅.

### Roles y permisos de M5

| Operación | Pasajero | Chofer | Operador | Administrador |
|---|---:|---:|---:|---:|
| `POST /despacho/estimaciones` | ✅ | ✅ | ✅ | ✅ |
| `POST /despacho/solicitudes` | ✅ | ❌ | ❌ | ❌ |
| `GET /despacho/solicitudes/me` | ✅ | ❌ | ❌ | ❌ |
| `POST /despacho/solicitudes/desde-reserva` | ❌ | ❌ | ✅ | ✅ |
| `GET /despacho/ofertas/me` | ❌ | ✅ | ❌ | ❌ |
| `POST /despacho/ofertas/{id}/respuesta` | ❌ | ✅ | ❌ | ❌ |
| `POST /despacho/solicitudes/{id}/cancelacion` | ✅ (propia) | ❌ | ✅ | ✅ |
| `GET /despacho/solicitudes/{id}` y `/eventos` | ✅ (propia) | ✅ (asignada) | ✅ | ✅ |
| `POST /despacho/solicitudes/{id}/ofertas` | ❌ | ❌ | ✅ | ✅ |
| `GET /despacho/clientes/{usuarioId}/solicitudes` | ❌ | ❌ | ✅ | ✅ |
| `GET /operador/solicitudes` | ❌ | ❌ | ✅ | ✅ |

El rol nunca alcanza por sí solo: la pertenencia al recurso se verifica siempre contra el
identificador del actor autenticado, nunca contra un dato del cuerpo o de la URL.

## Módulo M6: Viajes y ciclo de vida

M6 es propietario de los viajes y de su historial de transiciones (esquema `viajes`). Consume
a M5 por `obtenerAsignacion`, `completarSolicitud`, `cancelarSolicitudDesdeViaje` y
`reabrirSolicitud`, a M3 por `liberar` y `obtenerCapacidadVehiculo`, y a M7 por el puerto
`ServicioTarifas`, implementado por `crearServicioTarifas` sobre `tarifas.parametros`.

M6 es además quien implementa el puerto `ServicioViajes` que M2 y M3 ya consumían. Al entrar
en funcionamiento, tres operaciones que respondían `503` pasan a funcionar sin que M2 ni M3
cambien una línea: el historial de viajes del cliente (`GET /clientes/me/viajes`, RF-2.5), la
calificación del conductor (`POST /clientes/me/calificaciones`, RF-2.6) y la calificación del
cliente por parte del conductor (`POST /conductores/me/calificaciones`, RF-3.7).

Las decisiones de diseño están en el
[ADR 8](<adr/ADR 8_ Ciclo de vida del viaje y verificación de inicio.md>).

### Estados y transiciones

| Desde | Hacia | Quién | Condición |
|---|---|---|---|
| `asignado` | `arribado` | conductor asignado | — |
| `arribado` | `en_curso` | conductor asignado | código emitido por el cliente y válido, o token QR vigente |
| `en_curso` | `finalizado` | conductor asignado | distancia informada |
| `asignado`, `arribado` | `cancelado` | cliente, conductor u operador | motivo obligatorio |
| `en_curso` | `cancelado` | **sólo operador** | motivo obligatorio |

`finalizado` y `cancelado` son terminales. Dos decisiones que conviene tener presentes: el
arribo es obligatorio antes del inicio, y ni el cliente ni el conductor pueden cancelar un
viaje en curso. Cualquier transición desde un estado que no la admite responde
`409 TRANSICION_NO_PERMITIDA`.

La tabla vive como dato en `src/dominio/viajes/modelos.js` (`TRANSICIONES`); los casos de uso
no deciden, piden la transición y el modelo autoriza.

### Abrir el viaje

`POST /viajes`, el conductor asignado o la operación, admite `Idempotency-Key`:

```json
{ "solicitudId": "8f14e45f-ce9a-4c7b-9b1a-6a2f5d0e7c31" }
```

Responde `201 { "viaje", "reutilizado" }`. El viaje nace en `asignado`, con el origen, el
destino y la estimación tomados de la asignación de M5. Es idempotente respecto de
`solicitudId`, garantizado por índice único: dos llamadas simultáneas producen un solo viaje y
la segunda devuelve `reutilizado: true`.

M5 no notifica a M6 al asignar; es M6 quien lee la asignación. El motivo está en el ADR 8.

### Consultar el viaje

- `GET /viajes/{viajeId}`: el pasajero, el conductor asignado y la operación.
- `GET /viajes/me/activo`: el viaje activo del actor, resuelto por rol. Devuelve
  `{ "viaje": null }` si no tiene ninguno.
- `GET /viajes/{viajeId}/transiciones`: historial completo (RF-6.8), con
  `?desdeSecuencia=N` para traer sólo lo posterior.

El código de verificación **no aparece** en ninguna de estas respuestas, y el token QR
tampoco: ninguno se guarda en claro, así que no existe operación que los devuelva después de
su única entrega. Sí aparecen `codigoEmitido` e `inicioBloqueado`, que son estado del viaje y
no secretos.

### Arribo e inicio verificado

`POST /viajes/{viajeId}/arribo`, sólo el conductor asignado. Responde `200 { "viaje" }` con el
viaje en `arribado`.

El inicio tiene dos pasos y dos actores distintos:

1. `POST /viajes/{viajeId}/codigo-verificacion`, **sólo el pasajero**. Responde
   `201 { "viaje", "codigoVerificacion" }` con un código de seis dígitos.
2. `POST /viajes/{viajeId}/inicio`, **sólo el conductor asignado**, con exactamente una de las
   dos pruebas:
   - `{ "codigoVerificacion": "482913" }`, o
   - `{ "qrToken": "…43 caracteres base64url…" }`, el token QR opaco que el pasajero mostró
     al escanear (RF-8.3, ADR 13, decisión 2).

El código se guarda únicamente como hash SHA-256, de modo que la respuesta del paso 1 es la
única vez que existe en claro: no hay ninguna operación que permita volver a leerlo. Cada
emisión invalida la anterior y reinicia el contador de intentos, así que es el pasajero —y no
el conductor ni un operador— quien desbloquea un inicio bloqueado. Emitir el código es, en
los hechos, el consentimiento del pasajero para que el viaje arranque.

El token QR sigue la misma regla: M6 lo entrega en claro una única vez al pasajero (por el
puerto `ServicioViajes.emitirTokenQr`, que M8 expone como QR) y guarda sólo su hash en
`viajes.qr_tokens` con expiración. Es de un solo uso y no es el código de seis dígitos: su
entropía es mucho mayor. El consumo es atómico; el token no exige `codigoEmitido` ni suma
intentos del código, pero un inicio bloqueado sigue bloqueado también para el QR, hasta que
el pasajero emita un código nuevo. La emisión del QR no usa `Idempotency-Key`: la idempotencia
persiste el cuerpo de la respuesta y el token no puede repetirse.

Errores del inicio:

| Código | Estado | Cuándo |
|---|---:|---|
| `CODIGO_NO_EMITIDO` | 409 | El pasajero todavía no emitió ningún código (sólo con `codigoVerificacion`) |
| `CODIGO_VERIFICACION_INVALIDO` | 409 | Código incorrecto; el mensaje informa los intentos restantes |
| `QR_NO_VALIDO` | 400 | El token QR venció, ya fue usado o no existe |
| `INICIO_BLOQUEADO` | 409 | Se agotaron los intentos; el pasajero debe emitir uno nuevo |
| `TRANSICION_NO_PERMITIDA` | 409 | El viaje no está en `arribado` |

El límite de intentos es `VIAJES_INTENTOS_CODIGO_MAXIMOS` (5 por defecto). Sin él, el conductor
asignado podría iniciar el viaje por fuerza bruta sin que el pasajero esté presente. Cada
fallo queda registrado como `intento_fallido` en el historial.

### Finalización

`POST /viajes/{viajeId}/finalizacion`, sólo el conductor asignado:

```json
{ "distanciaMetros": 2450, "duracionSegundos": 600, "observaciones": "Sin novedades" }
```

`duracionSegundos` es opcional: si se omite, se calcula desde el inicio del viaje. Al finalizar,
el conductor queda `no_disponible` hasta volver a anunciarse, igual que al cancelar. La solicitud
de M5 pasa a `completada`, que es terminal y queda fuera de los índices parciales: el conductor
puede recibir otra solicitud apenas vuelva a anunciarse, sin cerrar la anterior a mano.

### Cancelaciones

Hay tres endpoints, uno por actor, porque las reglas difieren:

| Endpoint | Actor | Estados admitidos | Cargo | Solicitud de M5 |
|---|---|---|---|---|
| `POST /viajes/{id}/cancelacion-cliente` | pasajero dueño | `asignado`, `arribado` | según política | `cancelada` |
| `POST /viajes/{id}/cancelacion-conductor` | conductor asignado | `asignado`, `arribado` | nunca | vuelve a `buscando` |
| `POST /viajes/{id}/cancelacion-operador` | operador o administrador | los tres activos | nunca | `cancelada` |

Todas reciben `{ "motivo": "..." }` con al menos cinco caracteres y responden
`200 { "viaje", "solicitudReabierta" }`.

**Política de cargo (RF-6.6).** Corresponde cargo cuando el cliente cancela después de que el
conductor declaró el arribo, o después de `VIAJES_GRACIA_CANCELACION_MS` desde la creación del
viaje. No corresponde cuando cancela el conductor o un operador. M6 decide si corresponde; el
importe lo pide al puerto de tarifas y lo registra en `cargoCancelacion`:

```json
{ "aplica": true,
  "motivo": "El conductor ya había arribado al punto de retiro.",
  "importe": 605,
  "moneda": "ARS",
  "origen": "tarifas" }
```

El campo `origen` identifica el motor que calculó el importe: hoy siempre `tarifas`, porque lo
calcula M7 con la versión vigente de los parámetros. **El cargo de cancelación no genera una
orden ni un cobro en este corte**; las órdenes de `tarifas.ordenes` se emiten al finalizar el
viaje (ver M7). M6 sigue decidiendo si corresponde el cargo; M7 sólo pone el precio.

**Devolución al despacho (RF-6.7).** Cuando el conductor cancela antes de que el viaje comience,
M6 pide a M5 que reabra la solicitud: vuelve a `buscando`, se limpian el conductor y el
vehículo, se extiende la ventana de búsqueda y se emiten ofertas nuevas. El conductor que
canceló no vuelve a recibir oferta, porque M5 ya descarta a los que tuvieron una. La reapertura
queda en la bitácora de M5 como evento `solicitud_reabierta`.

En los demás cierres, M6 llama a `cancelarSolicitudDesdeViaje` (cancelación del cliente o de la
operación) o a `completarSolicitud` (finalización). Ambos cruces son secuenciales e idempotentes
por estado condicional, no una transacción distribuida: si la solicitud ya era terminal —por
ejemplo, por una cancelación concurrente hecha directamente en M5— el puerto devuelve `null` y
el viaje no falla. M6 ya liberó al conductor con `liberar`; los puertos de cierre de M5 no lo
vuelven a liberar.

### Viajes compartidos (variante C)

Un viaje nace con la capacidad del vehículo asignado, congelada en `capacidadPasajeros`
(ADR 9, decisión 2). Esa capacidad incluye al pasajero principal: un auto de cuatro plazas
admite hasta tres acompañantes. Los acompañantes no crean una solicitud nueva en M5; se
registran en `viajes.pasajeros` y quedan asociados al mismo viaje y conductor.

La cotización y la incorporación son sólo para usuarios con rol `pasajero`; el listado también
está disponible para los participantes y el personal autorizado:

| Endpoint | Efecto | Idempotencia |
|---|---|---|
| `POST /viajes/{viajeId}/pasajeros/cotizacion` | Cotiza desvío, demora y precio; no crea recursos | no la exige |
| `POST /viajes/{viajeId}/pasajeros` | Incorpora al acompañante y registra su precio | acepta `Idempotency-Key` |
| `GET /viajes/{viajeId}/pasajeros` | Lista al principal y a los acompañantes | — |

La cotización y la incorporación reciben el mismo cuerpo:

```json
{
  "origen": { "latitud": -34.6037, "longitud": -58.3816, "direccion": "Av. de Mayo 1370" },
  "destino": { "latitud": -34.5889, "longitud": -58.3930, "direccion": "Av. Córdoba 1200" }
}
```

La cotización responde `200 { "cotizacion" }` con `importe`, `moneda`, `origen`,
`reglaReparto`, `desvioMetros`, `demoraSegundos`, `cantidadPasajeros` y
`lugaresDisponibles`. La incorporación responde `201 { "pasajero" }`.

La compatibilidad se calcula con `ServicioMapas` sobre la ruta
`origen actual → nuevo origen → nuevo destino → destino actual`. El desvío es la diferencia de
distancia contra la ruta actual y la demora es la diferencia de duración estimada. Los límites
son `VIAJES_COMPARTIDO_DESVIO_MAXIMO_M` (2000 m) y `VIAJES_COMPARTIDO_DEMORA_MAXIMA_S`
(600 s). Sólo se admite incorporar con el viaje en `asignado` o `arribado`.

El precio lo calcula M7 con la versión vigente de `tarifas.parametros`: base más costo por
kilómetro y por minuto, dividido en partes iguales entre los pasajeros. La respuesta declara
`origen: "tarifas"` y la `reglaReparto`. La cotización muestra un importe por pasajero
redondeado al centavo; la tarifa final, que se calcula al cerrar el viaje, asigna el residuo al
último pasajero para que la suma sea exactamente el total. **El cobro es simulado y lo registra
M7 al finalizar**: hay orden y captura, pero no pasarela real ni movimiento de dinero.

Errores de la cotización y de la incorporación:

| Código | Estado | Cuándo |
|---|---:|---|
| `INCORPORACION_NO_PERMITIDA` | 409 | El viaje ya está en curso o es terminal |
| `RUTA_INCOMPATIBLE` | 409 | El desvío o la demora superan los máximos configurados |
| `VIAJE_SIN_CAPACIDAD` | 409 | Ya no queda ningún lugar, incluso por una carrera |
| `CLIENTE_CON_VIAJE_ACTIVO` | 409 | El cliente ya participa de otro viaje activo |
| `YA_ES_PASAJERO` | 409 | El cliente es el principal o ya es acompañante de este viaje |
| `MAPAS_NO_DISPONIBLE` | 409 | No hay adaptador de mapas configurado |

La incorporación es atómica: en PostgreSQL bloquea la fila del viaje con `SELECT ... FOR UPDATE`
y un índice único parcial impide que un cliente sea acompañante en dos viajes activos; la
verificación de dominio cubre además al pasajero principal. Quedan dos límites de concurrencia
documentados en el ADR 9, decisión 7: el precio se calcula antes del bloqueo y dos incorporaciones
simultáneas pueden conservar el reparto de su cotización aunque cambie el conteo final, y los
índices de viaje activo no cruzan las tablas `viajes.viajes` y `viajes.pasajeros`. Al finalizar
el viaje, los acompañantes pasan a `finalizado`; al cancelarlo, a `cancelado`. En ambos casos
dejan de ocupar el índice activo y quedan disponibles para otro viaje. El historial del cliente y
`GET /viajes/me/activo` incluyen los viajes en los que participó como acompañante, y tanto el
pasajero como el conductor pueden calificarse entre sí después de la finalización.

### Tiempo real: estado y posición del viaje

`GET /viajes/{viajeId}/eventos` es un flujo Server-Sent Events que lleva dos cosas al
pasajero: el estado del viaje y la posición del conductor. La secuencia al conectarse es:

1. Un evento `snapshot` con el estado actual del viaje y, en `posicionConductor`, la posición
   vigente del conductor (`null` si no reportó ninguna o si el viaje ya está cerrado).
2. Si el cliente envió `Last-Event-ID`, las transiciones posteriores a esa secuencia.
3. El flujo vivo: transiciones y eventos `conductor_posicion`.

**Hay dos clases de evento y no se comportan igual.** Las transiciones llevan como `id` su
número de secuencia en el historial, monótono por viaje, y se recuperan desde la base: no se
pierden aunque el proceso se reinicie entre la desconexión y la reconexión. Los eventos
`conductor_posicion` **no llevan `id`**: no son transiciones, no se persisten, no consumen
secuencia y no se reproducen al reconectar.

```
event: snapshot
data: {"id":"7b2f...","estado":"asignado","posicionConductor":{"latitud":-34.6037,"longitud":-58.3816,...},...}

id: 2
event: conductor_arribo
data: {"viajeId":"7b2f...","secuencia":2,"estadoAnterior":"asignado","estadoNuevo":"arribado",...}

event: conductor_posicion
data: {"viajeId":"7b2f...","conductorUsuarioId":"3f1a...","posicion":{"latitud":-34.6021,"longitud":-58.3799,"rumbo":45,...}}
```

#### Qué pasa si se corta la conexión

El contrato de reconexión es el siguiente, y vale para los dos tipos de dato:

1. El cliente reconecta enviando el `Last-Event-ID` de la última **transición** que vio.
2. Recibe un `snapshot` con el estado actual del viaje y la última posición conocida del
   conductor.
3. Recibe las transiciones que se perdió, en orden.
4. Se engancha al flujo vivo.

En ningún momento queda desincronizado y no necesita ninguna consulta extra. La asimetría es
deliberada: las transiciones se reproducen porque cada una importa —no se puede saltear un
`viaje_iniciado`—, y las posiciones no, porque un cliente que estuvo desconectado dos minutos
no quiere las sesenta posiciones que se perdió, quiere la actual. Por eso la posición se
recupera por el `snapshot` y sólo por ahí. El razonamiento completo está en el
[ADR 8](<adr/ADR 8_ Ciclo de vida del viaje y verificación de inicio.md>), decisión 5, junto
con la justificación de SSE frente a WebSocket.

#### Quién puede ver la posición

La autorización es la del viaje, no una nueva: la reciben el pasajero, los acompañantes de un
viaje compartido, el conductor y el personal, y sólo mientras el viaje esté activo. De un viaje
cerrado el `snapshot` informa `posicionConductor: null`.

`GET /ubicaciones/conductores/{usuarioId}` sigue restringido a `operador` y `administrador`: un
pasajero no puede consultar la posición de un conductor arbitrario, la recibe únicamente por el
flujo de su propio viaje.

Dos advertencias prácticas:

- La suscripción exige `Authorization: Bearer`, igual que el resto de la API. `EventSource` del
  navegador no puede enviar encabezados, así que un cliente web debe usar `fetch` con
  streaming. No se admite el token por query string, que quedaría en los logs de acceso.
- El bus de eventos es en proceso. Con varias instancias detrás de un balanceador, un
  suscriptor sólo recibe en vivo lo originado en su instancia; la recuperación por
  `Last-Event-ID` lo compensa. En TP2 se reemplaza por Redis o RabbitMQ.

### Panel de operación

`GET /operador/viajes` — roles `operador` y `administrador`. Es el listado que usa el panel de
operación para ver viajes activos y consultar los cerrados sin conocer UUIDs de antemano:

```text
GET /operador/viajes?estado=todos&conductorUsuarioId=uuid&clienteUsuarioId=uuid&limite=20&cursor=0
Authorization: Bearer <token-de-operador-o-administrador>
```

Respuesta `200`:

```json
{
  "viajes": [
    {
      "id": "uuid",
      "solicitudId": "uuid",
      "clienteUsuarioId": "uuid",
      "conductorUsuarioId": "uuid",
      "vehiculoId": "uuid",
      "estado": "en_curso",
      "origen": { "latitud": -34.6037, "longitud": -58.3816, "direccion": "Av. de Mayo 1370" },
      "destino": { "latitud": -34.5889, "longitud": -58.3930, "direccion": "Av. Córdoba 1200" },
      "estimacion": { "distanciaMetros": 3200, "duracionSegundos": 720 },
      "recorrido": null,
      "capacidadPasajeros": 4,
      "codigoEmitido": true,
      "inicioBloqueado": false,
      "creadoEn": "2026-11-20T10:00:00.000Z",
      "actualizadoEn": "2026-11-20T10:06:00.000Z",
      "arribadoEn": "2026-11-20T10:05:00.000Z",
      "iniciadoEn": "2026-11-20T10:06:00.000Z",
      "finalizadoEn": null,
      "canceladoEn": null,
      "canceladoPor": null,
      "motivoCancelacion": null,
      "cargoCancelacion": null
    }
  ],
  "siguienteCursor": "20",
  "total": 42
}
```

Reglas:

- Por defecto `estado=activo`, que agrupa `asignado`, `arribado` y `en_curso`. `finalizado` y
  `cancelado` filtran un solo estado, y `todos` no filtra por estado: un viaje cerrado nunca
  aparece en `activo`.
- El orden es `creadoEn DESC` con `id` como desempate estable.
- `conductorUsuarioId` filtra por el usuario conductor asignado. `clienteUsuarioId` incluye al
  pasajero principal **y** a los acompañantes registrados en `viajes.pasajeros`, la misma
  semántica que `GET /clientes/me/viajes`; por eso el ítem devuelto puede tener un
  `clienteUsuarioId` distinto del filtro cuando quien participa es un acompañante.
- `limite` es un entero entre 1 y 100 (por defecto 20). `cursor` es un desplazamiento en texto
  (`0`, `20`, `40`...); si no es un entero no negativo responde `400 CURSOR_INVALIDO`, y un
  límite fuera de rango responde `400 LIMITE_INVALIDO`.
- `siguienteCursor` es `string | null`; `total` cuenta todos los viajes que cumplen los
  filtros, no sólo la página. Un cursor más allá del final devuelve `viajes: []` con el
  `total` real.
- Cada ítem es exactamente la vista pública `Viaje.aPublico()` que devuelve
  `GET /viajes/{viajeId}`: no se crea una segunda proyección. `codigoEmitido` e
  `inicioBloqueado` son estado del viaje y ya eran públicos en el detalle; el hash del código
  de inicio nunca sale de la base. La respuesta no incluye emails, teléfonos ni nombres de las
  partes: la pantalla sólo necesita identificadores y estado.
- El listado sale del repositorio de viajes de M6 y sólo consulta el esquema `viajes`; no lee
  `despacho` ni ningún otro esquema. El detalle sigue usando `GET /viajes/{viajeId}` y la
  cancelación `POST /viajes/{id}/cancelacion-operador`.
- Es una lectura acotada (máximo 100 filas, con índice de orden y filtro) y no crea efectos
  externos, por lo que no exige `Idempotency-Key`. No se agrega un rate limit específico por el
  mismo motivo que en las colas administrativas.

| Código | Descripción |
|---|---|
| `200` | Página del panel de operación |
| `400` | `DATOS_INVALIDOS`, `CURSOR_INVALIDO`, `LIMITE_INVALIDO` |
| `401` | Token ausente, inválido o sesión revocada |
| `403` | `ROL_INSUFICIENTE` si el rol no es `operador` ni `administrador` |

Roles: `pasajero` ❌, `chofer` ❌, `operador` ✅, `administrador` ✅.

### Roles y permisos de M6

| Operación | Pasajero | Chofer | Operador | Administrador |
|---|---:|---:|---:|---:|
| `POST /viajes` | ❌ | ✅ (asignado) | ✅ | ✅ |
| `GET /viajes/me/activo` | ✅ | ✅ | — | — |
| `GET /viajes/{id}` y `/transiciones` y `/eventos` | ✅ (propio) | ✅ (asignado) | ✅ | ✅ |
| `POST /viajes/{id}/codigo-verificacion` | ✅ (propio) | ❌ | ❌ | ❌ |
| `POST /viajes/{id}/arribo`, `/inicio`, `/finalizacion` | ❌ | ✅ (asignado) | ❌ | ❌ |
| `POST /viajes/{id}/cancelacion-cliente` | ✅ (propio) | ❌ | ❌ | ❌ |
| `POST /viajes/{id}/cancelacion-conductor` | ❌ | ✅ (asignado) | ❌ | ❌ |
| `POST /viajes/{id}/cancelacion-operador` | ❌ | ❌ | ✅ | ✅ |
| `GET /operador/viajes` | ❌ | ❌ | ✅ | ✅ |

El rol nunca alcanza por sí solo: la pertenencia al viaje se verifica contra el identificador
del actor autenticado, nunca contra un dato del cuerpo o de la URL.

### Probar el flujo completo

`npm run demo` recorre todo el recorrido contra un servidor en ejecución y narra cada paso,
incluida la asignación única, el rechazo de un código incorrecto y el flujo SSE en vivo:

```bash
npm run demo
node scripts/demo.mjs --carrera 10    # diez conductores compiten por la misma solicitud
node scripts/demo.mjs --url http://127.0.0.1:3000
```

Necesita los usuarios de la semilla (`npm run seed`); si falta el administrador, el script lo
dice y explica qué correr.

## Módulo M7: Tarifas

M7 es propietario del esquema `tarifas`: parámetros versionados, cotizaciones con vencimiento,
medios de pago **simulados**, órdenes de cobro de los viajes y las cancelaciones, reintegros,
su historial de operaciones y las **liquidaciones al conductor** (RF-7.8). El pago, el reintegro
y el pago de una liquidación son **simulados**: no hay pasarela real ni llamada de red, y
ninguna operación mueve dinero de verdad.

El importe de `cargoCancelacion` que ya devuelve M6 se calcula con estos mismos parámetros, y
la tarifa final de cada viaje genera **una orden por pagador**. Una cancelación fuera de la
ventana de gracia genera una orden `tipo: cancelacion`, sin conductor. El pago se puede
reintentar desde `POST /tarifas/me/ordenes/{ordenId}/pago`; un rechazo no es terminal. Los
reintegros se registran desde `POST /admin/tarifas/ordenes/{ordenId}/reintegros` y el personal
puede consultar el historial completo con `GET /admin/tarifas/ordenes`. Las liquidaciones al
conductor se dan de alta y se pagan de forma simulada desde `/admin/tarifas/liquidaciones`; el
conductor consulta las propias con `GET /tarifas/me/liquidaciones` y el detalle con
`GET /tarifas/liquidaciones/{liquidacionId}`.

Los medios de pago existen para RF-7.2: el pasajero registra un token opaco de una pasarela
simulada, el sistema guarda sólo la marca y los últimos cuatro dígitos. **No hay llamada a una
pasarela real**, no se acepta PAN ni CVV y el token nunca se devuelve ni se registra en logs.

Las decisiones de diseño están en el
[ADR 11](<adr/ADR 11_ Tarifas, cobros y liquidaciones.md>).

### `POST /tarifas/cotizaciones`

Sólo rol `pasajero`. Estima distancia y duración con `ServicioMapas` y aplica la versión vigente
de `tarifas.parametros`. Acepta `Idempotency-Key` con alcance por pasajero.

```json
{
  "origen": { "latitud": -34.6037, "longitud": -58.3816, "direccion": "Av. de Mayo 1370" },
  "destino": { "latitud": -34.5889, "longitud": -58.3930, "direccion": "Av. Córdoba 1200" },
  "tipoVehiculo": "auto",
  "plazas": 1,
  "accesible": false
}
```

`direccion`, `tipoVehiculo`, `plazas` y `accesible` son opcionales. `plazas` va de 1 a 6 y una
moto admite una sola. `origen` y `destino` deben ser distintos. El dueño de la cotización se toma
del token, nunca de un identificador del cuerpo.

Respuesta `201`:

```json
{
  "cotizacion": {
    "id": "uuid",
    "origen": { "latitud": -34.6037, "longitud": -58.3816, "direccion": "Av. de Mayo 1370" },
    "destino": { "latitud": -34.5889, "longitud": -58.393, "direccion": "Av. Córdoba 1200" },
    "tipoVehiculo": "auto",
    "plazas": 1,
    "accesible": false,
    "distanciaMetros": 1500,
    "duracionSegundos": 300,
    "importe": 1500,
    "moneda": "ARS",
    "desglose": {
      "base": 800,
      "porKm": 300,
      "porMinuto": 50,
      "porDistancia": 450,
      "porTiempo": 250,
      "subtotal": 1500,
      "minimo": 800,
      "total": 1500,
      "kilometros": 1.5,
      "minutos": 5,
      "versionParametros": 1
    },
    "reglaReparto": "partes_iguales",
    "versionParametros": 1,
    "expiraEn": "2026-11-21T12:10:00.000Z",
    "creadoEn": "2026-11-21T12:00:00.000Z"
  }
}
```

Reglas:

- Fórmula: `total = max(base, base + round(porKm * km) + round(porMinuto * min))`. La base es
  además el mínimo, y cada término se redondea una sola vez al centavo. Internamente los importes
  viven en centavos enteros; la API los publica con dos decimales.
- `versionParametros` identifica la versión que produjo el precio y `desglose.versionParametros`
  la repite. `expiraEn` es `creadoEn + TARIFAS_COTIZACION_TTL_MS` (600 000 ms por omisión).
- La cotización es una **estimación persistida**, no una reserva ni un cobro: no bloquea un
  conductor y no genera una orden de pago.
- Con la misma `Idempotency-Key` y el mismo cuerpo se devuelve la cotización original con
  `idempotent-replayed: true` y no se crea otra. Otro cuerpo con la misma clave responde
  `409 CLAVE_IDEMPOTENCIA_REUTILIZADA`.
- `503 TARIFA_NO_DISPONIBLE` si no hay parámetros vigentes o `ServicioMapas` no devuelve una ruta
  válida.
- `400 DATOS_INVALIDOS` para cuerpos mal formados (incluidos campos desconocidos y claves de
  contaminación de prototipo) y `400 DATO_TARIFA_INVALIDO` cuando la regla de negocio falla, por
  ejemplo origen igual a destino o una moto con dos plazas.

| Código | Descripción |
|---|---|
| `201` | Cotización calculada y persistida |
| `400` | `DATOS_INVALIDOS`, `DATO_TARIFA_INVALIDO`, `CLAVE_IDEMPOTENCIA_INVALIDA` |
| `401` | Token ausente, inválido o sesión revocada |
| `403` | `ROL_INSUFICIENTE` si el rol no es `pasajero` |
| `409` | `CLAVE_IDEMPOTENCIA_REUTILIZADA`, `OPERACION_EN_PROCESO` |
| `503` | `TARIFA_NO_DISPONIBLE` |

### `GET /tarifas/cotizaciones/:cotizacionId`

Sólo rol `pasajero` y sólo el dueño. Agrega `expirada`, calculado con el reloj del servidor: una
cotización vencida se sigue devolviendo, no se borra. La respuesta no incluye `usuarioId` ni
identificadores internos de los parámetros.

| Código | Descripción |
|---|---|
| `200` | `{ "cotizacion": { ..., "expirada": false } }` |
| `400` | `DATOS_INVALIDOS` si `cotizacionId` no es un UUID |
| `401` | Token ausente, inválido o sesión revocada |
| `403` | `COTIZACION_AJENA` si pertenece a otro usuario; `ROL_INSUFICIENTE` para otros roles |
| `404` | `COTIZACION_NO_ENCONTRADA` |

Es una lectura: no usa `Idempotency-Key`.

### `GET /tarifas/me/metodos-pago`

Sólo rol `pasajero`. Devuelve únicamente los métodos activos del actor, ordenados por
`creadoEn DESC, id DESC`. La respuesta nunca incluye `token`, `usuarioId`, PAN ni CVV.

```json
{
  "metodos": [
    {
      "id": "uuid",
      "tipo": "tarjeta_simulada",
      "marca": "visa",
      "ultimos4": "4242",
      "alias": "Personal",
      "predeterminado": true,
      "estado": "activo",
      "creadoEn": "2026-11-21T12:00:00.000Z",
      "actualizadoEn": "2026-11-21T12:00:00.000Z"
    }
  ]
}
```

### `POST /tarifas/me/metodos-pago`

Sólo rol `pasajero`. Acepta `Idempotency-Key` con alcance por pasajero.

```json
{ "token": "tok_visa_4242", "alias": "Personal" }
```

- `token` es opaco y debe existir en el **tokenizador simulado**: `tok_visa_4242`,
  `tok_mastercard_5555` o `tok_rechazo_0000`. Cualquier otro token responde
  `400 METODO_PAGO_INVALIDO`. El token de rechazo es un método válido: los cobros con él se
  rechazan con `402 PAGO_RECHAZADO` y la orden queda `pendiente` para reintentar con otro
  método.
- `alias` es opcional, se recorta y admite hasta 50 caracteres. No se acepta PAN, CVV,
  vencimiento ni titular: cualquier campo desconocido responde `400 DATOS_INVALIDOS`.
- El primer método activo del pasajero queda `predeterminado: true` automáticamente; los
  siguientes, `false`. El tope es de 10 métodos activos.
- El token original no se guarda, no se devuelve y no se registra en logs. Lo único persistido
  es una referencia tokenizada no sensible (`sim-visa-4242`) junto con la marca y `ultimos4`.

Respuesta `201`:

```json
{
  "metodo": {
    "id": "uuid",
    "tipo": "tarjeta_simulada",
    "marca": "visa",
    "ultimos4": "4242",
    "alias": "Personal",
    "predeterminado": true,
    "estado": "activo",
    "creadoEn": "2026-11-21T12:00:00.000Z",
    "actualizadoEn": "2026-11-21T12:00:00.000Z"
  }
}
```

Con la misma `Idempotency-Key` y el mismo cuerpo se devuelve el método original con
`idempotent-replayed: true` y no se crea otro. Otro cuerpo con la misma clave responde
`409 CLAVE_IDEMPOTENCIA_REUTILIZADA`.

| Código | Descripción |
|---|---|
| `201` | Método registrado |
| `400` | `DATOS_INVALIDOS`, `METODO_PAGO_INVALIDO`, `CLAVE_IDEMPOTENCIA_INVALIDA` |
| `401` | Token ausente, inválido o sesión revocada |
| `403` | `ROL_INSUFICIENTE` si el rol no es `pasajero` |
| `409` | `LIMITE_METODOS_ALCANZADO`, `CLAVE_IDEMPOTENCIA_REUTILIZADA`, `OPERACION_EN_PROCESO` |

### `PATCH /tarifas/me/metodos-pago/:metodoId`

Sólo el dueño y sólo rol `pasajero`. Exige al menos `alias` o `predeterminado`.

```json
{ "alias": "Trabajo", "predeterminado": true }
```

- Marcar `predeterminado: true` desmarca el anterior en la misma transacción: nunca quedan dos
  predeterminados activos. Enviar `false` sobre el predeterminado actual es válido y deja al
  pasajero sin predeterminado.
- `alias` se recorta y admite entre 1 y 50 caracteres.
- Un método de otro usuario responde `403 METODO_PAGO_AJENO`; uno inexistente o eliminado,
  `404 METODO_PAGO_NO_ENCONTRADO`.
- No usa `Idempotency-Key`: repetir el mismo cambio no duplica nada.

Responde `200 { "metodo": { ... } }` con el método actualizado. No expone token ni `usuarioId`.

### `DELETE /tarifas/me/metodos-pago/:metodoId`

Sólo el dueño y sólo rol `pasajero`. Responde `204` sin cuerpo. El borrado es **lógico**: la
fila queda con `estado: "eliminado"` y `predeterminado: false`, de modo que una orden futura
pueda conservar la referencia por identificador. El método desaparece del listado.

Un método de otro usuario responde `403 METODO_PAGO_AJENO`; uno inexistente o ya eliminado,
`404 METODO_PAGO_NO_ENCONTRADO`. No usa `Idempotency-Key`; repetir el borrado no es exitoso
porque el recurso ya no está activo.

### `GET /tarifas/viajes/:viajeId`

Roles `pasajero`, `chofer`, `operador` y `administrador`. Devuelve las órdenes de cobro del
viaje y un resumen `tarifa` derivado de ellas. La autorización es por recurso: la leen el
pagador, el conductor del viaje y el personal de operación.

```json
{
  "viajeId": "uuid-del-viaje",
  "tarifa": {
    "importe": 2035,
    "moneda": "ARS",
    "reglaReparto": "partes_iguales",
    "versionParametros": 1,
    "cantidadPasajeros": 1
  },
  "ordenes": [
    {
      "id": "uuid-de-la-orden",
      "viajeId": "uuid-del-viaje",
      "reservaId": null,
      "usuarioId": "uuid-del-pagador",
      "conductorUsuarioId": "uuid-del-chofer",
      "tipo": "viaje",
      "estado": "pendiente",
      "importe": 2035,
      "moneda": "ARS",
      "comision": null,
      "neto": null,
      "metodoPagoId": null,
      "reglaReparto": "partes_iguales",
      "motivoEstado": "SIN_METODO_PAGO",
      "capturadoEn": null,
      "reintegrado": 0,
      "creadoEn": "2026-11-21T12:05:00.000Z",
      "actualizadoEn": "2026-11-21T12:05:00.000Z"
    }
  ]
}
```

Reglas:

- `tarifa.importe` es la **suma de las partes** de las órdenes, en unidades monetarias con dos
  decimales. `versionParametros` sale del detalle interno de la primera orden y
  `cantidadPasajeros` es la cantidad de órdenes (una por pagador, ADR 11).
- `comision` y `neto` se completan recién al capturar y suman exactamente `importe`. Una orden
  `pendiente` explica su último intento en `motivoEstado`: `SIN_METODO_PAGO`,
  `PAGO_RECHAZADO` o `CAPTURA_NO_DISPONIBLE`.
- Un **viaje sin órdenes** responde `404 ORDEN_NO_ENCONTRADA` al pagador y al chofer, para no
  revelar la existencia de viajes ajenos. El **personal** recibe `200 { viajeId, ordenes: [] }`
  y la clave `tarifa` se omite: no hay importe que resumir.
- Un viaje con órdenes consultado por un usuario que no es parte ni personal responde
  `403 ORDEN_AJENA`.
- No se publica `detalle` (auditoría interna con desglose y versión de parámetros), ni tokens,
  PAN, CVV ni datos del método de pago. Es una lectura: no usa `Idempotency-Key`.

| Código | Descripción |
|---|---|
| `200` | Órdenes del viaje con su resumen `tarifa` |
| `400` | `DATOS_INVALIDOS` si `viajeId` no es un UUID |
| `401` | Token ausente, inválido o sesión revocada |
| `403` | `ORDEN_AJENA` si el viaje tiene órdenes de otro usuario |
| `404` | `ORDEN_NO_ENCONTRADA` si el viaje no tiene órdenes y el actor no es personal |

### `GET /tarifas/me/pagos?limite=20&cursor=...`

Sólo rol `pasajero`, y siempre el historial **propio**: el pagador se toma del token, nunca de un
identificador del cliente. Devuelve las órdenes del pasajero en orden `creadoEn DESC, id DESC`,
con paginación por cursor-desplazamiento.

```json
{
  "ordenes": [
    {
      "id": "uuid-de-la-orden",
      "viajeId": "uuid-del-viaje",
      "usuarioId": "uuid-del-pagador",
      "estado": "capturada",
      "importe": 2035,
      "moneda": "ARS",
      "comision": 407,
      "neto": 1628,
      "metodoPagoId": "uuid-del-metodo",
      "motivoEstado": null,
      "capturadoEn": "2026-11-21T12:10:00.000Z",
      "reintegrado": 0,
      "creadoEn": "2026-11-21T12:05:00.000Z",
      "actualizadoEn": "2026-11-21T12:10:00.000Z"
    }
  ],
  "siguienteCursor": null,
  "total": 1
}
```

Reglas:

- `limite` va de **1 a 100** y por omisión es 20. `cursor` es el desplazamiento que devolvió
  `siguienteCursor` en la página anterior; `null` significa que no hay más páginas.
- `total` cuenta todas las órdenes del pasajero, no sólo la página.
- El historial lista órdenes y su estado (incluido `reintegrado`) y cubre el alcance enumerado
  para RF-7.7. Las liquidaciones al conductor se consultan por sus propios endpoints
  (`GET /tarifas/me/liquidaciones`). Es una lectura: no usa `Idempotency-Key`.

| Código | Descripción |
|---|---|
| `200` | Página del historial del pasajero |
| `400` | `LIMITE_INVALIDO`, `CURSOR_INVALIDO` o `DATOS_INVALIDOS` (campos desconocidos) |
| `401` | Token ausente, inválido o sesión revocada |
| `403` | `ROL_INSUFICIENTE` si el rol no es `pasajero` |

### `GET /tarifas/ordenes/:ordenId`

Roles `pasajero`, `chofer`, `operador` y `administrador`. Devuelve la orden y su historial de
operaciones. La leen el pagador, el conductor del viaje y el personal de operación.

```json
{
  "orden": {
    "id": "uuid-de-la-orden",
    "viajeId": "uuid-del-viaje",
    "reservaId": null,
    "usuarioId": "uuid-del-pagador",
    "conductorUsuarioId": "uuid-del-chofer",
    "tipo": "viaje",
    "estado": "capturada",
    "importe": 2035,
    "moneda": "ARS",
    "comision": 407,
    "neto": 1628,
    "metodoPagoId": "uuid-del-metodo",
    "reglaReparto": "partes_iguales",
    "motivoEstado": null,
    "capturadoEn": "2026-11-21T12:10:00.000Z",
    "reintegrado": 0,
    "creadoEn": "2026-11-21T12:05:00.000Z",
    "actualizadoEn": "2026-11-21T12:10:00.000Z"
  },
  "operaciones": [
    {
      "id": "uuid-de-la-operacion",
      "ordenId": "uuid-de-la-orden",
      "tipo": "autorizacion",
      "estado": "aprobada",
      "importe": 2035,
      "moneda": "ARS",
      "referencia": "sim-aut-uuid-de-la-orden",
      "ocurridoEn": "2026-11-21T12:09:59.000Z"
    },
    {
      "id": "uuid-de-la-operacion",
      "ordenId": "uuid-de-la-orden",
      "tipo": "captura",
      "estado": "capturada",
      "importe": 2035,
      "moneda": "ARS",
      "referencia": "sim-cap-uuid-de-la-orden",
      "ocurridoEn": "2026-11-21T12:10:00.000Z"
    }
  ]
}
```

Reglas:

- `operaciones` es el historial **inmutable** en orden `ocurridoEn ASC`. Los tipos son
  `autorizacion`, `captura`, `rechazo` y `reintegro`. La `referencia` es el identificador
  determinista de la pasarela simulada (`sim-aut-…`, `sim-cap-…`, `sim-rechazo-…`) o
  `sim-ref-<uuid>` para un reintegro, nunca un token ni un PAN. Un reintegro **no** implica una
  devolución bancaria real.
- No se publican `datos` ni `actorUsuarioId` de las operaciones, ni el `detalle` de la orden.
- Una orden ajena responde `403 ORDEN_AJENA`; una inexistente, `404 ORDEN_NO_ENCONTRADA`. Es una
  lectura: no usa `Idempotency-Key`.

| Código | Descripción |
|---|---|
| `200` | Orden con su historial de operaciones |
| `400` | `DATOS_INVALIDOS` si `ordenId` no es un UUID |
| `401` | Token ausente, inválido o sesión revocada |
| `403` | `ORDEN_AJENA` si la orden pertenece a otro usuario |
| `404` | `ORDEN_NO_ENCONTRADA` |

### `POST /tarifas/me/ordenes/:ordenId/pago`

Sólo el **pagador** de la orden y sólo rol `pasajero`. Paga o reintenta el cobro de una orden
pendiente contra la pasarela **simulada**. Acepta `Idempotency-Key` con alcance por pasajero y
orden.

```json
{ "metodoPagoId": "uuid-del-metodo" }
```

El cuerpo es opcional: si se omite `metodoPagoId` se usa el método predeterminado activo del
pasajero. El método tiene que ser del propio actor. No se acepta `usuarioId`, PAN, CVV, token ni
vencimiento: los campos desconocidos responden `400 DATOS_INVALIDOS`.

Respuesta `200`:

```json
{
  "orden": {
    "id": "uuid-de-la-orden",
    "viajeId": "uuid-del-viaje",
    "usuarioId": "uuid-del-pagador",
    "estado": "capturada",
    "importe": 2035,
    "moneda": "ARS",
    "comision": 407,
    "neto": 1628,
    "metodoPagoId": "uuid-del-metodo",
    "motivoEstado": null,
    "capturadoEn": "2026-11-21T12:10:00.000Z",
    "reintegrado": 0
  }
}
```

Reglas:

- **Un rechazo no es terminal.** Responde `402 PAGO_RECHAZADO` y deja la orden `pendiente` con
  `motivoEstado: "PAGO_RECHAZADO"`; el pasajero puede reintentar con otro método. El método
  `tok_rechazo_0000` siempre rechaza y no se memoriza.
- Si la autorización existió pero la captura no se completó, responde `502 PAGO_NO_CAPTURADO` y
  la orden queda `autorizada` con `motivoEstado: "CAPTURA_NO_DISPONIBLE"` para conciliar. La
  pasarela simulada no recorre este camino en el flujo normal.
- Sin método predeterminado responde `409 SIN_METODO_PAGO`; no se inventa un método.
- Si la orden ya está `capturada`, se devuelve sin cambios: repetir el cobro no duplica el
  movimiento. Una orden en otro estado no pagable responde `409 ORDEN_NO_PAGABLE`.
- Con la misma `Idempotency-Key` y el mismo cuerpo se devuelve la respuesta guardada con
  `idempotent-replayed: true` y no se captura dos veces. Un error **no consume la clave**: el
  pago puede reintentarse. Un cuerpo distinto con la misma clave responde
  `409 CLAVE_IDEMPOTENCIA_REUTILIZADA`.
- No se publican tokens, PAN, CVV ni el `detalle` interno de la orden.

| Código | Descripción |
|---|---|
| `200` | Orden capturada (o ya capturada si se repitió el cobro) |
| `400` | `DATOS_INVALIDOS`, `CLAVE_IDEMPOTENCIA_INVALIDA` |
| `401` | Token ausente, inválido o sesión revocada |
| `402` | `PAGO_RECHAZADO`; la orden sigue `pendiente` |
| `403` | `ROL_INSUFICIENTE`, `ORDEN_AJENA`, `METODO_PAGO_AJENO` |
| `404` | `ORDEN_NO_ENCONTRADA`, `METODO_PAGO_NO_ENCONTRADO` |
| `409` | `SIN_METODO_PAGO`, `ORDEN_NO_PAGABLE`, `CLAVE_IDEMPOTENCIA_REUTILIZADA`, `OPERACION_EN_PROCESO` |
| `502` | `PAGO_NO_CAPTURADO`; la orden queda `autorizada` |

### `GET /admin/tarifas/parametros`

Sólo rol `administrador`. Devuelve la versión vigente (`vigenteHasta: null`), con los importes en
unidades monetarias y `version`. Si no hay ninguna versión activa responde
`503 TARIFA_NO_DISPONIBLE`.

```json
{
  "parametros": {
    "id": "uuid",
    "version": 1,
    "vigenteDesde": "2026-11-21T12:00:00.000Z",
    "vigenteHasta": null,
    "moneda": "ARS",
    "comisionPct": 20,
    "cargoCancelacion": { "base": 500, "porKm": 50, "maximo": 3000 },
    "viaje": { "base": 800, "minimo": 800, "porKm": 300, "porMinuto": 50 },
    "creadoEn": "2026-11-21T12:00:00.000Z",
    "creadoPor": null
  }
}
```

Es una lectura: no usa `Idempotency-Key`.

### `PUT /admin/tarifas/parametros`

Sólo rol `administrador`. Acepta `Idempotency-Key` con alcance por administrador.

```json
{
  "moneda": "ARS",
  "viaje": { "base": 800, "porKm": 300, "porMinuto": 50 },
  "cargoCancelacion": { "base": 500, "porKm": 50, "maximo": 3000 },
  "comisionPct": 20
}
```

- `moneda` debe ser un código ISO de tres letras **mayúsculas** (`^[A-Z]{3}$`); `usd` se rechaza.
- `viaje.base`, `viaje.porKm`, `viaje.porMinuto`, `cargoCancelacion.base` y
  `cargoCancelacion.porKm` son no negativos. `cargoCancelacion.maximo` debe ser mayor que cero
  porque es un tope.
- `comisionPct` es opcional, entre 0 y 100; por omisión 20.
- Los importes se envían con decimales y se persisten en centavos enteros.

Responde `200 { "parametros" }` con la **versión nueva**. La versión anterior se cierra
(`vigenteHasta`) y se inserta la siguiente con `version + 1` en la misma transacción; el índice
único parcial impide que existan dos versiones activas. Un reintento con la misma clave y el
mismo cuerpo devuelve la respuesta guardada (`idempotent-replayed: true`) y no crea una segunda
versión. Las cotizaciones posteriores usan la versión nueva; las ya creadas conservan la suya.

| Código | Descripción |
|---|---|
| `200` | Versión nueva de los parámetros |
| `400` | `DATOS_INVALIDOS`, `CLAVE_IDEMPOTENCIA_INVALIDA` |
| `401` | Token ausente, inválido o sesión revocada |
| `403` | `ROL_INSUFICIENTE` si el rol no es `administrador` |
| `409` | `CLAVE_IDEMPOTENCIA_REUTILIZADA`, `OPERACION_EN_PROCESO`, `PARAMETROS_TARIFA_EN_CONFLICTO` |

### `GET /admin/tarifas/ordenes`

Roles `operador` y `administrador`. Devuelve el **historial financiero administrativo**: todas
las órdenes del esquema `tarifas`, incluidas las de tipo `viaje` y `cancelacion`. Es una lectura
y no usa `Idempotency-Key`.

Parámetros de consulta, todos opcionales:

| Parámetro | Regla |
|---|---|
| `estado` | `pendiente`, `autorizada`, `capturada`, `reintegrada_parcial`, `reintegrada_total` o `cancelada` |
| `tipo` | `viaje` o `cancelacion` |
| `usuarioId` | UUID del pagador |
| `viajeId` | UUID del viaje |
| `desde` / `hasta` | Días ISO `AAAA-MM-DD`; ventana inclusiva en UTC (`desde` desde el inicio del día, `hasta` hasta el inicio del día siguiente) |
| `limite` | Entero de 1 a 100; por omisión 20 |
| `cursor` | Desplazamiento devuelto como `siguienteCursor` |

```json
{
  "ordenes": [
    {
      "id": "uuid-de-la-orden",
      "viajeId": "uuid-del-viaje",
      "reservaId": null,
      "usuarioId": "uuid-del-pagador",
      "conductorUsuarioId": null,
      "tipo": "cancelacion",
      "estado": "reintegrada_parcial",
      "importe": 800,
      "moneda": "ARS",
      "comision": 160,
      "neto": 640,
      "metodoPagoId": "uuid-del-metodo",
      "reglaReparto": "partes_iguales",
      "motivoEstado": null,
      "capturadoEn": "2026-11-21T12:10:00.000Z",
      "reintegrado": 200,
      "creadoEn": "2026-11-21T12:05:00.000Z",
      "actualizadoEn": "2026-11-21T12:20:00.000Z"
    }
  ],
  "siguienteCursor": null,
  "total": 1
}
```

Reglas:

- Orden `creadoEn DESC, id DESC`; `total` cuenta todas las coincidencias, no sólo la página.
- Una orden `cancelacion` no tiene conductor (`conductorUsuarioId: null`) y no genera
  liquidación. `reintegrado` es el acumulado devuelto.
- No se publican `detalle`, tokens, PAN, CVV ni `actorUsuarioId`. Las liquidaciones al conductor
  (RF-7.8) no forman parte de este historial de órdenes: se consultan en
  `/admin/tarifas/liquidaciones`.

| Código | Descripción |
|---|---|
| `200` | Página del historial administrativo |
| `400` | `DATOS_INVALIDOS`, `LIMITE_INVALIDO`, `CURSOR_INVALIDO` o filtros mal formados |
| `401` | Token ausente, inválido o sesión revocada |
| `403` | `ROL_INSUFICIENTE` si el rol no es `operador` ni `administrador` |

### `POST /admin/tarifas/ordenes/:ordenId/reintegros`

Roles `operador` y `administrador`. Registra un **reintegro total o parcial** de una orden
capturada. Acepta `Idempotency-Key` con alcance `tarifas.reintegro:{actorId}:{ordenId}`.

```json
{
  "importe": 10,
  "motivo": "Devolución parcial por demora."
}
```

- El importe debe ser positivo y no superar el saldo reintegrable
  (`importe - reintegrado`). Un exceso responde `409 REINTEGRO_INVALIDO`.
- Sólo una orden `capturada` o `reintegrada_parcial` admite reintegro. Una orden `pendiente`,
  `autorizada`, `cancelada` o `reintegrada_total` responde `409 ORDEN_NO_REINTEGRABLE`.
- Un reintegro parcial deja `reintegrada_parcial`; el que agota el saldo, `reintegrada_total`.
  El acumulado se publica en `reintegrado`.
- El dominio genera la referencia `sim-ref-<uuid>` y registra una operación `reintegro` en el
  historial. **No hay pasarela real ni devolución bancaria**; el motivo queda en los metadatos
  internos y no se publica.
- Con la misma `Idempotency-Key` y el mismo cuerpo se devuelve la respuesta guardada con
  `idempotent-replayed: true` y no se registra un segundo reintegro. Un cuerpo distinto con la
  misma clave responde `409 CLAVE_IDEMPOTENCIA_REUTILIZADA`; un error libera la clave.
- No se aceptan `actorUsuarioId`, `ordenId`, `usuarioId`, PAN, CVV ni token en el cuerpo. La
  orden sale de la URL y el actor del token. La respuesta no incluye `datos` ni
  `actorUsuarioId`.

Respuesta `201`:

```json
{
  "orden": {
    "id": "uuid-de-la-orden",
    "viajeId": "uuid-del-viaje",
    "reservaId": null,
    "usuarioId": "uuid-del-pagador",
    "conductorUsuarioId": "uuid-del-chofer",
    "tipo": "viaje",
    "estado": "reintegrada_parcial",
    "importe": 2035,
    "moneda": "ARS",
    "comision": 407,
    "neto": 1628,
    "metodoPagoId": "uuid-del-metodo",
    "reglaReparto": "partes_iguales",
    "motivoEstado": null,
    "capturadoEn": "2026-11-21T12:10:00.000Z",
    "reintegrado": 10,
    "creadoEn": "2026-11-21T12:05:00.000Z",
    "actualizadoEn": "2026-11-21T12:20:00.000Z"
  },
  "operacion": {
    "id": "uuid-de-la-operacion",
    "ordenId": "uuid-de-la-orden",
    "tipo": "reintegro",
    "estado": "reintegrada",
    "importe": 10,
    "moneda": "ARS",
    "referencia": "sim-ref-uuid-de-la-operacion",
    "ocurridoEn": "2026-11-21T12:20:00.000Z"
  }
}
```

| Código | Descripción |
|---|---|
| `201` | Reintegro registrado y orden actualizada |
| `400` | `DATOS_INVALIDOS`, `DATO_TARIFA_INVALIDO`, `CLAVE_IDEMPOTENCIA_INVALIDA` |
| `401` | Token ausente, inválido o sesión revocada |
| `403` | `ROL_INSUFICIENTE` si el rol no es `operador` ni `administrador` |
| `404` | `ORDEN_NO_ENCONTRADA` |
| `409` | `ORDEN_NO_REINTEGRABLE`, `REINTEGRO_INVALIDO`, `CLAVE_IDEMPOTENCIA_REUTILIZADA`, `OPERACION_EN_PROCESO` |

### `GET /tarifas/me/liquidaciones?limite=20&cursor=...`

Sólo rol `chofer`, y siempre las liquidaciones **propias**: el conductor se toma del token,
nunca de la query. Devuelve el historial en orden `desde DESC, creadoEn DESC, id DESC` con
paginación por cursor-desplazamiento.

```json
{
  "liquidaciones": [
    {
      "id": "uuid-de-la-liquidacion",
      "conductorUsuarioId": "uuid-del-chofer",
      "desde": "2026-11-21",
      "hasta": "2026-11-21",
      "estado": "pendiente",
      "moneda": "ARS",
      "totalBruto": 2035,
      "comision": 407,
      "totalNeto": 1628,
      "cantidadOrdenes": 1,
      "referencia": null,
      "creadoPor": "uuid-del-operador",
      "creadoEn": "2026-11-21T12:20:00.000Z",
      "actualizadoEn": "2026-11-21T12:20:00.000Z",
      "liquidadaEn": null,
      "liquidadaPor": null
    }
  ],
  "siguienteCursor": null,
  "total": 1
}
```

Reglas:

- `limite` va de **1 a 100** y por omisión es 20. `cursor` es el desplazamiento devuelto como
  `siguienteCursor`; `null` significa que no hay más páginas. `total` cuenta todas las
  liquidaciones del conductor, no sólo la página.
- `totalBruto = comision + totalNeto`. Un `estado: "liquidada"` tiene `referencia`,
  `liquidadaEn` y `liquidadaPor`; una `pendiente` los deja en `null`.
- No se publican `detalle`, el acumulado interno de reintegros, tokens, PAN ni datos bancarios.
  Es una lectura: no usa `Idempotency-Key`.

| Código | Descripción |
|---|---|
| `200` | Página de liquidaciones propias |
| `400` | `LIMITE_INVALIDO`, `CURSOR_INVALIDO` o `DATOS_INVALIDOS` (campos desconocidos) |
| `401` | Token ausente, inválido o sesión revocada |
| `403` | `ROL_INSUFICIENTE` si el rol no es `chofer` |

### `GET /tarifas/liquidaciones/:liquidacionId`

Roles `chofer`, `operador` y `administrador`. La puede leer el conductor dueño y el personal de
operación; otro conductor recibe `403 LIQUIDACION_AJENA` y una liquidación inexistente,
`404 LIQUIDACION_NO_ENCONTRADA`. El pasajero no accede a la ruta
(`403 ROL_INSUFICIENTE`). Las líneas salen en `ordenes`.

```json
{
  "liquidacion": {
    "id": "uuid-de-la-liquidacion",
    "conductorUsuarioId": "uuid-del-chofer",
    "desde": "2026-11-21",
    "hasta": "2026-11-21",
    "estado": "pendiente",
    "moneda": "ARS",
    "totalBruto": 2035,
    "comision": 407,
    "totalNeto": 1628,
    "cantidadOrdenes": 1,
    "referencia": null,
    "creadoPor": "uuid-del-operador",
    "creadoEn": "2026-11-21T12:20:00.000Z",
    "actualizadoEn": "2026-11-21T12:20:00.000Z",
    "liquidadaEn": null,
    "liquidadaPor": null
  },
  "ordenes": [
    {
      "id": "uuid-de-la-linea",
      "liquidacionId": "uuid-de-la-liquidacion",
      "ordenId": "uuid-de-la-orden",
      "viajeId": "uuid-del-viaje",
      "importe": 2035,
      "moneda": "ARS",
      "comision": 407,
      "neto": 1628,
      "capturadoEn": "2026-11-21T12:10:00.000Z"
    }
  ]
}
```

Reglas:

- `importe` es el bruto liquidado de la orden (`importe - reintegrado`) y
  `comision + neto = importe` en cada línea. Las líneas suman exactamente los totales de la
  liquidación.
- No se publica el acumulado interno de reintegros, el `detalle` de las órdenes, tokens, PAN ni
  CVV. Es una lectura: no usa `Idempotency-Key`.

| Código | Descripción |
|---|---|
| `200` | Liquidación con sus líneas públicas |
| `400` | `DATOS_INVALIDOS` si `liquidacionId` no es un UUID |
| `401` | Token ausente, inválido o sesión revocada |
| `403` | `LIQUIDACION_AJENA` si es de otro conductor; `ROL_INSUFICIENTE` para un pasajero |
| `404` | `LIQUIDACION_NO_ENCONTRADA` |

### `GET /admin/tarifas/liquidaciones`

Roles `operador` y `administrador`. Devuelve **todas** las liquidaciones, con filtros
opcionales. Es una lectura y no usa `Idempotency-Key`.

| Parámetro | Regla |
|---|---|
| `conductorUsuarioId` | UUID del conductor liquidado |
| `estado` | `pendiente` o `liquidada` |
| `desde` / `hasta` | Días ISO `AAAA-MM-DD`; ventana inclusiva en UTC sobre `creadoEn` |
| `limite` | Entero de 1 a 100; por omisión 20 |
| `cursor` | Desplazamiento devuelto como `siguienteCursor` |

```json
{
  "liquidaciones": [
    {
      "id": "uuid-de-la-liquidacion",
      "conductorUsuarioId": "uuid-del-chofer",
      "desde": "2026-11-21",
      "hasta": "2026-11-21",
      "estado": "liquidada",
      "moneda": "ARS",
      "totalBruto": 2035,
      "comision": 407,
      "totalNeto": 1628,
      "cantidadOrdenes": 1,
      "referencia": "sim-liq-uuid-de-la-liquidacion",
      "creadoPor": "uuid-del-operador",
      "creadoEn": "2026-11-21T12:20:00.000Z",
      "actualizadoEn": "2026-11-21T12:25:00.000Z",
      "liquidadaEn": "2026-11-21T12:25:00.000Z",
      "liquidadaPor": "uuid-del-operador"
    }
  ],
  "siguienteCursor": null,
  "total": 1
}
```

Reglas:

- Orden `desde DESC, creadoEn DESC, id DESC`; `total` cuenta todas las coincidencias, no sólo
  la página.
- Las liquidaciones **no** forman parte de `GET /admin/tarifas/ordenes`: tienen su propio
  historial y sus propios filtros.
- No se publican `detalle`, tokens, PAN, CVV ni `actorUsuarioId`.

| Código | Descripción |
|---|---|
| `200` | Página del historial administrativo de liquidaciones |
| `400` | `DATOS_INVALIDOS`, `LIMITE_INVALIDO`, `CURSOR_INVALIDO` o filtros mal formados |
| `401` | Token ausente, inválido o sesión revocada |
| `403` | `ROL_INSUFICIENTE` si el rol no es `operador` ni `administrador` |

### `POST /admin/tarifas/liquidaciones`

Roles `operador` y `administrador`. Crea la liquidación de un conductor para un período
**inclusivo** en UTC. Acepta `Idempotency-Key` con alcance
`tarifas.liquidacion:{actorId}`.

```json
{
  "conductorUsuarioId": "uuid-del-chofer",
  "desde": "2026-11-21",
  "hasta": "2026-11-21"
}
```

- Se liquidan sólo órdenes `tipo: "viaje"` del conductor, en estado `capturada` o
  `reintegrada_parcial`, con `capturadoEn` dentro del período y que no pertenezcan a otra
  liquidación. Las órdenes `cancelacion` no tienen conductor y nunca se liquidan.
- Por línea: `bruto = importe - reintegrado`; el neto se reduce en la parte proporcional del
  reintegro y la comisión es la diferencia exacta. Se omiten las líneas con bruto cero.
- **`201` cuando la liquidación se crea (`creada: true`) y `200` cuando la clave de negocio
  `(conductor, desde, hasta)` ya existía (`creada: false`)**. Un período ya liquidado no se
  recalcula: las órdenes capturadas después no se incorporan.
- Un período que se solape con otro del mismo conductor responde `409 PERIODO_SOLAPADO`. Sin
  órdenes liquidables, `409 SIN_ORDENES_LIQUIDABLES`; monedas distintas,
  `409 MONEDA_INCONSISTENTE`; y si una orden cambió entre el cálculo y la escritura,
  `409 LIQUIDACION_DESACTUALIZADA` (reintentar).
- `desde` y `hasta` son días reales `AAAA-MM-DD`, `hasta >= desde` y el período no supera los
  366 días; en otro caso responde `400 PERIODO_INVALIDO`. No se aceptan `creadoPor`, estado,
  importes ni `liquidacionId` en el cuerpo: cualquier campo desconocido responde
  `400 DATOS_INVALIDOS`.
- Con la misma `Idempotency-Key` y el mismo cuerpo se devuelve la respuesta guardada con
  `idempotent-replayed: true` y no se crea otra liquidación. Un cuerpo distinto con la misma
  clave responde `409 CLAVE_IDEMPOTENCIA_REUTILIZADA`; un error libera la clave.

Respuesta `201` (o `200` si la clave de negocio existía):

```json
{
  "liquidacion": {
    "id": "uuid-de-la-liquidacion",
    "conductorUsuarioId": "uuid-del-chofer",
    "desde": "2026-11-21",
    "hasta": "2026-11-21",
    "estado": "pendiente",
    "moneda": "ARS",
    "totalBruto": 2035,
    "comision": 407,
    "totalNeto": 1628,
    "cantidadOrdenes": 1,
    "referencia": null,
    "creadoPor": "uuid-del-operador",
    "creadoEn": "2026-11-21T12:20:00.000Z",
    "actualizadoEn": "2026-11-21T12:20:00.000Z",
    "liquidadaEn": null,
    "liquidadaPor": null
  },
  "ordenes": [
    {
      "id": "uuid-de-la-linea",
      "liquidacionId": "uuid-de-la-liquidacion",
      "ordenId": "uuid-de-la-orden",
      "viajeId": "uuid-del-viaje",
      "importe": 2035,
      "moneda": "ARS",
      "comision": 407,
      "neto": 1628,
      "capturadoEn": "2026-11-21T12:10:00.000Z"
    }
  ],
  "creada": true
}
```

| Código | Descripción |
|---|---|
| `201` | Liquidación creada con sus líneas |
| `200` | La clave de negocio ya existía; se devuelve la liquidación sin recalcular |
| `400` | `DATOS_INVALIDOS`, `PERIODO_INVALIDO`, `CLAVE_IDEMPOTENCIA_INVALIDA` |
| `401` | Token ausente, inválido o sesión revocada |
| `403` | `ROL_INSUFICIENTE` si el rol no es `operador` ni `administrador` |
| `409` | `PERIODO_SOLAPADO`, `SIN_ORDENES_LIQUIDABLES`, `MONEDA_INCONSISTENTE`, `LIQUIDACION_DESACTUALIZADA`, `CLAVE_IDEMPOTENCIA_REUTILIZADA`, `OPERACION_EN_PROCESO` |
| `503` | `TARIFA_NO_DISPONIBLE` |

### `POST /admin/tarifas/liquidaciones/:liquidacionId/pago`

Roles `operador` y `administrador`. Paga de forma **simulada** una liquidación pendiente:
escribe `referencia: "sim-liq-<liquidacionId>"`, `liquidadaEn` y `liquidadaPor`, y pasa el estado
a `liquidada`. **No hay transferencia, cuenta bancaria ni pasarela real.** Acepta
`Idempotency-Key` con alcance
`tarifas.liquidacion-pago:{actorId}:{liquidacionId}`.

Respuesta `200`:

```json
{
  "liquidacion": {
    "id": "uuid-de-la-liquidacion",
    "conductorUsuarioId": "uuid-del-chofer",
    "desde": "2026-11-21",
    "hasta": "2026-11-21",
    "estado": "liquidada",
    "moneda": "ARS",
    "totalBruto": 2035,
    "comision": 407,
    "totalNeto": 1628,
    "cantidadOrdenes": 1,
    "referencia": "sim-liq-uuid-de-la-liquidacion",
    "creadoPor": "uuid-del-operador",
    "creadoEn": "2026-11-21T12:20:00.000Z",
    "actualizadoEn": "2026-11-21T12:25:00.000Z",
    "liquidadaEn": "2026-11-21T12:25:00.000Z",
    "liquidadaPor": "uuid-del-operador"
  }
}
```

- Es idempotente por el estado del recurso: pagar una liquidación ya `liquidada` devuelve la
  misma fila, sin reescribir la referencia ni la fecha originales.
- Con la misma `Idempotency-Key` se devuelve la respuesta guardada con
  `idempotent-replayed: true`. No se acepta ningún dato en el cuerpo: la liquidación sale de la
  URL y el actor del token.

| Código | Descripción |
|---|---|
| `200` | Liquidación liquidada, o ya liquidada si el pago se repitió |
| `400` | `DATOS_INVALIDOS` si `liquidacionId` no es un UUID; `CLAVE_IDEMPOTENCIA_INVALIDA` |
| `401` | Token ausente, inválido o sesión revocada |
| `403` | `ROL_INSUFICIENTE` si el rol no es `operador` ni `administrador` |
| `404` | `LIQUIDACION_NO_ENCONTRADA` |
| `409` | `CLAVE_IDEMPOTENCIA_REUTILIZADA`, `OPERACION_EN_PROCESO` |

### Roles y permisos de M7

| Operación | Pasajero | Chofer | Operador | Administrador |
|---|---:|---:|---:|---:|
| `POST /tarifas/cotizaciones` | ✅ | ❌ | ❌ | ❌ |
| `GET /tarifas/cotizaciones/{id}` | ✅ (propia) | ❌ | ❌ | ❌ |
| `GET /tarifas/me/metodos-pago` | ✅ (propios) | ❌ | ❌ | ❌ |
| `POST /tarifas/me/metodos-pago` | ✅ | ❌ | ❌ | ❌ |
| `PATCH /tarifas/me/metodos-pago/{id}` | ✅ (propio) | ❌ | ❌ | ❌ |
| `DELETE /tarifas/me/metodos-pago/{id}` | ✅ (propio) | ❌ | ❌ | ❌ |
| `GET /tarifas/viajes/{viajeId}` | ✅ (pagador) | ✅ (conductor del viaje) | ✅ (personal) | ✅ (personal) |
| `GET /tarifas/me/pagos` | ✅ (propios) | ❌ | ❌ | ❌ |
| `GET /tarifas/ordenes/{ordenId}` | ✅ (pagador) | ✅ (conductor del viaje) | ✅ (personal) | ✅ (personal) |
| `POST /tarifas/me/ordenes/{ordenId}/pago` | ✅ (pagador) | ❌ | ❌ | ❌ |
| `GET /admin/tarifas/ordenes` | ❌ | ❌ | ✅ | ✅ |
| `POST /admin/tarifas/ordenes/{ordenId}/reintegros` | ❌ | ❌ | ✅ | ✅ |
| `GET /tarifas/me/liquidaciones` | ❌ | ✅ (propias) | ❌ | ❌ |
| `GET /tarifas/liquidaciones/{liquidacionId}` | ❌ | ✅ (propia) | ✅ (personal) | ✅ (personal) |
| `GET /admin/tarifas/liquidaciones` | ❌ | ❌ | ✅ | ✅ |
| `POST /admin/tarifas/liquidaciones` | ❌ | ❌ | ✅ | ✅ |
| `POST /admin/tarifas/liquidaciones/{liquidacionId}/pago` | ❌ | ❌ | ✅ | ✅ |
| `GET /admin/tarifas/parametros` | ❌ | ❌ | ❌ | ✅ |
| `PUT /admin/tarifas/parametros` | ❌ | ❌ | ❌ | ✅ |

El rol no alcanza por sí solo: la cotización, el método de pago y la orden se buscan por su
identificador y se compara el dueño (o la participación en el viaje) contra el actor
autenticado. Ningún endpoint acepta un `usuarioId` del cliente. Los cobros, los reintegros y
los pagos de liquidaciones son simulados: no hay pasarela real, red ni transferencia bancaria.
RF-7.7 queda implementado en su alcance enumerado (órdenes, autorizaciones, capturas, rechazos,
cargos y reintegros); las liquidaciones de RF-7.8 se consultan por sus propios endpoints, no
dentro de `tarifas.operaciones`.

## Módulo M8: Notificaciones, documentos y soporte

M8 es propietario del esquema `notificaciones` y un **consumidor de eventos**, no un
orquestador (ADR 13, decisión 1): no consulta tablas de otros módulos. El relay drena el outbox
transaccional (ADR 12) y por cada evento decide qué notificación, comprobante o ticket
corresponde, pidiendo los datos a los módulos dueños por puertos (`ServicioViajesConsulta`,
`ServicioQrViajes`, `ServicioTarifasConsulta` y `ServicioContactos`). Un redelivery no duplica
nada: la deduplicación por `eventoId` y las claves de negocio por
`(evento, destinatario, tipo)` y `(referencia, tipo, usuario)` lo garantizan.

Las decisiones de diseño están en el
[ADR 13](<adr/ADR 13_ Notificaciones, QR de verificación y comprobantes.md>).

### Notificaciones y seguimiento de entregas

Los hitos del viaje y de los pagos generan una notificación por destinatario. Los tipos, los
canales y los estados:

| Tipo | Cuándo se emite | Destinatario |
|---|---|---|
| `VIAJE_CREADO` | el conductor abre el viaje | pasajero |
| `CONDUCTOR_ASIGNADO` | M5 asigna el conductor | pasajero |
| `CONDUCTOR_ARRIBO` | el conductor declara el arribo | pasajero |
| `VIAJE_INICIADO` | el viaje comienza | pasajero |
| `VIAJE_FINALIZADO` | el viaje finaliza | pasajero y conductor |
| `VIAJE_CANCELADO` | el viaje se cancela | pasajero |
| `PAGO_CAPTURADO` | M7 captura un pago | pagador |
| `PAGO_RECHAZADO` | la pasarela simulada rechaza | pagador |
| `REINTEGRO_EMITIDO` | M7 registra un reintegro | pagador |
| `COMPROBANTE` | hay un comprobante nuevo disponible | pagador o pasajero |

| Canal | Origen |
|---|---|
| `email` | preferencia del cliente; por omisión para todos los roles |
| `push` | preferencia del cliente |
| `sms` | preferencia del cliente |

| Estado | Significado |
|---|---|
| `pendiente` | creada, todavía no enviada |
| `enviada` | el canal confirmó el envío |
| `fallida` | el envío falló; `reintentos` acumula los intentos y el backoff exponencial acotado los reanuda hasta `NOTIFICACIONES_REINTENTOS_MAXIMOS` |

#### `GET /notificaciones`

Cualquier rol autenticado. Devuelve las notificaciones del destinatario autenticado, en orden
`creadoEn DESC, id DESC`, con paginación hacia atrás por cursor de instante:

```text
GET /notificaciones?limite=20&antesDe=2026-11-22T12%3A00%3A00.000Z
Authorization: Bearer <token>
```

| Parámetro | Regla |
|---|---|
| `limite` | Entero de 1 a 100; por omisión 20 |
| `antesDe` | Datetime ISO; sólo notificaciones con `creadoEn` **estrictamente anterior** |

```json
{
  "notificaciones": [
    {
      "id": "uuid",
      "eventoId": "uuid-del-evento-del-outbox",
      "destinatarioUsuarioId": "uuid-del-destinatario",
      "tipo": "VIAJE_FINALIZADO",
      "canal": "email",
      "estado": "enviada",
      "reintentos": 0,
      "creadoEn": "2026-11-22T12:10:00.000Z",
      "actualizadoEn": "2026-11-22T12:10:00.000Z",
      "enviadoEn": "2026-11-22T12:10:00.500Z"
    }
  ]
}
```

| Código | Descripción |
|---|---|
| `200` | `{ "notificaciones": [...] }` |
| `400` | `DATOS_INVALIDOS` si `limite` sale del rango o `antesDe` no es un datetime ISO |
| `401` | Token ausente, inválido o sesión revocada |

#### `GET /notificaciones/:id`

Cualquier rol autenticado, pero **sólo el destinatario** de la notificación. Responde
`{ "notificacion": { ... } }`.

| Código | Descripción |
|---|---|
| `200` | Notificación propia |
| `400` | `DATOS_INVALIDOS` si `id` no es un UUID |
| `403` | `NOTIFICACION_AJENA` si pertenece a otro usuario |
| `404` | `NOTIFICACION_NO_ENCONTRADA` |

#### `GET /notificaciones/:id/intentos`

RF-8.6. Seguimiento de entregas: los intentos de envío de la notificación, en orden
`numero ASC`, con la misma autorización que la notificación dueña. Cada intento registra
`estado` (`enviado` | `fallido`), `errorCodigo` (nulo en los enviados) y `creadoEn`:

```json
{
  "intentos": [
    {
      "id": "uuid",
      "notificacionId": "uuid-de-la-notificacion",
      "numero": 1,
      "estado": "fallido",
      "errorCodigo": "ENVIO_FALLIDO_SIMULADO",
      "creadoEn": "2026-11-22T12:10:00.500Z"
    },
    {
      "id": "uuid",
      "notificacionId": "uuid-de-la-notificacion",
      "numero": 2,
      "estado": "enviado",
      "errorCodigo": null,
      "creadoEn": "2026-11-22T12:15:00.000Z"
    }
  ]
}
```

| Código | Descripción |
|---|---|
| `200` | `{ "intentos": [...] }` |
| `400` | `DATOS_INVALIDOS` si `id` no es un UUID |
| `403` | `NOTIFICACION_AJENA` |
| `404` | `NOTIFICACION_NO_ENCONTRADA` |

#### `POST /notificaciones/:id/reenviar`

Sólo el **destinatario**, y sólo una notificación en estado `fallida`. Crea un intento de envío
nuevo —sin duplicar la notificación— y devuelve `{ "notificacion": { ... } }` con su estado
actualizado. El cuerpo no lleva datos (`{}`). Acepta `Idempotency-Key` con alcance
`notificaciones.reenviar:{actorId}:{notificacionId}`: con la misma clave y el mismo cuerpo se
devuelve la respuesta guardada con `idempotent-replayed: true` y **no** se registra un segundo
intento.

| Código | Descripción |
|---|---|
| `200` | Notificación reenviada |
| `400` | `DATOS_INVALIDOS`, `CLAVE_IDEMPOTENCIA_INVALIDA` |
| `403` | `NOTIFICACION_AJENA` |
| `404` | `NOTIFICACION_NO_ENCONTRADA` |
| `409` | `NOTIFICACION_NO_REENVIABLE` (no está `fallida`), `CLAVE_IDEMPOTENCIA_REUTILIZADA`, `OPERACION_EN_PROCESO` |

### Documentos: comprobantes PDF y QR de verificación

#### `GET /documentos/comprobantes`

Cualquier rol autenticado. Comprobantes del actor, orden `creadoEn DESC, id DESC`, con
`?limite=` (1..100, por omisión 20):

```json
{
  "comprobantes": [
    {
      "id": "uuid-del-comprobante",
      "referenciaTipo": "VIAJE",
      "referenciaId": "uuid-del-viaje",
      "usuarioId": "uuid-del-pasajero",
      "hashPdf": "sha256-hex-de-64-caracteres",
      "creadoEn": "2026-11-22T12:10:00.000Z"
    }
  ]
}
```

| Código | Descripción |
|---|---|
| `200` | `{ "comprobantes": [...] }` |
| `400` | `DATOS_INVALIDOS` si `limite` sale del rango |
| `401` | Token ausente, inválido o sesión revocada |

#### `POST /documentos/comprobantes/viajes/:viajeId`

Sólo rol `pasajero` y sólo el pasajero principal del viaje (lo verifica M6 por el puerto
`ServicioViajesConsulta`). Genera el comprobante del viaje **una única vez** por
`(VIAJE, viajeId, usuarioId)`: repetir la operación devuelve el comprobante existente, sin
regenerar el PDF. Acepta `Idempotency-Key` con alcance
`documentos.comprobante.viaje:{actorId}:{viajeId}`. Responde `201`:

```json
{
  "id": "uuid-del-comprobante",
  "referenciaTipo": "VIAJE",
  "referenciaId": "uuid-del-viaje",
  "creadoEn": "2026-11-22T12:10:00.000Z"
}
```

| Código | Descripción |
|---|---|
| `201` | Comprobante generado, o el ya existente para la clave de negocio |
| `400` | `DATOS_INVALIDOS` si `viajeId` no es un UUID; `CLAVE_IDEMPOTENCIA_INVALIDA` |
| `401` | Token ausente, inválido o sesión revocada |
| `403` | `ROL_INSUFICIENTE` si el rol no es `pasajero`; `COMPROBANTE_AJENO` si el viaje no es suyo |
| `404` | `COMPROBANTE_NO_DISPONIBLE` |
| `409` | `CLAVE_IDEMPOTENCIA_REUTILIZADA`, `OPERACION_EN_PROCESO` |

#### `GET /documentos/comprobantes/:id`

Cualquier rol autenticado, pero **sólo el dueño**. Entrega los bytes del PDF con
`Content-Type: application/pdf` —nunca JSON—, para descargarlo o reenviarlo (RF-8.5):

```text
GET /documentos/comprobantes/<uuid>    → 200, application/pdf, body "%PDF-..."
Authorization: Bearer <token>
```

| Código | Descripción |
|---|---|
| `200` | `application/pdf` con los bytes guardados |
| `400` | `DATOS_INVALIDOS` si `id` no es un UUID |
| `403` | `COMPROBANTE_AJENO` |
| `404` | `COMPROBANTE_NO_DISPONIBLE` |

#### `POST /documentos/qr/viajes/:viajeId`

RF-8.3, ADR 13 (decisión 2). Sólo el pasajero principal, con el viaje en `asignado` o
`arribado`. M6 entrega un token QR opaco de un solo uso que M8 codifica como imagen y **nunca
persiste**: la respuesta lleva `tokenId` —la referencia guardada— y el data URL de la imagen,
no el token. Cada emisión invalida el token anterior.

```json
{
  "id": "uuid-de-la-emision",
  "viajeId": "uuid-del-viaje",
  "tokenId": "uuid-del-token-de-m6",
  "expiraEn": "2026-11-22T12:15:00.000Z",
  "qrDataUrl": "data:image/png;base64,..."
}
```

**Por qué no acepta `Idempotency-Key`:** cada llamada debe emitir un token nuevo de un solo
uso, y la idempotencia persistiría el cuerpo de la respuesta —que incluye la imagen derivada
del secreto— en `identidad.idempotencia` para devolverla en cada replay. Reenviar la misma
clave devuelve, entonces, un QR distinto, sin encabezado `idempotent-replayed`.

| Código | Descripción |
|---|---|
| `201` | QR emitido con su data URL |
| `400` | `DATOS_INVALIDOS` si `viajeId` no es un UUID |
| `401` | Token ausente, inválido o sesión revocada |
| `403` | `ROL_INSUFICIENTE` si el rol no es `pasajero`; `VIAJE_AJENO` si el viaje no es suyo |
| `404` | `VIAJE_NO_ENCONTRADO` |
| `409` | `QR_NO_DISPONIBLE` o `TRANSICION_NO_PERMITIDA` si el estado del viaje no admite QR |

### Soporte: tickets

RF-8.7, ADR 13 (decisión 5). Un pasajero o un chofer abre y consulta sus propios tickets; el
personal de operación lista todos y mueve el estado. La máquina de estados vive como dato:

| Transición | Desde | Hacia |
|---|---|---|
| `atender` | `abierto` | `en_proceso` (asigna al responsable; por omisión, el actor) |
| `resolver` | `en_proceso` | `resuelto` |
| `cerrar` | `abierto`, `en_proceso` | `cerrado` (terminal) |
| `reabrir` | `resuelto` | `en_proceso` |

Cada cambio queda en el historial inmutable del ticket.

#### `GET /tickets` y `GET /tickets/:id`

`GET /tickets` devuelve los propios —o todos, para el personal— en orden
`creadoEn DESC, id DESC`, con `?limite=` (1..100, por omisión 20). `GET /tickets/:id` lo
consultan su creador, los participantes del viaje referenciado y el personal:

```json
{
  "ticket": {
    "id": "uuid-del-ticket",
    "referenciaTipo": "viaje",
    "referenciaId": "uuid-del-viaje",
    "motivo": "PROBLEMA_VIAJE",
    "descripcion": "El conductor se desvió de la ruta acordada.",
    "estado": "abierto",
    "creadoPorUsuarioId": "uuid-del-pasajero",
    "asignadoAUsuarioId": null,
    "creadoEn": "2026-11-22T12:10:00.000Z",
    "actualizadoEn": "2026-11-22T12:10:00.000Z",
    "cerradoEn": null
  }
}
```

| Código | Descripción |
|---|---|
| `200` | Ticket o listado de tickets |
| `400` | `DATOS_INVALIDOS` si `id` no es un UUID o `limite` sale del rango |
| `401` | Token ausente, inválido o sesión revocada |
| `403` | `TICKET_AJENO` |
| `404` | `TICKET_NO_ENCONTRADO` |

#### `POST /tickets`

Cualquier rol autenticado. Abre un ticket general o asociado a un viaje en el que participa:

```json
{
  "referenciaTipo": "viaje",
  "referenciaId": "uuid-del-viaje",
  "motivo": "PROBLEMA_VIAJE",
  "descripcion": "El conductor se desvió de la ruta acordada."
}
```

- `referenciaTipo`: `viaje` o `general`. Con `viaje`, `referenciaId` es obligatorio y el
  solicitante debe ser participante del viaje; `general` no lleva referencia.
- `motivo`: `PROBLEMA_VIAJE`, `PROBLEMA_PAGO`, `CONSULTA` u `OTRO`.
- `descripcion`: de 1 a 1000 caracteres. No se aceptan identificadores de usuario ni de
  estado: el creador sale del token y el ticket nace `abierto`.

Acepta `Idempotency-Key` con alcance
`tickets.abrir:{actorId}:{referenciaTipo}:{referenciaId|general}`; con la misma clave y el
mismo cuerpo se devuelve la respuesta guardada con `idempotent-replayed: true` y no se abre un
segundo ticket. Responde `201`:

```json
{
  "ticket": { "id": "uuid", "referenciaTipo": "viaje", "referenciaId": "uuid-del-viaje",
    "motivo": "PROBLEMA_VIAJE", "descripcion": "...", "estado": "abierto",
    "creadoPorUsuarioId": "uuid", "asignadoAUsuarioId": null, "creadoEn": "...",
    "actualizadoEn": "...", "cerradoEn": null }
}
```

| Código | Descripción |
|---|---|
| `201` | Ticket abierto |
| `400` | `DATOS_INVALIDOS`, `CLAVE_IDEMPOTENCIA_INVALIDA` |
| `401` | Token ausente, inválido o sesión revocada |
| `403` | `TICKET_AJENO` si referencia un viaje en el que no participa |
| `409` | `CLAVE_IDEMPOTENCIA_REUTILIZADA`, `OPERACION_EN_PROCESO` |

#### `PATCH /tickets/:id/estado`

Sólo roles `operador` y `administrador`:

```json
{ "transicion": "atender", "asignadoAUsuarioId": "uuid-del-responsable" }
```

`asignadoAUsuarioId` sólo aplica a `atender`; si se omite, queda asignado el actor. Acepta
`Idempotency-Key` con alcance `tickets.estado:{actorId}:{ticketId}:{transicion}`: con la misma
clave y el mismo cuerpo se devuelve la respuesta guardada con `idempotent-replayed: true`.
Responde `200` con `{ "ticket": { ... } }`.

| Código | Descripción |
|---|---|
| `200` | Ticket con su nuevo estado |
| `400` | `DATOS_INVALIDOS`, `CLAVE_IDEMPOTENCIA_INVALIDA` |
| `401` | Token ausente, inválido o sesión revocada |
| `403` | `ROL_INSUFICIENTE` si el rol no es `operador` ni `administrador` |
| `404` | `TICKET_NO_ENCONTRADO` |
| `409` | `TRANSICION_TICKET_NO_PERMITIDA`, `CLAVE_IDEMPOTENCIA_REUTILIZADA`, `OPERACION_EN_PROCESO` |

### Roles y permisos de M8

| Operación | Pasajero | Chofer | Operador | Administrador |
|---|---:|---:|---:|---:|
| `GET /notificaciones`, `GET /notificaciones/{id}`, `/intentos` | ✅ (propia) | ✅ (propia) | ✅ (propias) | ✅ (propias) |
| `POST /notificaciones/{id}/reenviar` | ✅ (propia fallida) | ✅ (propia fallida) | ✅ (propia fallida) | ✅ (propia fallida) |
| `GET /documentos/comprobantes` | ✅ (propios) | ✅ (propios) | ✅ (propios) | ✅ (propios) |
| `POST /documentos/comprobantes/viajes/{viajeId}` | ✅ (propio viaje) | ❌ | ❌ | ❌ |
| `GET /documentos/comprobantes/{id}` | ✅ (propio) | ✅ (propio) | ✅ (propio) | ✅ (propio) |
| `POST /documentos/qr/viajes/{viajeId}` | ✅ (propio viaje) | ❌ | ❌ | ❌ |
| `GET /tickets`, `GET /tickets/{id}` | ✅ (propios) | ✅ (propios) | ✅ (todos) | ✅ (todos) |
| `POST /tickets` | ✅ | ✅ | ✅ | ✅ |
| `PATCH /tickets/{id}/estado` | ❌ | ❌ | ✅ | ✅ |

El rol nunca alcanza por sí solo: la notificación, el comprobante y el ticket se resuelven por
su identificador contra el actor autenticado —o contra la participación en el viaje
referenciado—, nunca contra un dato del cuerpo o de la URL. Ningún endpoint publica el token
QR, el código de inicio, emails de terceros ni datos de otros participantes.

### Errores propios de M8

| Código | Estado | Cuándo |
|---|---:|---|
| `NOTIFICACION_NO_ENCONTRADA` | 404 | La notificación no existe |
| `NOTIFICACION_AJENA` | 403 | La notificación es de otro destinatario |
| `NOTIFICACION_NO_REENVIABLE` | 409 | Sólo se reenvía una notificación `fallida` |
| `QR_NO_DISPONIBLE` | 409 | El viaje no admite emitir un QR |
| `COMPROBANTE_NO_DISPONIBLE` | 404 | El comprobante o su PDF no existe |
| `COMPROBANTE_AJENO` | 403 | El comprobante es de otro usuario |
| `TICKET_NO_ENCONTRADO` | 404 | El ticket no existe |
| `TICKET_AJENO` | 403 | Sin acceso a este ticket |
| `TRANSICION_TICKET_NO_PERMITIDA` | 409 | El estado actual no admite la transición |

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
| `DESPACHO_OFERTA_TTL_MS` | Vigencia de cada oferta de viaje (por defecto 30000) |
| `DESPACHO_BUSQUEDA_MS` | Ventana total de búsqueda antes de cerrar por falta de conductores (por defecto 180000) |
| `DESPACHO_OFERTAS_SIMULTANEAS` | Ofertas vigentes por ronda (por defecto 3) |
| `DESPACHO_RADIO_BUSQUEDA_M` | Radio de búsqueda del despacho; si se omite usa `UBICACION_RADIO_BUSQUEDA_M` |
| `DESPACHO_VENCIMIENTOS_INTERVALO_MS` | Frecuencia de la tarea de vencimientos (por defecto 5000) |
| `VIAJES_GRACIA_CANCELACION_MS` | Ventana sin cargo desde la creación del viaje (por defecto 120000) |
| `VIAJES_INTENTOS_CODIGO_MAXIMOS` | Intentos fallidos de código admitidos antes de bloquear el inicio (por defecto 5) |
| `VIAJES_QR_TTL_MS` | Vigencia del token QR de inicio en milisegundos (por defecto 300000) |
| `TARIFAS_CARGO_CANCELACION_BASE` | Base del cargo de cancelación en pesos; valor por omisión del adaptador en memoria (por defecto 500) |
| `TARIFAS_CARGO_CANCELACION_POR_KM` | Cargo por kilómetro estimado en pesos; valor por omisión en memoria (por defecto 50) |
| `TARIFAS_CARGO_CANCELACION_MAXIMO` | Tope del cargo de cancelación en pesos; valor por omisión en memoria (por defecto 3000) |
| `TARIFAS_VIAJE_BASE` | Base del viaje y mínimo en pesos; valor por omisión en memoria (por defecto 800) |
| `TARIFAS_VIAJE_POR_KM` | Costo por kilómetro en pesos; valor por omisión en memoria (por defecto 300) |
| `TARIFAS_VIAJE_POR_MINUTO` | Costo por minuto en pesos; valor por omisión en memoria (por defecto 50) |
| `TARIFAS_MONEDA` | Moneda de los importes (por defecto `ARS`) |
| `TARIFAS_COTIZACION_TTL_MS` | Vigencia de una cotización de M7 en milisegundos (por defecto 600000) |
| `SEMILLA_AL_ARRANCAR` | Siembra los usuarios de prueba al iniciar, por el puerto de repositorio; imprescindible con `PERSISTENCIA=memoria` y prohibida en producción (por defecto `false`) |
