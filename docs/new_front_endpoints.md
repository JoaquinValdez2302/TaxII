# Requisitos de endpoints nuevos para el frontend

> Documento de requisitos para el agente de backend.
> Estado: pendiente de implementación.
> Alcance: endpoints de lectura y administración que necesita el frontend F3 (admin/operador) y el
> historial del chofer.
> No modifica el contrato existente: agrega operaciones compatibles.

## 1. Contexto

El frontend ya implementa:

- M1: login, sesión, roles.
- M2: perfil de pasajero, direcciones, preferencias, historial y calificaciones.
- M3/M5/M6: perfil de chofer, vehículos, documentos, disponibilidad, ofertas, viaje activo, SSE y
  ciclo de vida.
- M4: mapa Leaflet, ETA y coordenadas.

Faltan las pantallas de administración y operación porque el backend no expone listados. Sin estos
endpoints, el frontend sólo puede operar por ID manual, lo que no es usable para una demo ni para la
defensa.

Además, falta el historial de viajes del chofer; el pasajero ya tiene
`GET /clientes/me/viajes`.

## 2. Reglas generales

Todos los endpoints nuevos deben cumplir:

- Autenticación `Authorization: Bearer <access>`.
- Autorización por rol **y** por recurso en el servidor.
- Validación de `body`, `params` y `query` con Zod y `z.strictObject`; campos desconocidos se rechazan.
- Respuestas JSON con el formato de error existente:
  `{ error: { codigo, mensaje, detalles?, requestId } }`.
- No exponer hashes, tokens, contraseñas, documentos completos, coordenadas innecesarias ni datos
  personales que la pantalla no necesite.
- Paginación por cursor de texto (offset) compatible con el resto del proyecto:
  - `limite`: entero 1..100, por defecto 20.
  - `cursor`: string opcional; si es inválido, `400 CURSOR_INVALIDO`.
  - respuesta con `siguienteCursor: string | null`.
- Orden estable y documentado.
- OpenAPI actualizado en `openapi.yaml` y `docs/api.md`.
- Pruebas de dominio/integración/seguridad y, cuando corresponda, PostgreSQL.
- Implementación con puertos/adaptadores; **prohibido** consultar el esquema de otro módulo con SQL.
  Los listados cruzados se componen en la capa de aplicación mediante puertos.
- Los endpoints deben funcionar con `PERSISTENCIA=memoria` y con PostgreSQL.

Códigos de error esperados:

| Código | HTTP | Cuándo |
|---|---:|---|
| `NO_AUTENTICADO` | 401 | Falta token o sesión inválida |
| `ROL_INSUFICIENTE` | 403 | Rol sin permiso |
| `DATOS_INVALIDOS` | 400 | Query o body inválido |
| `CURSOR_INVALIDO` | 400 | Cursor no numérico o negativo |
| `LIMITE_INVALIDO` | 400 | Límite fuera de 1..100 |
| `USUARIO_NO_ENCONTRADO` | 404 | Filtro por usuario inexistente, cuando se decida validarlo |

## 3. Endpoints

### 3.1 `GET /admin/conductores`

Propósito: cola de habilitación de conductores.

Rol: `administrador`.

Query:

```text
?estadoHabilitacion=pendiente|observado|habilitado|suspendido|rechazado
?estadoOperativo=desconectado|no_disponible|disponible|reservado|ocupado
?limite=20
?cursor=0
```

Ambos filtros son opcionales. Por defecto, ordenar por `creadoEn ASC` para atender primero a los
conductores que esperan revisión.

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

- `nombre`, `email` y `estadoUsuario` provienen de M1 a través de un puerto; no hacer JOIN entre
  `identidad.usuarios` y `conductores.*`.
- `licenciaVigente`: existe una licencia del conductor con `venceEn >= hoy`.
- `vehiculos`: cantidad total de vehículos del conductor.
- `vehiculosPendientes`: cantidad con `estadoHabilitacion = 'pendiente'`.
- `total`: total de conductores que cumplen el filtro, no sólo la página.
- La pantalla de detalle puede seguir usando los endpoints existentes:
  `GET /conductores/:usuarioId`, `/vehiculos`, `/documentos`, `/revisiones`.

Errores: `401`, `403`, `400`.

Pruebas mínimas:

