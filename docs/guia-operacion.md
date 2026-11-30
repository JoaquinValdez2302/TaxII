# Guía de operación, diagnóstico y defensa

Sucesor editable de `TaxII-Estructura-Implementacion-ADRs-Guia-Pruebas.pdf`.

> **Por qué este documento no es la transcripción completa del PDF.** Ese PDF tiene 85 páginas y
> es, por su propia portada, un documento *generado a partir del repositorio*: «las cifras y
> estados corresponden al corte indicado», 10 de noviembre de 2026, `HEAD d1fdac7`. Sus partes I y
> II repiten lo que ya vive —y se mantiene— en `README.md`, `docs/api.md`, `docs/modelo.md`,
> `docs/plan.md`, `docs/implementacion-adr-6.md` y los ADR. Transcribirlo entero habría creado una
> segunda copia de todo eso, y una copia se desincroniza: es exactamente lo que le pasó al PDF del
> ADR 5, que durante dieciocho días afirmó cosas que su propio `.md` ya había corregido.
>
> Así que acá está lo que el PDF tenía **y no existía en ningún otro lado**: la tabla de
> diagnóstico, las verificaciones rápidas y el checklist de demostración. Todo actualizado al
> estado actual. Para el resto, la tabla de abajo dice qué documento vivo es el dueño de cada
> capítulo.
>
> El PDF queda como registro histórico de ese corte. Está desactualizado en al menos cinco puntos
> conocidos: dice que `openapi.yaml` declara la versión `0.4.0` y 66 rutas (hoy `0.15.0` y 88
> rutas), habla de 236 pruebas, afirma que al cerrar un viaje el conductor queda `no_disponible`
> (hoy vuelve a `disponible`), cubre M1–M6 y los ADR 1–9 sin incluir M7 ni los ADR 10 y 11, y
> describe la carga manual de coordenadas en el cliente web como camino habitual.

## Dónde vive ahora cada capítulo del PDF

| Capítulos del PDF | Documento vivo |
|---|---|
| 1–2. Resumen y stack | `README.md` |
| 3. Estructura del repositorio | `README.md` y `AGENTS.md` |
| 4. Recorrido de una petición | `docs/api.md`; el cableado, en `src/composicion.js` |
| 5. Modelo de dominio y propiedad de datos | `docs/modelo.md` |
| 6. Módulos implementados | `README.md` (tabla de estado por módulo) |
| 7. Contratos entre módulos y ciclo de dependencias | `docs/modelo.md` y el ADR 8, decisión 6 |
| 8. Despliegue, configuración y operación | `README.md`, `.env.example`, `docker-compose.yml` |
| 9–18. ADR 1 a 9 y su evidencia | `docs/adr/*.md`, uno por decisión, más `docs/implementacion-adr-6.md` |
| 19. Matriz de trazabilidad | `docs/trazabilidad.md` |
| 20. Brechas, deuda y hoja de ruta | `docs/plan.md`, sección de riesgos |
| 21–22. Inicio rápido y variables | `README.md` y `.env.example` |
| 23. Usuarios y datos de prueba | `README.md`, y la siembra en `src/infra/semilla/` |
| 24–28. Convenciones y pruebas por módulo | `docs/demostracion.md` y `docs/recorrido-cli.md` |
| 29. Demo automática | `docs/demostracion.md` |
| 30–31. Diagnóstico y checklist | **este documento** |
| A. Inventario de endpoints | `openapi.yaml` y `docs/api.md` |
| D. Matriz de permisos | `docs/api.md`, una tabla de roles por módulo |
| F. Comandos rápidos | `README.md`, tabla de comandos |

## 1. Diagnóstico de problemas

