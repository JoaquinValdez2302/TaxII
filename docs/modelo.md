# Modelo de dominio

Este documento describe las entidades e invariantes implementadas. Se amplía en cada incremento.
Estado actual: **M1 — Identidad y acceso**.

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

M1 es dueño del esquema `identidad`. Ningún otro módulo debe consultar estas tablas directamente.
Los demás módulos validan identidad y rol mediante el JWT y, cuando necesiten datos de perfil,
deben solicitarlos por un puerto o API del módulo de identidad.

## Próximos módulos

M2 (clientes), M3 (conductores y vehículos), M4 (ubicación), M5 (despacho), M6 (viajes), M7
(tarifas), M8 (notificaciones) y M9 (reservas) se agregarán a este documento en sus respectivas
fases, junto con sus invariantes y diagramas.
