# Guía de demostración — TaxII

> Estado: M1 a M6 y variante C implementados. M7 a M9 pendientes.
> Duración sugerida: 10 a 15 minutos.
> API local: `http://localhost:3000`.

Esta guía ordena la demostración para que se vea primero el recorrido funcional y después la
evidencia técnica: concurrencia, idempotencia, seguridad y persistencia.

## 1. Preparación

### 1.1 Requisitos

- Node.js 22.15+.
- Docker o Podman con Compose.
- Puerto `3000` libre para la API.
- PostgreSQL de TaxII disponible en el puerto configurado.

### 1.2 Variables importantes

Revisá `.env`:

```env
PERSISTENCIA=postgres
RATE_LIMIT_LOGIN_MAX=100
```

`RATE_LIMIT_LOGIN_MAX=100` evita el `429` cuando la demo abre varias sesiones. Si vas a mostrar
una carrera con varios conductores, agregá también:

```env
DESPACHO_OFERTAS_SIMULTANEAS=10
```

Reiniciá la API después de cambiarlas: el entorno se valida al arrancar.

El archivo `.env` debe usar finales de línea LF. Si fue creado o editado en Windows con CRLF:

```bash
sed -i 's/\r$//' .env
```

### 1.3 Levantar el entorno

Si ya está levantado, saltá este paso.

```bash
cd /raizDelProyecto
./scripts/iniciar.sh --reset
```

`--reset` borra el volumen de TaxII y vuelve a sembrar los usuarios de prueba. Si querés
conservar los datos, usá `./scripts/iniciar.sh` sin `--reset`.

Verificación:

```bash
docker compose ps
docker port taxii-db
curl http://localhost:3000/health
curl http://localhost:3000/ready
```

Esperado:

- `taxii-db` en estado `healthy`.
- `docker port taxii-db` muestra el puerto publicado, por ejemplo `0.0.0.0:5432->5432/tcp`.
- `/health` responde `{"estado":"vivo"}`.
- `/ready` responde `{"estado":"listo"}`.

Si `docker port taxii-db` no muestra nada, la API puede estar conectándose a otro PostgreSQL.
Revisá la sección de problemas comunes.

### 1.4 Usuarios de prueba

| Rol | Usuario | Contraseña |
|---|---|---|
| Administrador | `admin@taxii.test` | `Admin123!` |
| Operador | `operator@taxii.test` | `Operator123!` |
| Pasajero 1 | `passenger1@taxii.test` | `Passenger123!` |
| Pasajero 2 | `passenger2@taxii.test` | `Passenger456!` |
| Chofer 1 | `driver1@taxii.test` | `Driver123!` |
| Chofer 2 | `driver2@taxii.test` | `Driver456!` |

La demo automática crea sus propios pasajeros y conductores; sólo necesita que el administrador
de la semilla exista.

## 2. Guion recomendado

### Paso 1 — Mostrar que el servicio está listo

```bash
curl http://localhost:3000/health
curl http://localhost:3000/ready
```

Qué decir:

- `/health` demuestra que el proceso está vivo.
- `/ready` demuestra que las tablas de todos los módulos existen.
- La API corre en el host y PostgreSQL en Docker Compose.

### Paso 2 — Recorrido completo automático

```bash
npm run demo
```

La demo crea usuarios únicos y recorre:

1. Registro de pasajero y conductor.
2. Perfil del conductor, vehículo y documentación.
3. Habilitación del conductor y del vehículo por el administrador.
4. Disponibilidad y posición del conductor.
5. Estimación del recorrido.
6. Solicitud de viaje y emisión de ofertas.
7. Aceptación de la oferta y asignación única.
8. Apertura del viaje desde la asignación.
9. Suscripción SSE a los eventos del viaje.
10. Arribo del conductor.
11. Emisión del código por el pasajero.
12. Rechazo de un código incorrecto.
13. Inicio con el código correcto.
14. Finalización con distancia y duración.
15. Historial de transiciones.
16. Historial del cliente y calificaciones mutuas.

Al terminar debe imprimir:

```text
Demostración completa.
Viaje: ...
Solicitud: ...
Pasajero: ...
Conductor: ...
```

Qué mirar durante la salida:

- que sólo un conductor gane la asignación;
- que los perdedores reciban un rechazo explícito;
- que el código de verificación aparezca una sola vez;
- que el conductor no pueda leer el código;
- que el flujo SSE muestre las transiciones;
- que el historial y las calificaciones funcionen sin `503`.

### Paso 3 — Mostrar la carrera entre varios conductores

Si configuraste `DESPACHO_OFERTAS_SIMULTANEAS=10` y reiniciaste la API:

```bash
node scripts/demo.mjs --carrera 10
```

La demo crea diez conductores y muestra que exactamente uno gana. Sin cambiar
`DESPACHO_OFERTAS_SIMULTANEAS`, se crean diez conductores pero sólo se emiten tres ofertas por
ronda; la asignación sigue siendo única, pero la carrera no es de diez.

### Paso 4 — Mostrar concurrencia real contra PostgreSQL

```bash
node --test tests/integracion/despacho-pg.test.js
```

Este archivo incluye:

- Q-1: cincuenta conductores aceptan la misma solicitud;
- Q-2: cancelación concurrente con la aceptación;
- Q-6: dos solicitudes simultáneas del mismo cliente.

La prueba verifica el estado final en la base: una sola oferta aceptada, un solo evento de
asignación, un conductor ocupado y ningún conductor reservado sin solicitud.

### Paso 5 — Mostrar viajes compartidos y ciclo de vida

```bash
node --test tests/integracion/viajes-compartidos.test.js
node --test tests/integracion/viajes-pg.test.js
```

Cubren:

- cotización e incorporación de acompañantes;
- capacidad congelada al abrir el viaje;
- Q-4: dos acompañantes compiten por el último lugar;
- Q-5: no se incorpora un acompañante con el viaje ya iniciado;
- rechazo por ruta incompatible;
- acompañante que califica y queda libre al finalizar.

### Paso 6 — Mostrar seguridad y contrato de errores

```bash
node --test tests/seguridad/identidad.test.js
node --test tests/seguridad/clientes.test.js
node --test tests/seguridad/ubicacion-privacidad.test.js
node --test tests/contrato/errores.test.js
```

Se demuestra:

- límite de intentos de login;
- inyección SQL sin efecto;
- rechazo de contaminación de prototipos;
- autorización por recurso;
- privacidad de ubicación;
- cuerpo de error uniforme sin stack traces.

### Paso 7 — Mostrar la suite completa

```bash
npm test
```

Esperado: **0 fallidas y 0 omitidas**. El número total crece en cada incremento, así que no se
escribe acá: lo que se muestra es la última línea del resumen, `# fail 0`. Las pruebas contra
PostgreSQL se saltean solas si la base no está levantada, y una siembra de omitidas en esa
corrida significa que falta `docker compose up -d`, no que falte código.

## 3. Evidencia en la base de datos

Después de la demo, mostrar el estado persistido:

```bash
docker compose exec db psql -U taxii -d taxii -c \
  "SELECT estado, count(*) FROM viajes.viajes GROUP BY estado ORDER BY estado;"

docker compose exec db psql -U taxii -d taxii -c \
  "SELECT estado, count(*) FROM despacho.solicitudes GROUP BY estado ORDER BY estado;"

docker compose exec db psql -U taxii -d taxii -c \
  "SELECT count(*) AS acompanantes FROM viajes.pasajeros;"

docker compose exec db psql -U taxii -d taxii -c \
  "SELECT tipo, estado_anterior, estado_nuevo FROM viajes.transiciones ORDER BY creado_en DESC LIMIT 10;"
```

Qué muestra:

- viajes finalizados por la demo;
- solicitudes asignadas o canceladas;
- acompañantes incorporados;
- historial no destructivo de transiciones.

También se puede verificar la idempotencia:

```bash
docker compose exec db psql -U taxii -d taxii -c \
  "SELECT alcance, count(*) FROM identidad.idempotencia GROUP BY alcance ORDER BY alcance;"
```

## 4. Pruebas manuales opcionales

### 4.1 Login y token

```bash
curl -s -X POST http://localhost:3000/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"passenger1@taxii.test","contrasena":"Passenger123!"}'
```

Copiar `tokens.acceso` y guardarlo en una variable:

```bash
TOKEN='pegar-aquí-el-access-token'
```

### 4.2 Idempotencia en una mutación

Con un token de pasajero:

```bash
curl -i -X PUT http://localhost:3000/clientes/me \
  -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' \
  -H 'Idempotency-Key: demo-perfil-001' \
  -d '{"telefono":"+54 11 5555-1234"}'
```

Repetir exactamente la misma petición. La segunda respuesta debe incluir:

```text
idempotent-replayed: true
```

Si se cambia el cuerpo manteniendo la misma clave, debe responder
`409 CLAVE_IDEMPOTENCIA_REUTILIZADA`.

### 4.3 Error uniforme y request ID

```bash
curl -i http://localhost:3000/ruta-inexistente
```

Debe responder `404 RUTA_NO_ENCONTRADA`, con `requestId` en el cuerpo y en el encabezado
`x-request-id`.

### 4.4 Verificación de ubicación y privacidad

Con token de operador:

```bash
TOKEN_OPERADOR='pegar-aquí-el-access-token-del-operador'

curl -s http://localhost:3000/ubicaciones/cercanos \
  -H "Authorization: Bearer $TOKEN_OPERADOR"
```

La respuesta no debe incluir coordenadas exactas. Con token de pasajero, consultar la ubicación
de un conductor debe dar `403`.

### 4.5 Comprobación de la API en vivo

```bash
VIAJE_ID='pegar-aquí-el-id-del-viaje'

curl -N "http://localhost:3000/viajes/$VIAJE_ID/eventos" \
  -H "Authorization: Bearer $TOKEN"
```

El flujo debe comenzar con un evento `snapshot` y luego emitir las transiciones.

## 5. Checklist para la defensa

- [ ] `/health` y `/ready` responden.
- [ ] La demo completa termina con `Demostración completa`.
- [ ] Se observa un solo ganador en la asignación.
- [ ] La demo con `--carrera 10` muestra rechazos explícitos.
- [ ] Los tests de concurrencia PostgreSQL pasan.
- [ ] Los tests de viajes compartidos pasan.
- [ ] Se muestra el código de inicio sin que el conductor pueda leerlo.
- [ ] Se muestran las transiciones SSE.
- [ ] La base conserva viajes, pasajeros y transiciones.
- [ ] La suite completa termina sin fallos; con PostgreSQL disponible también pasan las pruebas
  `*-pg.test.js`.
- [ ] Se aclara que M7, M8, M9, proxy y Blue-Green son objetivos de TP2/TP3; las métricas,
  trazas y logs OpenTelemetry ya están implementados (ADR 10).

## 6. Problemas comunes

### La demo devuelve 429

El limitador de login cuenta por IP y ruta. Subir en `.env`:

```env
RATE_LIMIT_LOGIN_MAX=100
```

Reiniciar la API y volver a ejecutar `npm run demo`.

### La demo dice que no puede entrar como administrador

Cargar la semilla:

```bash
npm run seed
```

### La demo no encuentra conductores u ofertas

Revisar:

- que el conductor esté habilitado;
- que el vehículo esté habilitado;
- que el conductor esté disponible;
- que la posición esté vigente (TTL de 30 segundos por defecto);
- que la solicitud se haya creado dentro de la ventana de búsqueda.

### Error `28P01` al preparar

La API está conectándose a otro PostgreSQL o a un volumen con otra contraseña. Verificar:

```bash
docker compose ps
docker port taxii-db
```

Si `docker port taxii-db` no muestra el puerto publicado, hay otro PostgreSQL ocupando el puerto.
Opciones:

```bash
# Usar el PostgreSQL de Docker y liberar el puerto
sudo systemctl stop postgresql
./scripts/iniciar.sh --reset
```

o mover TaxII a otro puerto cambiando **las dos** variables en `.env`:

```env
POSTGRES_PORT=5433
DATABASE_URL=postgres://taxii:taxii@localhost:5433/taxii
```

### Error `invalid hostPort`

El `.env` tiene CRLF o el puerto tiene un valor inválido. Normalizar:

```bash
sed -i 's/\r$//' .env
```

### La base quedó en un estado raro después de varias demos

Reiniciar con un volumen limpio:

```bash
./scripts/iniciar.sh --reset
```

Esto es destructivo: elimina los datos locales de TaxII.

## 7. Cierre

Para detener la API: `Ctrl+C` en la terminal donde corre.

Para detener PostgreSQL:

```bash
docker compose down
```

Para borrar también los datos locales:

```bash
docker compose down -v
```