| Síntoma | Causa probable | Solución |
|---|---|---|
| `JWT_SECRET debe tener al menos 32 caracteres` | Secreto corto o ausente | Usar un secreto de desarrollo de al menos 32 caracteres en `.env` |
| `DATABASE_URL es obligatoria cuando PERSISTENCIA=postgres` | Falta la URL, o se arrancó con PostgreSQL sin base | Crear `.env` desde `.env.example`, o usar `npm run dev:memoria` |
| `/ready` devuelve `503` | Migraciones no aplicadas o base caída | `npm run setup` o `npm run migrate`; revisar `docker compose ps` |
| `429 DEMASIADOS_INTENTOS` | Límite de intentos de login | Subir `RATE_LIMIT_LOGIN_MAX`, reiniciar y reintentar. No se baja en el servidor de la demo |
| El conductor no recibe ofertas | No está disponible, no tiene posición vigente, tiene documentos vencidos o está fuera del radio | Revisar `PUT /conductores/me/disponibilidad`, `PUT /ubicaciones/conductores/me`, la habilitación y el radio. **La causa más común con la semilla cargada es la posición vencida:** `UBICACION_TTL_MS` son 30 segundos, así que la posición que siembra `npm run setup` sirve para probar enseguida y no más. Durante una sesión de prueba, el chofer tiene que tener abierta `/chofer/ubicacion`, que reporta cada 5 s, o conviene subir `UBICACION_TTL_MS` |
| `409 CONDUCTOR_NO_CONECTADO` al reportar posición | El conductor no está conectado en M3 | `PUT /conductores/me/disponibilidad` con `conectado: true` |
| `409 POSICION_ANTIGUA` | `registradaEn` anterior a la posición vigente | Enviar una marca más nueva, u omitir `registradaEn` |
| `409 CODIGO_NO_EMITIDO` | El pasajero no emitió el código | `POST /viajes/{id}/codigo-verificacion` con el token del pasajero |
| `409 INICIO_BLOQUEADO` | Se agotaron los intentos de código | El pasajero debe emitir un código nuevo |
| `409 SOLICITUD_ACTIVA` | El pasajero ya tiene una solicitud activa | Cancelar la anterior o esperar a que cierre. Es un índice único parcial, no una validación de aplicación |
| `409 VIAJE_SIN_CAPACIDAD` | No quedan lugares | Usar otro viaje o esperar; la capacidad queda congelada al asignar |
| `409 CLIENTE_CON_VIAJE_ACTIVO` | El cliente ya participa de otro viaje | Finalizar o cancelar el viaje anterior |
| `409 RUTA_INCOMPATIBLE` | El desvío o la demora superan los máximos | Usar un origen o destino más cercano a la ruta actual, o ajustar `VIAJES_COMPARTIDO_DESVIO_MAXIMO_M` y `VIAJES_COMPARTIDO_DEMORA_MAXIMA_S` |
| `409 INCORPORACION_NO_PERMITIDA` | El viaje ya está en curso, o es terminal | Incorporar sólo en `asignado` o `arribado` |
| `403 ROL_INSUFICIENTE` | El rol no corresponde | Revisar la tabla de permisos del módulo en `docs/api.md` |
| `401 CUENTA_BLOQUEADA` | Un administrador bloqueó la cuenta | Reactivarla con `PATCH /auth/usuarios/{id}/estado` |
| `401 REFRESCO_INVALIDO` | Refresco reutilizado, revocado o vencido | Volver a iniciar sesión |
| `CORS` u `ORIGEN_NO_PERMITIDO` | El origen no está listado | Agregar el origen a `CORS_ORIGENES`, o usar una herramienta sin navegador |
| La aplicación no arranca por puerto ocupado | Otro proceso usa `PORT` | Cambiar `PORT` o detener el proceso |
| Los datos desaparecen al reiniciar | Modo memoria | Usar `PERSISTENCIA=postgres` |
| `npm run setup` falla | Base no disponible, o `PERSISTENCIA=memoria` | Levantar PostgreSQL y usar `PERSISTENCIA=postgres` |
| El cliente web dice «No se pudo conectar con el servidor» | El contenedor `web` no está levantado, o el puerto 3000 no llega a Windows | `docker compose up -d --build --wait` levanta todo, no sólo `api`. Si se usa `npm run dev`, verificar `curl http://127.0.0.1:3000/health` |
| Docker no responde | Motor detenido, o red de WSL colgada | Iniciar Docker Desktop. Si el contenedor está sano pero el puerto no responde desde Windows, `wsl --shutdown` —con dos guiones— y volver a levantar |
| Un `.ps1` o un `.sh` no corre | Falta el intérprete | Usar PowerShell para `.ps1` y WSL o Git Bash para `.sh`; los comandos sueltos están en el README |
| `npm run <script> -- --bandera` pierde los argumentos | PowerShell se come el `--` | Invocar el script con `node` directamente: `node scripts/taxii.mjs ...` |

### 1.1 Verificación rápida del entorno

```bash
node --version                    # debe ser 22.x
npm --version
docker compose version            # sólo para PostgreSQL
curl -sS "$BASE/health"
curl -sS "$BASE/ready"
```

### 1.2 Verificación rápida de la base

```bash
docker compose ps
docker compose exec -T db psql -U taxii -d taxii -c '\dt identidad.*'
docker compose exec -T db psql -U taxii -d taxii -c 'SELECT count(*) FROM identidad.usuarios'
```

## 2. Checklist de demostración y defensa

### 2.1 Antes de la demo

- [ ] Node.js 22 y dependencias instaladas (`npm ci`).
- [ ] Servidor levantado en el modo elegido.
- [ ] `/health` responde vivo y `/ready` responde listo.
- [ ] Datos de prueba sembrados: en memoria al arrancar, en PostgreSQL con `npm run setup`.
- [ ] `RATE_LIMIT_LOGIN_MAX` suficiente para la cantidad de sesiones que se van a abrir.
- [ ] Al menos un conductor con perfil, vehículo, documentos, habilitación, disponibilidad y
      posición. La siembra deja dos así; conviene confirmarlo con `GET /conductores/me`.
