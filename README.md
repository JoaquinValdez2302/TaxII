# TaxII

Backend de una plataforma de viajes compartidos desarrollada para el Trabajo Práctico
Final Integrador de Programación IV. El proyecto está orientado a concurrencia, seguridad,
arquitectura hexagonal y medición del rendimiento en Node.js.

## Resumen

- Un pasajero solicita un viaje y el sistema busca y asigna un chofer disponible.
- El viaje tiene una máquina de estados, tarifa calculada en el servidor y seguimiento en tiempo real.
- La variante del grupo es **viajes compartidos**: varios pasajeros pueden compartir un vehículo compatible.
- La asignación debe ser consistente aun con aceptaciones, cancelaciones y solicitudes simultáneas.
- La API se ejecuta con Node.js 22.15+, Express, PostgreSQL y Docker Compose, con Redis y RabbitMQ opcionales detrás del perfil `integraciones` y telemetría OpenTelemetry opcional.

## Identificación del trabajo

| Dato | Valor |
|---|---|
| Materia | Programación IV |
| Comisión | 1 — Plataforma de viajes |
| Grupo | 3 |
| Variante | C — Viajes compartidos |
| Integrantes | Joaquin Ruben Valdez, Ian Gabriel Hakanson, Lucas Rabinovich |

Al ser un grupo de tres integrantes, no aplica ninguna reducción de alcance. Se deben cumplir
los requisitos comunes y todos los requisitos de la plataforma de viajes y de la variante asignada.

## Estado de implementación

El repositorio se construye por incrementos. Estado actual:

| Módulo | Estado | Notas |
|---|---|---|
| M1 — Identidad y acceso | **Implementado** | Registro, login, JWT, refresh rotativo, roles, bloqueo, revocación y recuperación. Contrato en [`openapi.yaml`](openapi.yaml) y [`docs/api.md`](docs/api.md). |
| M2 — Clientes | **Implementado** | Perfil, estado de cuenta, direcciones frecuentes, preferencias, historial y calificaciones. Historial/calificaciones usan el puerto `ServicioViajes`, ya cableado a M6. |
| M3 — Conductores y vehículos | **Implementado** | Perfil, autos/motos, documentos con vencimientos, habilitaciones auditadas, disponibilidad, reserva/ocupación atómicas y calificaciones de clientes. La calificación real usa el puerto `ServicioViajes` de M6. |
| M4 — Ubicación y disponibilidad | **Implementado** | Ingesta de posiciones (geohash + TTL), conductores cercanos como puerto interno de M5, ETA y geocodificación simulada, privacidad de coordenadas y retención del historial. Decisión en el ADR 5. |
| M5 — Solicitud y despacho | **Implementado** | Estimación, solicitud inmediata y desde reserva, candidatos, ofertas con vencimiento, asignación única, cancelación, cierre por falta de conductores y bitácora. Estrategia de la carrera en el ADR 4. |
| M6 — Viajes y ciclo de vida | **Implementado, con variante C** | Máquina de estados, arribo, inicio verificado por código de un solo uso, finalización, tres cancelaciones con política de cargo, historial no destructivo y eventos en tiempo real por SSE. Incluye acompañantes, capacidad congelada, compatibilidad de ruta, cotización y reparto calculados por M7. Implementa el puerto `ServicioViajes`, con lo que M2 y M3 dejan de responder `503`. Decisiones en los ADR 8 y 9. |
| M7 — Tarifas y pagos | **Implementado por completo (cortes 1a–5b)** | Parámetros versionados en PostgreSQL y memoria, cotizaciones con vencimiento expuestas por HTTP (`POST`/`GET /tarifas/cotizaciones`), administración de parámetros (`GET`/`PUT /admin/tarifas/parametros` con `Idempotency-Key`), tarifa final con reparto exacto en centavos y reemplazo de cancelación/estimación compartida que consume M6. Medios de pago **simulados** por pasajero (`GET`/`POST /tarifas/me/metodos-pago`, `PATCH`/`DELETE /tarifas/me/metodos-pago/{metodoId}`), sin exponer token, PAN ni CVV. **Órdenes de cobro con autorización y captura simuladas**: una orden por pagador al finalizar el viaje, consulta de la tarifa y del detalle (`GET /tarifas/viajes/{viajeId}`, `GET /tarifas/ordenes/{ordenId}`), historial del pasajero (`GET /tarifas/me/pagos`) y pago o reintento (`POST /tarifas/me/ordenes/{ordenId}/pago` con `Idempotency-Key`). Cargo de cancelación como orden `cancelacion` sin conductor, **reintegros totales o parciales** (`POST /admin/tarifas/ordenes/{ordenId}/reintegros`) e **historial financiero administrativo** (`GET /admin/tarifas/ordenes`). El corte 5b completa **RF-7.8 con liquidaciones al conductor**: alta (`POST /admin/tarifas/liquidaciones`, `201` al crear y `200` si la clave de negocio ya existía, con `Idempotency-Key`), historial administrativo (`GET /admin/tarifas/liquidaciones`), consulta del conductor (`GET /tarifas/me/liquidaciones`, `GET /tarifas/liquidaciones/{liquidacionId}`) y pago **simulado** (`POST /admin/tarifas/liquidaciones/{liquidacionId}/pago`, referencia `sim-liq-<id>`, con `Idempotency-Key`). El cobro, el reintegro y el pago de liquidaciones son simulados: no hay pasarela real, red ni transferencia. Decisiones en el ADR 11. |
| M8 — Notificaciones y soporte | **Implementado** | Notificaciones por eventos durables (RabbitMQ + outbox transaccional), QR de verificación de un solo uso, comprobantes PDF, tickets de soporte y seguimiento de entregas con reintentos. Redis es la fuente de la posición vigente y su TTL, y el fanout del SSE por pub/sub. Decisiones en los ADR 12 y 13. |
| M9 — Reservas | Pendiente | — |

