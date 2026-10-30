# Modelo de dominio

Este documento describe las entidades e invariantes implementadas. Se amplía en cada incremento.
Estado actual: **M1 — Identidad y acceso** y **M2 — Clientes**.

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

M1 es dueño del esquema `identidad`. M2 es dueño del esquema `clientes`. Ningún otro módulo debe
consultar estas tablas directamente. Los módulos validan identidad y rol mediante el JWT y, cuando
necesiten datos de perfil, deben solicitarlos por un puerto o API del módulo correspondiente.

M2 compone el perfil de cliente con los datos de identidad mediante el puerto `ServicioIdentidad` y
usa el puerto `ServicioViajes` para historial y calificaciones. No hay claves foráneas ni joins
entre esquemas.

## Próximos módulos

M3 (conductores y vehículos), M4 (ubicación), M5 (despacho), M6 (viajes), M7 (tarifas), M8
(notificaciones) y M9 (reservas) se agregarán a este documento en sus respectivas fases, junto con
sus invariantes y diagramas.