- admin recibe 200;
- chofer/pasajero/operador reciben 403;
- filtro por estado y paginación;
- `total` correcto;
- no se expone `hashContrasena`;
- sin `DATABASE_URL`, el test en memoria también pasa.

### 3.2 `GET /admin/vehiculos`

Propósito: cola de habilitación de vehículos.

Rol: `administrador`.

Query:

```text
?estadoHabilitacion=pendiente|observado|habilitado|suspendido|rechazado
?conductorUsuarioId=uuid
?limite=20
?cursor=0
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

- `conductorNombre` proviene de M1 por puerto.
- `documentacionCompleta`: licencia, seguro y cédula vigentes para ese vehículo.
- Orden por `creadoEn ASC`.
- La aprobación sigue usando `PATCH /conductores/vehiculos/:vehiculoId/habilitacion`.
- No incluir referencias de documentos ni archivos; sólo vigencia.

Errores: `401`, `403`, `400`.

### 3.3 `GET /admin/usuarios`

Propósito: listado de cuentas para bloqueo, reactivación y auditoría.

Rol: `administrador`.

Query:

```text
?rol=pasajero|chofer|operador|administrador
?estado=activo|bloqueado
?buscar=texto
?limite=20
?cursor=0
```

`buscar` se aplica a email o nombre, con SQL parametrizado (`ILIKE` con `%` sólo alrededor del valor
del usuario, nunca concatenando SQL). Orden por `creadoEn DESC`.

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

- Nunca devolver `hashContrasena`, sesiones ni tokens.
- La gestión de estado sigue usando `PATCH /auth/usuarios/:id/estado`.
- No permitir que un administrador se bloquee a sí mismo; ya está cubierto por el endpoint existente.

Errores: `401`, `403`, `400`.

### 3.4 `GET /operador/viajes`

Propósito: panel de operación con viajes activos y consulta de viajes cerrados.

Roles: `operador`, `administrador`.

Query:

```text
?estado=activo|finalizado|cancelado|todos
?conductorUsuarioId=uuid
?clienteUsuarioId=uuid
?limite=20
?cursor=0
```

Por defecto `estado=activo` (`asignado`, `arribado`, `en_curso`). Orden por `creadoEn DESC`.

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
      "creadoEn": "2026-11-20T10:00:00.000Z",
      "arribadoEn": "2026-11-20T10:05:00.000Z",
      "iniciadoEn": "2026-11-20T10:06:00.000Z",
      "finalizadoEn": null,
      "canceladoEn": null,
      "canceladoPor": null,
      "motivoCancelacion": null,
      "cargoCancelacion": null
    }
  ],
  "siguienteCursor": null,
  "total": 1
}
```

Reglas:

- Reutilizar la vista pública del viaje (`Viaje.aPublico()`), sin campos internos como el hash del
  código.
- El operador puede abrir el detalle con `GET /viajes/:id`.
- La cancelación sigue usando `POST /viajes/:id/cancelacion-operador` con motivo.
- No incluir email ni teléfono de las partes; la pantalla sólo necesita IDs y estado.
- El listado debe salir del repositorio de viajes (M6), no de `despacho` ni de otro esquema.

Errores: `401`, `403`, `400`.

Pruebas mínimas:

- operador y admin reciben 200;
- pasajero/chofer reciben 403;
- filtros por estado, conductor y cliente;
- paginación y total;
- no se expone el código de verificación ni datos personales;
- un viaje cerrado no aparece en `activo`.

### 3.5 `GET /operador/solicitudes`

Propósito: panel de solicitudes en búsqueda, reoferta y cancelación operativa.

Roles: `operador`, `administrador`.

Query:

```text
?estado=buscando|asignada|sin_conductores|cancelada|activas|todas
?clienteUsuarioId=uuid
?limite=20
?cursor=0
```

Por defecto `estado=buscando`. `activas` agrupa `buscando` y `asignada`. Orden por `creadoEn ASC`
para atender primero las búsquedas más antiguas.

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

- `ofertasEmitidas` y `ofertasVigentes` son conteos del despacho; no incluir la lista completa.
- La reoferta sigue usando `POST /despacho/solicitudes/:solicitudId/ofertas`.
- La cancelación sigue usando `POST /despacho/solicitudes/:solicitudId/cancelacion`.
- No exponer datos personales del pasajero.

Errores: `401`, `403`, `400`.