La planificación completa, las fases y el backlog están en [`docs/plan.md`](docs/plan.md).

## Inicio rápido

### Dos modos de ejecución

El sistema corre de dos maneras, y la elección depende de qué se quiera demostrar.

| | En memoria | PostgreSQL |
|---|---|---|
| Requiere | sólo Node.js | Node.js, Docker y Docker Compose |
| Configuración | ninguna, ni `.env` | `.env` y migraciones aplicadas |
| Arranque | `npm run dev:memoria` | `npm start` |
| Los datos | se pierden al cerrar | persisten |
| Sirve para | demostrar el flujo funcional completo | demostrar además la capa SQL |

El **modo en memoria** existe porque el sistema tiene que poder ejecutarse en una máquina que
no tenga ninguna de las tecnologías instaladas. Todos los repositorios están detrás de
puertos y hay un adaptador en memoria de cada uno, así que la API es idéntica: los mismos
endpoints, las mismas validaciones, los mismos códigos de error y el mismo flujo de M1 a M8.
Redis y RabbitMQ no son la excepción: los dos selectores (`CACHE_ADAPTADOR` y
`MENSAJERIA_ADAPTADOR`) vienen en `memoria` por omisión, de modo que el modo memoria arranca
sin red ni credenciales.

Lo que ese modo **no** demuestra, y conviene decirlo en la defensa: los índices únicos
parciales, el `SELECT ... FOR UPDATE` del ADR 4, las transiciones condicionales en SQL y las
migraciones. Las carreras en memoria son atómicas porque Node.js tiene un solo hilo, que es
una garantía distinta de la del motor. Por eso las pruebas `tests/integracion/*-pg.test.js`
existen y corren contra PostgreSQL real cuando `DATABASE_URL` está definida.

### Requisitos previos

- **Modo en memoria:** Node.js **22.15+** y Git. Nada más.
- **Modo PostgreSQL:** lo anterior, más Docker y Docker Compose.

### Arranque sin ninguna tecnología externa

Desde un clon limpio, sin Docker, sin PostgreSQL y sin crear un `.env`:

```bash
npm ci
npm run dev:memoria
```

En otra terminal:

```bash
npm run demo
```

El lanzador completa sólo las variables que falten (persistencia en memoria, siembra de
usuarios al arrancar, un secreto JWT de desarrollo y un límite de login holgado) y respeta
cualquier valor que ya venga del `.env` o del shell. Se niega a ejecutarse con
`NODE_ENV=production`, porque crea cuentas con contraseñas publicadas en este README.

Para fijarlo en el `.env` en lugar de usar el lanzador, alcanza con tres líneas:

```
PERSISTENCIA=memoria
SEMILLA_AL_ARRANCAR=true
RATE_LIMIT_LOGIN_MAX=100
```

`SEMILLA_AL_ARRANCAR` es imprescindible en este modo: sin ella no hay administrador ni
operador, porque el registro público sólo admite los roles `pasajero` y `chofer`, y entonces
no se pueden habilitar conductores. `npm run setup` y `npm run seed` siguen siendo exclusivos
de PostgreSQL, ya que aplican migraciones contra una base real.

### Configuración

Las variables de este corte (el listado completo está en `.env.example`):

| Variable | Valores | Por omisión |
|---|---|---|
| `CACHE_ADAPTADOR` | `memoria` \| `redis` | `memoria` |
| `REDIS_URL` | URL de Redis; obligatoria con `CACHE_ADAPTADOR=redis` | — |
| `MENSAJERIA_ADAPTADOR` | `memoria` \| `rabbitmq` | `memoria` |
| `RABBITMQ_URL` | URL AMQP; obligatoria con `MENSAJERIA_ADAPTADOR=rabbitmq` | — |

Los dos selectores vienen en `memoria` a propósito: `npm ci && npm run dev:memoria` no
necesita ninguna tecnología externa. Los adaptadores reales exigen `PERSISTENCIA=postgres`
(el entorno rechaza la combinación con `memoria`), porque el outbox y la deduplicación de
eventos viven en la base. Con `CACHE_ADAPTADOR=redis`, Redis es la fuente de la posición
vigente y de su TTL, y el fanout del SSE viaja por pub/sub; con
`MENSAJERIA_ADAPTADOR=rabbitmq`, los eventos durables de M8 salen por el exchange
`taxii.eventos` y se consumen desde `taxii.m8.notificaciones`. El detalle de los contratos
está en [`docs/integraciones.md`](docs/integraciones.md) y [`docs/eventos.md`](docs/eventos.md),
y la operación, en [`docs/operacion.md`](docs/operacion.md).

### Inicio rápido automatizado

Desde un clon limpio, un solo comando prepara y arranca todo:

```bash
./scripts/iniciar.sh
```

El script:

1. Verifica Node.js 22.15+ y npm.
2. Crea `.env` desde `.env.example` si falta.
3. Detecta Docker (o Podman en su defecto) y levanta PostgreSQL.
4. Espera a que la base acepte conexiones.
5. Instala dependencias con `npm ci` si faltan.
6. Aplica migraciones y siembra los datos de prueba la primera vez.
7. Arranca la API con `npm run dev`.