- [ ] Tokens de administrador, pasajero, conductor y operador guardados. El cliente de consola los
      maneja por alias: `node scripts/taxii.mjs sesion sesiones`.
- [ ] `openapi.yaml` abierto para mostrar el contrato.

### 2.2 Durante la demo

- [ ] Mostrar la estructura de carpetas y la separación dominio/infraestructura.
- [ ] Mostrar `src/composicion.js` y explicar la referencia diferida que rompe el ciclo M3↔M6.
- [ ] Mostrar una solicitud, las ofertas y la asignación única.
- [ ] Mostrar la bitácora de despacho.
- [ ] Mostrar el viaje, el arribo y el código de inicio.
- [ ] Mostrar que el código no se puede volver a leer: se guarda hasheado.
- [ ] Mostrar un intento fallido y el bloqueo por intentos.
- [ ] Mostrar el SSE con `snapshot` y eventos en vivo, en dos terminales o dos pestañas.
- [ ] Mostrar la incorporación de un acompañante y el reparto de la tarifa.
- [ ] Mostrar el historial y las calificaciones.
- [ ] Mostrar idempotencia con la misma clave: segunda llamada, misma respuesta, sin duplicar.
- [ ] Mostrar un rechazo de acceso cruzado.
- [ ] Mostrar el cobro simulado y un rechazo con `tok_rechazo_0000`.

### 2.3 Evidencia que conviene tener abierta

| Tema | Archivo |
|---|---|
| ADR 4 y la carrera de asignación | `docs/adr/ADR 4_ Resolución de la carrera de asignación.md` |
| ADR 5 y la tarea pesada | `docs/adr/ADR 5_ Búsqueda geográfica, retención y tarea pesada.md` y `docs/mediciones.md` |
| ADR 6 y el estado de lo distribuido | `docs/adr/ADR 6_ Arquitectura distribuida del sistema.md` y `docs/implementacion-adr-6.md` |
| ADR 8 y el ciclo de vida del viaje | `docs/adr/ADR 8_ Ciclo de vida del viaje y verificación de inicio.md` |
| ADR 9 y los viajes compartidos | `docs/adr/ADR 9_ Viajes compartidos, capacidad y reparto.md` |
| ADR 11 y las tarifas | `docs/adr/ADR 11_ Tarifas, cobros y liquidaciones.md` |
| Contrato | `openapi.yaml` y `docs/api.md` |
| Modelo | `docs/modelo.md` |
| Trazabilidad | `docs/trazabilidad.md` |
| Pruebas de concurrencia | `tests/concurrencia/asignacion.test.js` |
| Pruebas contra PostgreSQL | `tests/integracion/*-pg.test.js` |
| Demo y recorrido por consola | `scripts/demo.mjs`, `scripts/recorrido.ps1` |

### 2.4 Frases que conviene evitar

- *«Todo el ADR 6 está implementado.»* No: la parte distribuida y operativa es objetivo de TP2/TP3.
- *«El cobro es real.»* No: es simulado, con `origen: "tarifas-simulado"` y una tabla cerrada de
  tres tokens. La API nunca recibe número de tarjeta ni código de seguridad.
- *«El bus SSE escala horizontalmente.»* No: es en proceso. La recuperación por `Last-Event-ID` lo
  compensa dentro de una instancia.
- *«Las pruebas en memoria demuestran los índices únicos.»* No: demuestran la lógica. Los índices
  parciales y el `SELECT ... FOR UPDATE` se demuestran contra PostgreSQL.
- *«La idempotencia es obligatoria.»* No: hoy el encabezado `Idempotency-Key` es opcional. Es una
  brecha declarada.
- *«El modo lotes de la tarea pesada es la optimización final.»* No: se midió y **no** mejoró. La
  versión ingenua sigue siendo la configuración por omisión, y la hipótesis quedó refutada. Está
  en `docs/mediciones.md` y en la adenda del ADR 5.
- *«La fase de ataque cruzado está documentada.»* No se realizó. `docs/ataque.md` lo dice.

### 2.5 Cierre

El sistema demuestra el flujo funcional completo de **M1 a M7** y la variante C de viajes
compartidos: identidad con sesiones revocables, perfiles de cliente, conductores y vehículos con
habilitación, ubicación con TTL, despacho con ofertas y asignación única, ciclo de vida del viaje
con verificación de inicio, tarifas con cobros y liquidaciones simuladas, y las seis carreras de
concurrencia demostradas en memoria y contra PostgreSQL. M8 y M9 están fuera de alcance.