### 3.6 `GET /conductores/me/viajes`

Propósito: historial de viajes del chofer, análogo a `GET /clientes/me/viajes`.

Rol: `chofer`.

Query:

```text
?limite=20
?cursor=0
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

- El endpoint pertenece a M3 y consume el puerto `ServicioViajes` de M6; no consultar `viajes.*`
  directamente desde M3.
- Agregar al puerto `ServicioViajes` el método `listarHistorialConductor({ conductorUsuarioId,
  limite, cursor })` o equivalente.
- Reutilizar la vista de historial que ya existe para el pasajero en M6.
- Orden por `creadoEn DESC`.
- No incluir datos personales del pasajero; sólo su `usuarioId`, igual que el historial actual.

Errores: `401`, `403`, `400`.

## 4. Seguridad y privacidad

- Los endpoints `/admin/*` y `/operador/*` son sólo para los roles indicados.
- La autorización se verifica en el backend; el frontend no es la defensa.
- No devolver emails/teléfonos a operadores si la pantalla no los necesita.
- Los listados no deben permitir filtrar por datos personales de otro usuario fuera del rol.
- El `buscar` de admin debe usar consultas parametrizadas y no construir SQL con el texto recibido.
- Los listados deben excluir tokens, sesiones, hashes, documentos y códigos de verificación.
- Aplicar rate limiting si se considera un endpoint costoso; al menos documentar la decisión.

## 5. Arquitectura

- M1 sigue siendo dueño de identidad y del listado de usuarios.
- M3 es dueño de perfiles, vehículos y documentos.
- M5 es dueño de solicitudes y ofertas.
- M6 es dueño de viajes y transiciones.
- Los listados de admin/operador son casos de uso de lectura que pueden combinar datos de varios
  módulos **mediante puertos**, nunca con JOINs entre esquemas.
- Si un listado necesita datos de identidad y de conductores, agregar el método al puerto
  correspondiente y resolverlo en composición.
- Todos los endpoints deben tener adaptador PostgreSQL y comportamiento equivalente en memoria.
- No crear tablas nuevas para estos listados salvo que exista una necesidad de rendimiento
  justificada; primero resolver con consultas indexadas y puertos.

## 6. OpenAPI y documentación

Actualizar:

- `openapi.yaml` con paths, query params, respuestas y errores.
- `docs/api.md` con ejemplos y roles.
- `docs/modelo.md` si se agregan conceptos o invariantes.
- `README.md`/`docs/plan.md` sólo si cambia el estado de módulos.

## 7. Pruebas y aceptación

Cada endpoint debe tener:

- test de integración HTTP con rol autorizado;
- test de rechazo 401 sin token y 403 con rol incorrecto;
- test de validación de query (`limite`, `cursor`, filtros desconocidos);
- test de paginación y `siguienteCursor`;
- test de campos sensibles ausentes;
- test PostgreSQL cuando la consulta use SQL o índices;
- test en memoria para el mismo contrato.

Comando único:

```bash
npm run lint
npm test
```

Con PostgreSQL:

```bash
npm run setup
DATABASE_URL=postgres://taxii:taxii@localhost:5432/taxii npm test
```

Criterios de aceptación:

- El frontend puede listar y abrir la cola de habilitación sin conocer UUIDs de antemano.
- El operador puede ver viajes activos y solicitudes en búsqueda sin consultar la base.
- El chofer puede ver su historial.
- Los listados respetan rol, paginación y privacidad.
- No hay consultas cruzadas entre esquemas.
- `npm test`, `npm run lint` y la suite PostgreSQL pasan.

## 8. Orden sugerido

1. `GET /admin/conductores` (desbloquea la cola de habilitación).
2. `GET /admin/vehiculos` (desbloquea la aprobación de vehículos).
3. `GET /operador/viajes` (panel de operación).
4. `GET /conductores/me/viajes` (historial del chofer).
5. `GET /admin/usuarios` (gestión de cuentas).
6. `GET /operador/solicitudes` (reoferta/cancelación operativa).

## 9. Fuera de alcance

- M7 tarifas/pagos, M8 notificaciones/comprobantes y M9 reservas. Cada uno requiere su propio
  documento de requisitos cuando se implemente.
- Listados de flotas o zonas (variante G), que no pertenecen a este grupo.
- Cambios en el esquema de autenticación o en el formato de error existente.