Opciones útiles:

```bash
./scripts/iniciar.sh --prepare   # prepara todo pero no arranca la API
  ./scripts/iniciar.sh --reset     # borra la base y vuelve a sembrar
./scripts/iniciar.sh --prod      # arranca con npm start
MOTOR=podman ./scripts/iniciar.sh
```

También se puede ejecutar como `npm run start:local`. Al terminar, la base queda levantada;
para detenerla use `docker compose down` o `podman stop taxii-db`.

### Secuencia manual desde un clon limpio

```bash
git clone <URL_DEL_REPOSITORIO>
cd TaxII
cp .env.example .env
npm ci
docker compose up -d
npm run setup
npm test
npm run dev
```

La secuencia anterior instala las dependencias, levanta PostgreSQL, crea el esquema, carga
los datos de prueba, ejecuta todos los tests y arranca la API en modo desarrollo. Los valores
de `.env` son únicamente locales: no se deben subir secretos reales.

Para detener los servicios:

```bash
docker compose down
```

Para eliminar también los volúmenes locales de la base de datos:

```bash
docker compose down -v
```

### Levantar Redis y RabbitMQ (opcional)

Los dos brokers se ofrecen bajo el perfil `integraciones` de Compose y no se levantan por
omisión: `docker compose up` arranca sólo la base y la API.

```bash
docker compose --profile integraciones up -d   # levanta además redis y rabbitmq
```

Con los brokers arriba, los selectores reales se activan por configuración (ver
[Configuración](#configuración)):

```
CACHE_ADAPTADOR=redis
REDIS_URL=redis://localhost:6379
MENSAJERIA_ADAPTADOR=rabbitmq
RABBITMQ_URL=amqp://taxii:taxii@localhost:5672
```

RabbitMQ expone su consola de administración en `http://localhost:15672` (usuario y
contraseña `taxii`/`taxii`). `docker compose down` detiene también los servicios del perfil.

En CI, el trabajo `integraciones` levanta PostgreSQL, Redis y RabbitMQ y corre los tests que
exigen los adaptadores reales: `tests/integracion/cache-ttl-redis.test.js`,
`tests/integracion/mensajeria-rabbit.test.js`, `tests/integracion/outbox-pg.test.js` y la
verificación de `/ready` con dependencias. El comportamiento ante la caída de un broker y la
recuperación están en [`docs/integraciones.md`](docs/integraciones.md).

## Frontend web

El cliente SPA vive en [`web/`](web/) y usa SvelteKit 2 + Svelte 5 + TypeScript, Tailwind CSS,
Bits UI/shadcn-svelte, TanStack Query y Leaflet. Consume la API por `/api`: Vite la proxya al
backend en desarrollo y Nginx lo hará en producción.

```bash
# Terminal 1: backend sin Docker
npm run dev:memoria

# Terminal 2: frontend
cd web
npm ci
npm run dev
```

Abrir `http://localhost:5173`. Para probar dos roles a la vez (pasajero y chofer) conviene usar
dos pestañas o contextos de navegador separados: la sesión usa `sessionStorage` por pestaña.

El backend debe permitir el origen del cliente en `CORS_ORIGENES`. El valor de
`.env.example` ya incluye `http://localhost:5173` y `http://127.0.0.1:5173`; `npm run dev:memoria`
los agrega automáticamente. Vite usa `strictPort`, así que si 5173 está ocupado falla en lugar de
cambiar de puerto y romper CORS.

Comandos del frontend:

```bash
npm run check        # svelte-check + TypeScript estricto
npm run lint         # ESLint
npm run test         # Vitest + Testing Library + MSW
npm run build        # build estático en web/build/
npm run api:types    # regenera los tipos desde ../openapi.yaml
```

La documentación del cliente, sus decisiones de F0 y la estructura están en
[`web/README.md`](web/README.md).

## Comandos del proyecto

| Comando | Propósito |
|---|---|
| `npm run dev` | Arranca el servidor en desarrollo. |
| `npm run dev:memoria` | Arranca en memoria: sin Docker, sin PostgreSQL y sin `.env`. |
| `npm run start` | Arranca el servidor para ejecución normal/producción. |
| `npm run setup` | Crea el esquema y carga los datos de prueba. |
| `npm run seed` | Recarga los datos de prueba sin reinstalar dependencias. |
| `npm run crear-usuario` | Crea una cuenta con cualquier rol desde la terminal. Resuelve el arranque en frío. |
| `npm run demo` | Recorre el flujo completo contra un servidor en ejecución y narra cada paso. |
| `npm run carga` | Mide latencias p50/p95/p99 con 500 choferes reportando posición. |
| `npm test` | Ejecuta tests de dominio, integración, seguridad y concurrencia. Si `DATABASE_URL` está definida, también corre la integración contra PostgreSQL. |
| `npm run test:watch` | Ejecuta los tests en modo vigilancia. |
| `npm run test:e2e` | Ejecuta los tests de Playwright del frontend; en CI también contra contenedores. |
| `npm run lint` | Ejecuta el linter. |

Los tests de integración contra PostgreSQL requieren la base levantada y `npm run setup` aplicado.
Para ejecutarlos explícitamente:

```bash
docker compose up -d
npm run setup
DATABASE_URL=postgres://taxii:taxii@localhost:5432/taxii npm test
```

Sin `DATABASE_URL`, esos tests se omiten y el resto de la suite corre con adaptadores en memoria.

Los comandos de carga y medición se documentan junto con sus resultados en
[`docs/mediciones.md`](docs/mediciones.md).

### Probar la API

```bash
curl http://localhost:3000/health
curl -X POST http://localhost:3000/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"passenger1@taxii.test","contrasena":"Passenger123!"}'
```

El contrato OpenAPI se puede visualizar con cualquier herramienta compatible, por ejemplo:

```bash
npx @redocly/cli preview-docs openapi.yaml
```

La descripción de endpoints, códigos de error, idempotencia y permisos está en
[`docs/api.md`](docs/api.md).

### Módulo M3: conductor y vehículo

1. Registrar un usuario con rol `chofer` y obtener su token.
2. `PUT /conductores/me` para crear el perfil.
3. `POST /conductores/me/vehiculos` para dar de alta un auto o moto.
4. Registrar licencia, seguro y cédula con fecha de vencimiento (solo metadatos).
5. El administrador habilita al conductor y al vehículo por separado, con motivo auditable.
6. `PUT /conductores/me/disponibilidad` permite declararse disponible con el vehículo aprobado.

M4 comprueba la frescura de la posición (TTL) y M5 utilizará el puerto interno
`casosConductores.evaluarCandidato/reservar/ocupar/liberar` para prevenir que un
conductor acepte dos viajes. Al liberar, queda `no_disponible` hasta anunciar de nuevo
una posición válida y su disponibilidad. M6 deberá aportar los participantes de
un viaje finalizado para habilitar las calificaciones de clientes.

Los endpoints, ejemplos y requisitos RF-3.1 a RF-3.7 están documentados en
[`docs/api.md`](docs/api.md) y [`docs/trazabilidad.md`](docs/trazabilidad.md).

### Módulo M4: ubicación y disponibilidad

1. El conductor se conecta y se declara disponible (`PUT /conductores/me/disponibilidad`).
2. Reporta su posición con `PUT /ubicaciones/conductores/me`; se rechaza si está desconectado,
   si la posición es más antigua que la vigente o si la marca temporal es futura.
3. `GET /ubicaciones/conductores/me` devuelve la posición vigente; operadores y administradores
   pueden consultar la de cualquier conductor con `GET /ubicaciones/conductores/{usuarioId}`.
4. `GET /ubicaciones/cercanos` (sólo operadores por HTTP) devuelve candidatos cercanos por
   geohash + Haversine, filtrados por TTL y elegibilidad de M3, **sin coordenadas**.
5. `GET /ubicaciones/eta` estima distancia y duración; `POST /ubicaciones/geocodificar`
   resuelve direcciones con el proveedor simulado determinista.

### Módulo M5: solicitud y despacho

1. El pasajero estima el recorrido con `POST /despacho/estimaciones` (opcional).
2. `POST /despacho/solicitudes` crea la solicitud en estado `buscando` y emite de inmediato
   ofertas a los conductores cercanos elegibles. Un cliente no puede tener dos solicitudes
   activas a la vez.
3. El conductor consulta `GET /despacho/ofertas/me` y responde con
   `POST /despacho/ofertas/{ofertaId}/respuesta`. Ante aceptaciones concurrentes, exactamente
   uno queda asignado y el resto recibe `409` sin perder su turno.
4. El cliente o un operador pueden cancelar con `POST /despacho/solicitudes/{id}/cancelacion`
   mientras el viaje no haya comenzado; el conductor asignado se libera.
5. Si la ventana de búsqueda se agota sin candidatos, la solicitud pasa a `sin_conductores`.
6. `GET /despacho/solicitudes/{id}/eventos` devuelve la bitácora completa del despacho.

Las ofertas vencen por una tarea periódica, con independencia de que el conductor tenga la
aplicación abierta. La estrategia de bloqueos, el orden de adquisición y el riesgo residual
están en el [ADR 4](<docs/adr/ADR 4_ Resolución de la carrera de asignación.md>); los
requisitos RF-5.1 a RF-5.9 y las carreras Q-1 a Q-3 y Q-6, en
[`docs/trazabilidad.md`](docs/trazabilidad.md).

### Módulo M6: viajes y ciclo de vida

1. `POST /viajes` abre el viaje a partir de una solicitud ya asignada por M5. Lo llama el
   conductor asignado o un operador, y es idempotente respecto de la solicitud.
2. `POST /viajes/{id}/arribo` registra que el conductor llegó al punto de retiro.
3. El pasajero emite el código de inicio con `POST /viajes/{id}/codigo-verificacion`. Se
   guarda sólo su hash, así que la respuesta es la única vez que existe en claro.
4. `POST /viajes/{id}/inicio` arranca el viaje con ese código. Cinco intentos fallidos
   bloquean el inicio hasta que el pasajero emita uno nuevo.
5. `POST /viajes/{id}/finalizacion` cierra el viaje con distancia y duración, y libera al
   conductor.
6. Hay tres cancelaciones con reglas distintas: la del pasajero puede generar cargo, la del
   conductor devuelve la solicitud al despacho, y la de operación es la única admitida con el
   viaje en curso.
7. `GET /viajes/{id}/transiciones` devuelve el historial no destructivo, y
   `GET /viajes/{id}/eventos` publica las transiciones en vivo por SSE, con recuperación por
   `Last-Event-ID`.
8. `POST /viajes/{id}/pasajeros/cotizacion` y `POST /viajes/{id}/pasajeros` permiten que un
   acompañante consulte desvío, demora y precio, y se incorpore al viaje compartido. La
   capacidad del vehículo se congela al abrir el viaje y `GET /viajes/{id}/pasajeros` lista a
   todos los participantes.

Al entrar en funcionamiento M6, tres operaciones que respondían `503` empiezan a funcionar sin
cambios en su dominio: el historial de viajes del cliente (RF-2.5) y las calificaciones en
ambos sentidos (RF-2.6 y RF-3.7).

Las decisiones —estados, verificación de inicio, política de cargo, SSE y cómo se rompe el
ciclo de dependencias entre módulos— están en el
[ADR 8](<docs/adr/ADR 8_ Ciclo de vida del viaje y verificación de inicio.md>); las de viajes
compartidos, en el [ADR 9](<docs/adr/ADR 9_ Viajes compartidos, capacidad y reparto.md>). Los
requisitos RF-6.1 a RF-6.8 y VC-1 a VC-7, en [`docs/trazabilidad.md`](docs/trazabilidad.md).

### Probar la aplicación de punta a punta

Con el servidor levantado y la semilla cargada:

```bash
npm run demo
node scripts/demo.mjs --carrera 10
```

El script crea sus propios usuarios, recorre todo el flujo narrando cada paso, muestra la
asignación única con los rechazos de los perdedores, rechaza a propósito un código incorrecto
y se suscribe al SSE para que se vean los eventos a medida que llegan.

Funciona igual en los dos modos de ejecución. En memoria los usuarios de la semilla los crea
el propio arranque; contra PostgreSQL los carga `npm run seed`. La demo abre una sesión por
participante, así que `RATE_LIMIT_LOGIN_MAX` tiene que ser mayor que la cantidad de
conductores más dos; si no lo es, el script lo dice y explica qué corregir.

### Medir la tarea pesada

La tarea pesada del sistema es una ráfaga de viajes: 500 choferes reportando su posición
mientras 500 pasajeros piden un viaje **todos en el mismo instante**, y el despacho busca
candidatos para las 500 solicitudes a la vez. `scripts/carga.mjs` la reproduce y mide qué pasa.

> `npm run` pierde el separador `--` en PowerShell, así que los comandos con banderas van
> directo con `node`. Sin banderas, `npm run` anda igual.

```bash
node scripts/carga.mjs --propio --choferes 500 --pasajeros 500
```

Las 500 solicitudes salen en paralelo, sin espaciado entre ellas y sin reintentos. Eso es
deliberado: cualquier espera que el script meta entre viajes le regala al sistema un respiro
que en la aplicación real no existe, y entonces lo medido sería el espaciado del script en
lugar de cómo el sistema aguanta la sobrecarga con sus propios mecanismos.

Cada pasajero pide desde su propio punto, dispersos alrededor del origen igual que los
choferes. Si todos pidieran desde el mismo lugar, las 500 solicitudes ofertarían a los mismos
pocos choferes más cercanos y lo medido sería esa contención, inventada por el script; además
la búsqueda espacial, que es la tarea pesada, no se pondría a prueba.

Informa los percentiles p50/p95/p99 y el máximo de `POST /despacho/solicitudes`, cuántas de
las 500 terminan asignadas y cuánto tarda la ráfaga entera en resolverse, la latencia de
`/health` durante la ráfaga, y el lag del event loop, la CPU del proceso y la memoria leídos de
`GET /metricas`. El total se reconcilia: si alguna solicitud no aparece en ninguna fila, el
informe lo avisa. `--duracion-segundos` y `--repeticiones` gobiernan la ventana y la cantidad de
corridas, y `--salida` guarda las muestras crudas en JSON.

Los dos sondeos —el del chofer por sus ofertas y el del pasajero por su solicitud— son del
instrumento, no del sistema: un cliente real recibiría la oferta por push. Le suman un piso al
tiempo hasta la asignación, así que el informe los declara y los cuenta aparte.

Con `--propio` el script levanta la aplicación en su propio proceso, en memoria, con
`BCRYPT_COSTO=4` y arrancando las tareas periódicas de despacho: una sola terminal y nada que
instalar. El costo bajo de bcrypt es a propósito, porque la preparación crea 1000 cuentas
reales por HTTP y con el costo de producción lo que se mediría es bcrypt y no el sistema.

Para números absolutos hay que medir un servidor aparte, porque con `--propio` el generador
corre unos 1500 actores concurrentes en el mismo event loop que el servidor y se cobra parte
de la latencia:

```bash
# Terminal 1
BCRYPT_COSTO=4 RATE_LIMIT_LOGIN_MAX=100000 npm run dev:memoria
# Terminal 2
node scripts/carga.mjs --url http://localhost:3000 --choferes 500 --pasajeros 500
```

Tres parámetros del despacho gobiernan el resultado y conviene nombrarlos al informarlo:
`DESPACHO_OFERTAS_SIMULTANEAS` (cuántos choferes reciben oferta por solicitud),
`DESPACHO_OFERTA_TTL_MS` (cuánto vive una oferta) y `DESPACHO_VENCIMIENTOS_INTERVALO_MS`
(cada cuánto corre el job que vence ofertas y reoferta). Con los valores por omisión la
latencia sale bimodal: la mayoría se asigna en cientos de milisegundos, y la cola espera a que
venzan las ofertas de los choferes que otra solicitud se llevó.

`node scripts/carga.mjs --ayuda` lista el resto de las opciones. La hipótesis, los resultados y
la conclusión están en [`docs/mediciones.md`](docs/mediciones.md).

El guion completo, las pruebas manuales y la evidencia en base están en
[`docs/demostracion.md`](docs/demostracion.md).

La búsqueda geográfica, la política de retención y la estrategia de la tarea pesada están
documentadas en [`docs/adr/ADR 5_ Búsqueda geográfica, retención y tarea pesada.md`](<docs/adr/ADR 5_ Búsqueda geográfica, retención y tarea pesada.md>)
y los requisitos RF-4.1 a RF-4.7 en [`docs/trazabilidad.md`](docs/trazabilidad.md).

## Roles y usuarios de prueba

La autorización se verifica siempre en el servidor, tanto por rol como por pertenencia al recurso.
Los siguientes usuarios son datos de desarrollo y no son credenciales reales:

| Rol | Usuario | Contraseña | Alcance principal |
|---|---|---|---|
| Administrador | `admin@taxii.test` | `Admin123!` | Configura tarifas, zonas, parámetros y habilita choferes. |
| Operador | `operator@taxii.test` | `Operator123!` | Mesa de ayuda y back office: monitorea, cancela con motivo, reintegra y liquida. |
| Pasajero 1 | `passenger1@taxii.test` | `Passenger123!` | Solicita, cancela, sigue y consulta sus viajes. |
| Pasajero 2 | `passenger2@taxii.test` | `Passenger456!` | Prueba viajes compartidos con otro pasajero. |
| Chofer 1 | `driver1@taxii.test` | `Driver123!` | Se habilita, se conecta, recibe ofertas y conduce viajes. |
| Chofer 2 | `driver2@taxii.test` | `Driver456!` | Sirve para pruebas de competencia por asignación. |

El campo `role` nunca reemplaza la verificación de pertenencia: cambiar un identificador en la
URL o en el cuerpo de una petición no permite consultar ni modificar el recurso de otra persona.

### Qué puede hacer el operador

El enunciado lo define como soporte. En la implementación es el rol de mesa de ayuda y back
office, y alcanza bastante más que ver viajes:

**Monitoreo, sin modificar nada**

| Ruta | Para qué |
|---|---|
| `GET /operador/viajes` | Panel de viajes, con filtros por estado, chofer y cliente. |
| `GET /operador/solicitudes` | Panel de solicitudes en despacho. |
| `GET /ubicacion/conductores/:usuarioId`, `GET /ubicacion/cercanos` | Dónde está cualquier chofer. |
| `GET /conductores/:usuarioId` y sus vehículos, documentos y revisiones | Legajo del chofer. |
| `GET /clientes/:usuarioId`, `GET /clientes/:usuarioId/estado-cuenta` | Ficha del pasajero. |
| `GET /despacho/clientes/:usuarioId/solicitudes` | Historial de pedidos de un cliente. |

**Intervención sobre viajes y despacho**

| Ruta | Para qué |
|---|---|
| `POST /viajes/:viajeId/cancelacion-operador` | Cancelar con motivo, **incluso en curso**, que es lo que el pasajero no puede. |
| `POST /despacho/solicitudes/:solicitudId/ofertas` | Forzar una nueva ronda de ofertas. |
| `POST /despacho/solicitudes/desde-reserva` | Activar una solicitud reservada. |

**Cobros y liquidaciones (M7)**

| Ruta | Para qué |
|---|---|
| `GET /admin/tarifas/ordenes` | Historial completo de cobros. |
| `POST /admin/tarifas/ordenes/:ordenId/reintegros` | Devolver dinero, total o parcial. |
| `GET` y `POST /admin/tarifas/liquidaciones` | Liquidar períodos de un chofer. |
| `POST /admin/tarifas/liquidaciones/:liquidacionId/pago` | Pagar la liquidación (simulado). |

**Lo que no puede**, y es lo que lo separa del administrador: no lista ni crea cuentas
(`/admin/usuarios`), no bloquea usuarios (`PATCH /auth/usuarios/:id/estado`), no habilita
choferes ni vehículos (`PATCH /conductores/:usuarioId/habilitacion`) y no ve ni cambia los
parámetros de tarifa (`GET` y `PUT /admin/tarifas/parametros`). Puede devolver dinero, pero no
puede cambiar cuánto cobra el sistema.

### Crear cuentas

Hay tres caminos, y cuál corresponde depende del rol.

**Pasajeros y choferes** se registran solos, desde el formulario del cliente web o por API:

```http
POST /auth/registro
{ "email": "...", "nombre": "...", "contrasena": "...", "rol": "pasajero" }
```

Después de entrar, cada uno completa sus datos desde la interfaz: el chofer carga su perfil,
su vehículo y sus documentos, y queda a la espera de que un administrador lo habilite.

**Operadores y administradores** no pueden autoregistrarse. El registro público sólo admite
`pasajero` y `chofer` a propósito: si el cuerpo del pedido pudiera elegir el rol, cualquiera
se autoproclamaría administrador. Los crea un administrador que ya tenga sesión:

```http
POST /admin/usuarios
Authorization: Bearer <token-de-administrador>
{ "email": "...", "nombre": "...", "contrasena": "...", "rol": "operador" }
```

**El primer administrador** de una base recién migrada no puede salir de ahí, porque ese
endpoint exige uno previo. Para ese arranque en frío está el comando:

```bash
node src/crear-usuario.js --email admin2@taxii.test --nombre "Administrador Dos" --rol administrador
```

La contraseña se pide por teclado, sin eco, y se confirma. No se toma por argumento a
propósito: quedaría en el historial del shell y sería visible en la lista de procesos. Para
uso no interactivo, la variable `TAXII_CONTRASENA` la reemplaza.

El comando escribe por el mismo puerto `RepositorioUsuarios` y reutiliza las mismas
validaciones del dominio que los otros dos caminos, así que la cuenta queda idéntica. Requiere
`PERSISTENCIA=postgres`: en memoria los datos viven en el proceso y se perderían al salir.

## Alcance funcional

### Plataforma base

1. Registro y autenticación de pasajeros y choferes.
2. Perfil del chofer, vehículo y estado de habilitación otorgado por el administrador.
3. Disponibilidad del chofer y recepción periódica de su ubicación.
4. Solicitud de viaje con origen, destino y estimación de precio y tiempo.
5. Búsqueda geográfica de choferes cercanos y oferta con tiempo límite de aceptación.
6. Asignación de un viaje a un único chofer; un chofer no puede tener dos viajes activos.
7. Máquina de estados: `solicitado`, `asignado`, `chofer_en_camino`, `en_curso`, `finalizado`,
   `cancelado_por_pasajero`, `cancelado_por_chofer` y `sin_choferes_disponibles`.
8. Seguimiento en tiempo real mediante WebSocket o Server-Sent Events, con recuperación del
   estado después de una reconexión.
9. Cálculo server-side de la tarifa final, cobro simulado e historial de viajes.
10. Panel de operación para consultar viajes activos y cancelar con un motivo registrado.

### Variante C — Viajes compartidos

- Varios pasajeros pueden compartir un viaje cuando sus recorridos son compatibles.
- La compatibilidad se define mediante una regla explícita de desvío máximo y demora máxima,
  documentada en [`docs/modelo.md`](docs/modelo.md).
- El vehículo tiene una capacidad máxima y el sistema nunca puede superar ese límite.
- Cada pasajero ve su precio antes de confirmar y paga su parte según una regla documentada.
- El test concurrente cubre dos pasajeros intentando tomar el último lugar al mismo tiempo y un
  pasajero que intenta incorporarse mientras el vehículo ya está en camino.

## Consistencia, concurrencia e idempotencia

El sistema debe demostrar, con tests automatizados:

- Al menos cincuenta choferes aceptando el mismo viaje simultáneamente: exactamente uno tiene
  éxito y los demás reciben un rechazo claro.
- Cancelación del pasajero concurrente con la aceptación del chofer: el resultado es uno de los
  estados definidos por el dominio y nunca deja recursos ocupados sin viaje.
- Un chofer con un viaje activo no puede aceptar otro.
- La operación de viaje compartido no supera la capacidad del vehículo ni asigna dos veces el
  último lugar.
- Las operaciones que crean recursos o generan efectos externos aceptan `Idempotency-Key` y
  repetir la misma petición produce un solo efecto.

La estrategia elegida para resolver las carreras y el orden de los bloqueos se registra en un ADR.

## Rendimiento y tarea pesada

La tarea pesada obligatoria es simular al menos **500 choferes** enviando su ubicación cada dos
segundos durante varios minutos, mientras se buscan candidatos para nuevas solicitudes.

Se deben comparar una versión ingenua y la solución final, midiendo al menos:

- latencia p50, p95 y p99 del endpoint de solicitud;
- tiempo hasta la asignación;
- pedidos por segundo;
- lag máximo y p99 del event loop con `monitorEventLoopDelay`;
- CPU del proceso con `process.cpuUsage()`;
- memoria utilizada.

Cada escenario se ejecutó durante treinta segundos y se repitió tres veces. Las hipótesis, el
entorno, los comandos reproducibles, las tablas y la conclusión están en
[`docs/mediciones.md`](docs/mediciones.md). La versión con lotes se activa con
`UBICACION_INGESTA=lotes` y no se adoptó como valor por defecto porque la medición no confirmó la
hipótesis.

## Seguridad y observabilidad

- JWT para autenticación, con contraseñas protegidas mediante Argon2 o bcrypt.
- Autorización por recurso y por rol comprobada en el backend.
- Validación por esquema de cuerpos, parámetros, queries y encabezados; los campos desconocidos
  se rechazan.
- Tests contra prototype pollution, inyección SQL, acceso cruzado y límites de tasa.
- Rate limiting en login y endpoints costosos, con respuesta `429` informativa.
- Encabezados de seguridad y CORS restringido a orígenes configurados.
- Consultas SQL parametrizadas y `npm audit` sin vulnerabilidades altas o críticas sin justificar.
- Middleware único de errores, formato de error uniforme, correlation/request ID y sin stack traces
  ni mensajes crudos de la base de datos en las respuestas.
- Logs estructurados en JSON con `requestId`, `trace_id` y `span_id`, propagados mediante `AsyncLocalStorage` y OpenTelemetry.
- Telemetría OpenTelemetry opcional por OTLP/HTTP hacia Grafana Cloud: trazas, métricas y logs, con redacción de datos sensibles y muestreo configurable. Ver [`docs/observabilidad.md`](docs/observabilidad.md).
- `/health` informa que el proceso está vivo y `/ready` que puede atender pedidos.
- Configuración validada al arrancar y apagado ordenado ante `SIGTERM`.

## Arquitectura y tecnología

- **Runtime:** Node.js 22.15+ con OpenTelemetry JS opcional.
- **HTTP:** Express.
- **Base de datos:** PostgreSQL.
- **Caché y TTL:** Redis opcional (`CACHE_ADAPTADOR=redis`); en memoria, un map con expiración.
- **Mensajería:** RabbitMQ opcional (`MENSAJERIA_ADAPTADOR=rabbitmq`); en memoria, entrega en proceso.
- **Acceso a datos:** SQL directo mediante `pg`, con consultas parametrizadas.
- **Módulos:** ECMAScript Modules (ESM), configurado con `"type": "module"`.
- **Contenedores:** Docker Compose.
- **Arquitectura:** hexagonal, con dominio aislado de Express y PostgreSQL, puertos para
  dependencias externas, adaptadores reales y adaptadores falsos/en memoria para tests, y un único
  punto de composición.

La estructura esperada separa `src/dominio`, `src/infra/http`, `src/infra/db`,
`src/infra/externos`, `src/infra/memoria`, `src/config` y `src/composicion.js`.

## Documentación

### Decisiones existentes

- [ADR 1 — Adopción de ESM](<docs/adr/ADR 1_ Adopción de ECMAScript Modules (ESM) como sistema de módulos.pdf>).
- [ADR 2 — PostgreSQL y SQL directo](<docs/adr/ADR 2_ Estrategia de persistencia y acceso a datos con SQL puro sobre PostgreSQL.pdf>).
- [ADR 3 — JWT y autorización por recurso](<docs/adr/ADR 3_ Estrategia de autenticación con JWT y verificación de autorización por recurso.pdf>).
- [ADR 4 — Resolución de la carrera de asignación](<docs/adr/ADR 4_ Resolución de la carrera de asignación.md>).
- [ADR 5 — Búsqueda geográfica, retención y tarea pesada](<docs/adr/ADR 5_ Búsqueda geográfica, retención y tarea pesada.md>).
- [ADR 6 — Arquitectura distribuida y operación](<docs/adr/ADR 6_ Arquitectura distribuida del sistema.md>).
- [ADR 7 — Sesiones revocables y refresh rotativo](<docs/adr/ADR 7_ Sesiones revocables y refresh rotativo.md>).
- [ADR 8 — Ciclo de vida del viaje y verificación de inicio](<docs/adr/ADR 8_ Ciclo de vida del viaje y verificación de inicio.md>).
- [ADR 9 — Viajes compartidos](<docs/adr/ADR 9_ Viajes compartidos, capacidad y reparto.md>).
- [ADR 10 — Observabilidad con OpenTelemetry y Grafana Cloud](<docs/adr/ADR 10_ Observabilidad con OpenTelemetry y Grafana Cloud.md>).
- [Implementación y evidencia del ADR 6](docs/implementacion-adr-6.md) — qué decisiones están implementadas, cuáles son objetivo de TP2/TP3 y qué brechas quedan.
- [`docs/adr/`](docs/adr/) — índice y estado de los ADR.

### Documentos requeridos por la cátedra

- [`openapi.yaml`](openapi.yaml) — contrato OpenAPI 3.1 de los módulos M1 a M8.
- [`docs/api.md`](docs/api.md) — endpoints, códigos de respuesta, errores, idempotencia y roles.
- [`docs/trazabilidad.md`](docs/trazabilidad.md) — requisito → operación → regla → prueba.
- [`docs/adr/`](docs/adr/) — índice de decisiones, con alternativas descartadas.
- [`docs/mediciones.md`](docs/mediciones.md) — informe de medición de la carrera y la tarea pesada.
- [`docs/ataque.md`](docs/ataque.md) — bitácora de ataque cruzado y respuestas a hallazgos.
- [`docs/modelo.md`](docs/modelo.md) — entidades, invariantes, estados y diagrama del dominio.
- [`docs/eventos.md`](docs/eventos.md) — catálogo de eventos durables de M8 (RabbitMQ).
- [`docs/integraciones.md`](docs/integraciones.md) — Redis, RabbitMQ, outbox, readiness y degradación.
- [`docs/operacion.md`](docs/operacion.md) — ejecución con o sin brokers, DLQ, métricas y troubleshooting.
- [`docs/demostracion.md`](docs/demostracion.md) — guion de demostración, pruebas y evidencia.
- [`docs/observabilidad.md`](docs/observabilidad.md) — activación, Grafana Cloud, dashboards, troubleshooting y rollback.

### Planificación y enunciados

- [`docs/plan.md`](docs/plan.md) — reconciliación de enunciados, alcance, arquitectura, fases y backlog.
- [`docs/new_front_endpoints.md`](docs/new_front_endpoints.md) — requisitos de endpoints de listado para admin/operador e historial del chofer.
- [Enunciado del TP Final](docs/requisitos1.pdf) — requisitos y modalidad de entrega.
- [Enunciado del TP Integrador](docs/requisitos2.md) — módulos M1 a M9 y entregas incrementales.

## Entrega y checklist

Antes de entregar se debe verificar:

- [ ] El proyecto funciona desde un clon limpio siguiendo esta README.
- [ ] `npm test` ejecuta y aprueba todos los niveles de tests.
- [ ] Existe `.env.example` con todas las variables y sin secretos reales.
- [ ] Hay al menos seis ADR con alternativas, consecuencias y criterio de revisión.
- [ ] La carrera principal y la idempotencia están demostradas con tests concurrentes.
- [ ] La tarea pesada tiene versión ingenua, versión final y mediciones repetibles.
- [ ] La API rechaza accesos a recursos ajenos, prototype pollution e inyección.
- [ ] La bitácora de ataque cruzado y sus correcciones están documentadas.
- [ ] La entrega está marcada con el tag `entrega-final`.
- [ ] Todos los integrantes tienen commits distribuidos y revisiones mediante pull requests.
