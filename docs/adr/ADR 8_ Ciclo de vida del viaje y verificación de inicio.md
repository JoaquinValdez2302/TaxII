# ADR 8: Ciclo de vida del viaje y verificación de inicio

- **Estado:** Aceptado
- **Fecha:** 8 de noviembre de 2026
- **Módulos afectados:** M6 (viajes), M5 (despacho), M3 (conductores), M2 (clientes)
- **Requisitos:** RF-6.1 a RF-6.8, RF-2.5, RF-2.6, RF-3.7, Q-2, Q-6, Q-7

## Contexto

M6 es el módulo que convierte una asignación de despacho en un viaje con historia propia.
Es el último eslabón que faltaba para que el sistema tenga un flujo completo, y por eso
concentra varias decisiones que hasta ahora estaban diferidas:

1. Qué estados tiene un viaje y quién puede provocar cada transición (RF-6.1).
2. Cómo se verifica el inicio sin exponer datos sensibles (RF-6.4).
3. Quién decide si una cancelación genera cargo, dado que M7 no existe (RF-6.6).
4. Qué pasa con la solicitud de despacho cuando el conductor cancela (RF-6.7).
5. Cómo se publica el estado en tiempo real sin acoplar el dominio al transporte.

Además, M6 es el proveedor del puerto `ServicioViajes` que M2 y M3 ya consumen. Hasta hoy
ese puerto estaba cableado a `servicioViajesNoDisponible`, que responde `503`: el historial
de viajes del cliente (RF-2.5), la calificación del conductor (RF-2.6) y la calificación del
cliente por parte del conductor (RF-3.7) estaban implementadas pero inalcanzables. Al
implementar M6 esas tres operaciones pasan a funcionar sin que M2 ni M3 cambien una línea de
dominio, que es la prueba concreta de que los puertos estaban bien definidos.

## Decisión 1: estados y transiciones

Se adopta una máquina de estados con cuatro estados y dos de ellos terminales:

| Desde | Hacia | Quién | Condición | Requisito |
|---|---|---|---|---|
| `asignado` | `arribado` | conductor asignado | — | RF-6.3 |
| `arribado` | `en_curso` | conductor asignado | código emitido por el cliente y válido | RF-6.4 |
| `asignado` | `cancelado` | cliente, conductor u operador | — | RF-6.6, RF-6.7 |
| `arribado` | `cancelado` | cliente, conductor u operador | — | RF-6.6, RF-6.7 |
| `en_curso` | `finalizado` | conductor asignado | distancia y duración informadas | RF-6.5 |
| `en_curso` | `cancelado` | **sólo operador** | motivo obligatorio | RF-6.6 |

`finalizado` y `cancelado` son terminales: ninguna transición sale de ellos.

Decisiones deliberadas dentro de esta tabla:

- **El arribo es obligatorio antes del inicio.** `asignado → en_curso` no existe. Un viaje que
  empieza sin que el conductor haya declarado que llegó al punto de retiro no tiene un hito
  verificable de encuentro, y RF-6.4 exige una condición de verificación en ese momento.
- **Ni el cliente ni el conductor cancelan un viaje en curso.** Con el vehículo en movimiento,
  "cancelar" no describe lo que pasa: hay un recorrido parcial que debe liquidarse. Esa
  situación se resuelve finalizando el viaje con los datos reales o, si hubo un problema, con
  la intervención de un operador. Dejar que el conductor cancele en curso abriría la puerta a
  cerrar viajes sin registrar el recorrido.
- **Un solo estado `cancelado`, con `canceladoPor` y `motivoCancelacion`.** La alternativa era
  `cancelado_cliente` y `cancelado_conductor`. Se descarta porque duplica cada consulta y cada
  índice sobre estados terminales sin agregar información: el actor ya queda registrado en la
  fila y en el historial de transiciones. Q-2 pide "un solo estado terminal documentado" y
  esta forma lo cumple de manera más directa.

El nombre `finalizado` no es arbitrario: M2 y M3 ya comparan contra ese literal exacto antes
de permitir una calificación. Cambiarlo habría roto dos módulos ya entregados.

### Dónde vive la máquina de estados

Las transiciones permitidas se declaran como datos en `src/dominio/viajes/modelos.js`
(`TRANSICIONES`), no como una cadena de `if`. Cada caso de uso pide la transición al modelo y
el modelo decide. Así la tabla de arriba es verificable leyendo una sola constante, y agregar
un estado para la variante C o para M7 no obliga a revisar cada caso de uso.

## Decisión 2: verificación de inicio

El inicio exige un **código de un solo uso de seis dígitos**, que **emite el cliente** con
`POST /viajes/{id}/codigo-verificacion` y que el conductor presenta en
`POST /viajes/{id}/inicio`.

- El código **se guarda sólo como hash SHA-256**. Es un secreto de un solo uso y no hay ninguna
  razón para que una copia de la base lo revele.
- De ahí se sigue que **nadie puede volver a leerlo**: el código en claro existe una sola vez,
  como valor de retorno de la emisión. Esto descarta el diseño inicial, en el que el código se
  generaba al crear el viaje y el cliente lo consultaba en `GET /viajes/{id}`: con hash puro
  esa consulta es imposible, y guardarlo en claro para hacerla posible habría contradicho el
  punto anterior.
- **Emitirlo es del cliente, no del conductor ni del operador.** El viaje lo abre el conductor
  (decisión 7), así que si el código naciera con el viaje el conductor sería quien lo recibe,
  que es exactamente a quien no debe llegar. Que lo emita el cliente convierte el código en un
  acto de consentimiento: el viaje no puede iniciarse sin una acción deliberada del pasajero.
- **Cada emisión invalida la anterior** y reinicia el contador de intentos. Un cliente que
  vuelve a mirar su pantalla obtiene un código nuevo; el anterior deja de servir.
- Se permiten **cinco intentos fallidos**. Al sexto, el inicio queda bloqueado hasta que el
  cliente emita un código nuevo. Seis dígitos son 10⁶ combinaciones: sin límite, el conductor
  asignado podría iniciar el viaje por fuerza bruta sin que el pasajero esté presente. El
  contador vive en la fila del viaje y se incrementa de forma atómica.
- El desbloqueo es **del cliente**, que es el actor correcto: el atacante posible es el
  conductor, y el conductor no puede emitir. Por eso no hace falta un endpoint de operador
  para regenerar el código.
- El código **no codifica nada**: es aleatorio. No deriva del identificador del viaje, del
  cliente ni de la fecha, de modo que conocer un código no permite predecir otro.
- Como contrapartida, el conductor puede encontrarse con `CODIGO_NO_EMITIDO` si intenta
  iniciar antes de que el pasajero genere el código. Es el comportamiento buscado, y el mensaje
  de error lo dice con esas palabras.

RF-8.3 asigna a M8 la generación del QR. Esta decisión es compatible: M6 produce y valida el
secreto, y M8 lo envolverá en un QR temporal. El QR será una representación del código, no una
fuente de verdad distinta.

## Decisión 3: el cargo de cancelación y el puerto de tarifas

RF-6.6 pide registrar "el eventual cargo definido", pero las tarifas son RF-7.x y M7 no existe.

M6 **decide si corresponde cargo** y **no calcula importes**. La política es de M6 porque
depende del estado del viaje, que es su dominio:

> Corresponde cargo cuando el cliente cancela después de que el conductor declaró el arribo,
> o después de `VIAJES_GRACIA_CANCELACION_MS` desde la asignación. No corresponde cargo cuando
> cancela el conductor o un operador.

El importe se pide al puerto `ServicioTarifas`, con un adaptador local, determinista y
configurable (`crearServicioTarifasSimulado`). Se eligió esto por sobre un adaptador que
devuelva `503` porque el `503` dejaría el flujo de cancelación inutilizable y, en los hechos,
RF-6.6 sin demostrar. El adaptador simulado sigue exactamente el patrón ya usado en
`servicioMapasHaversine`: una implementación honesta detrás de un puerto, reemplazable en
`composicion.js` cuando llegue M7.

La respuesta registra `cargoCancelacion: { aplica, motivo, importe, moneda, origen }`, donde
`origen` dice qué adaptador produjo el importe. Un revisor puede ver de inmediato que el
número es simulado.

## Decisión 4: devolución de la solicitud al despacho

RF-6.7 pide que la cancelación del conductor "devuelva la solicitud al despacho cuando
corresponda". Esto obliga a agregar a M5 un puerto nuevo, `reabrirSolicitud`, que pasa la
solicitud de `asignada` de vuelta a `buscando`, limpia el conductor y el vehículo y extiende
la ventana de búsqueda.

- La reapertura ocurre **sólo si el viaje no había comenzado**. Un viaje en curso cancelado por
  un operador no vuelve al despacho: ese recorrido ya existió.
- El conductor que canceló **no vuelve a recibir oferta** por esa solicitud. No hace falta
  lógica nueva: `emitirOfertas` ya descarta a los conductores con oferta previa, y este
  conductor la tuvo.
- La reapertura queda registrada como evento `solicitud_reabierta` en la bitácora de M5, lo que
  obliga a una migración que amplíe la restricción `CHECK` de `despacho.eventos`.

El orden de llamadas en la cancelación del conductor es: reclamar el viaje en M6, liberar al
conductor en M3, reabrir la solicitud en M5. Se mantiene la regla del ADR 4 de no abrir
transacciones que crucen esquemas; si la reapertura falla, el viaje ya está cancelado y la
solicitud queda `asignada` a un conductor liberado, caso que la tarea de vencimientos de M5
cierra al agotarse la ventana. Es una inconsistencia acotada y visible, preferible a una
transacción distribuida.

## Decisión 5: tiempo real por SSE

`GET /viajes/{id}/eventos` publica el estado del viaje y la posición del conductor como
Server-Sent Events.

### Por qué SSE y no WebSocket

Las dos opciones resuelven el requisito. Se elige SSE porque el problema es más chico que lo
que un WebSocket trae consigo:

- **El flujo es unidireccional.** Todo lo que el cliente necesita mandar —emitir el código,
  cancelar, declarar arribo— ya son operaciones con semántica HTTP propia: idempotencia por
  `Idempotency-Key`, códigos de error del contrato, validación por esquema. Mover esas
  acciones a mensajes sobre un socket significaría reinventar ese andamiaje dentro del canal.
  Del servidor al cliente sólo van notificaciones, que es exactamente para lo que SSE existe.
- **La reconexión y la recuperación vienen resueltas.** SSE define `Last-Event-ID` como parte
  del protocolo: el cliente no tiene que inventar un mecanismo de resincronización ni el
  servidor un protocolo de *resume*. Con WebSocket habría que diseñarlo, documentarlo y
  probarlo, y es justo la parte donde se cometen los errores que dejan al cliente
  desincronizado sin que se note.
- **Es HTTP.** Atraviesa los mismos proxies, usa el mismo `Authorization: Bearer`, lo ve la
  misma instrumentación de OpenTelemetry y lo cubren los mismos middlewares de autorización
  por recurso. Un WebSocket necesitaría su propio camino de autenticación —y la tentación de
  pasar el token por query string, que es lo que se evita más abajo—, su propio manejo de
  *heartbeat* y su propia observabilidad.
- **Lo que se pierde se acepta.** SSE no sirve para canales bidireccionales de baja latencia
  ni para datos binarios, y el navegador limita las conexiones por origen en HTTP/1.1. Nada
  de eso aplica: un cliente sigue un viaje a la vez y los datos son JSON chico. Si en TP2
  aparece mensajería entre pasajero y conductor, ahí sí el WebSocket se gana el lugar.

### Qué se publica y cómo se recupera

- El cliente que se conecta recibe primero un evento `snapshot` con el estado actual **y la
  posición vigente del conductor**. Así no necesita hacer un `GET` previo ni adivinar qué se
  perdió.
- Las **transiciones** llevan como `id` el **número de secuencia por viaje**, un entero
  monótono guardado en el historial de transiciones. Un cliente que se reconecta con
  `Last-Event-ID` recibe desde el historial todo lo que ocurrió después de ese número, y luego
  se engancha al flujo vivo. La recuperación no depende de que el servidor haya guardado nada
  en memoria.
- La **posición del conductor** viaja en eventos `conductor_posicion` que **no llevan `id`**, y
  esa es la decisión que define su semántica. Una posición no es una transición: no se
  persiste, no consume número de secuencia y no se reproduce al reconectar. Las razones son
  tres. Primero, el volumen: una medición con 500 choferes reportando cada dos segundos generó
  cerca de 18.000 posiciones en 72 segundos, y escribirlas en el historial de transiciones lo
  convertiría en una bitácora de GPS. Segundo, si llevaran `id`, el navegador guardaría ese
  número como `Last-Event-ID` y al reconectar pediría desde una secuencia que no corresponde
  al historial de transiciones, que es lo único que ese número indexa. Tercero, y es lo
  decisivo: reproducir posiciones viejas no tiene ningún valor. Un cliente que estuvo
  desconectado dos minutos no quiere las sesenta posiciones que se perdió, quiere la actual.
- Por eso **la posición se recupera por el `snapshot` y sólo por ahí**. El contrato de
  reconexión completo es: el cliente reconecta mandando el `Last-Event-ID` de la última
  transición que vio; recibe un `snapshot` con el estado actual del viaje y la última posición
  conocida; recibe las transiciones que se perdió, en orden; y se engancha al flujo vivo. En
  ningún momento queda desincronizado, y no necesita hacer ninguna consulta extra.
- La posición llega **sólo mientras el viaje esté activo**. De un viaje cerrado el `snapshot`
  informa `posicionConductor: null`: dónde está el conductor después de terminar el viaje no es
  asunto de ese pasajero.
- **La autorización es la del viaje, no una nueva.** Los suscriptores pasan por el mismo
  `exigirAcceso` que el `GET` del viaje, así que publicar en el bus de un viaje no puede
  filtrarle la posición a un tercero. `GET /ubicaciones/conductores/{usuarioId}` sigue
  restringido a operador y administrador: un pasajero no puede consultar la posición de un
  conductor arbitrario, la recibe únicamente por el flujo de su propio viaje.
- **M4 no conoce los viajes.** M4 avisa cada posición guardada por el puerto `ServicioViajes`
  —el mismo reenviador diferido que ya rompe el ciclo de la decisión 6— y es M6 quien resuelve
  si ese conductor tiene un viaje activo. Un fallo del aviso no voltea el reporte de posición:
  la posición es el dato que alimenta la búsqueda de candidatos de M5, y el seguimiento es un
  añadido sobre un hecho ya consumado.
- El bus de eventos es **en proceso**. Con varias instancias detrás de un balanceador, un
  suscriptor sólo recibiría en vivo los eventos originados en su instancia. Es una limitación
  conocida y aceptada para TP1: la recuperación por `Last-Event-ID` la vuelve inocua, porque al
  reconectar el cliente lee el historial desde la base. En TP2, con Redis o RabbitMQ, el bus se
  reemplaza detrás del mismo puerto.
- La suscripción **exige el mismo `Authorization: Bearer` que el resto de la API**, y la
  autorización por recurso es idéntica a la del `GET` del viaje. No se admite el token por
  query string, que quedaría en los logs de acceso y en el historial del navegador. La
  consecuencia es que `EventSource` del navegador no sirve tal cual: el cliente de TP3 deberá
  usar `fetch` con streaming, o se agregará una cookie de sesión en su momento.

## Decisión 6: el ciclo de dependencias entre módulos

M2 y M3 dependen de `ServicioViajes` (M6). M6 depende de `ServicioConductores` (M3) para
liberar al conductor y de `ServicioDespacho` (M5) para leer la asignación y reabrir la
solicitud. M5 depende de M3. Hay un ciclo real: M3 → M6 → M3.

Opciones consideradas:

- **Que M6 no dependa de M3** y que la liberación del conductor la haga otra capa. Se descarta:
  moverla a la ruta HTTP sacaría una regla de negocio del dominio.
- **Eventos de dominio con un bus**, de modo que M6 publique `viaje_finalizado` y M3 reaccione.
  Es la solución correcta a largo plazo y es a donde apunta TP2, pero hoy agregaría un bus, su
  entrega garantizada y su observabilidad para resolver una sola llamada.
- **Una referencia diferida en el punto de composición** (elegida): `composicion.js` crea un
  reenviador de `ServicioViajes` con el adaptador `no disponible` como destino inicial, lo
  inyecta en M2 y M3, y una vez construido M6 reemplaza el destino. El ciclo se rompe en el
  cableado, no en el dominio.

El costo es una indirección explícita en un único archivo, con nombre propio
(`crearServicioViajesDiferido`) y un comentario que apunta a este ADR. El beneficio es que
ningún módulo de dominio conoce el ciclo, y que el día que exista el bus de eventos se cambia
sólo `composicion.js`.

## Decisión 7: creación del viaje, por arrastre y no por empuje

El viaje lo crea `POST /viajes` con `{ solicitudId }`, y puede llamarlo el conductor asignado o
un operador. M5 no notifica a M6 al asignar.

Se eligió el arrastre porque M5 ya expone `obtenerAsignacion` como puerto de lectura para M6, y
porque la alternativa —que M5 cree el viaje al asignar— pondría a M5 a depender de M6 y
agregaría una arista más al ciclo de la decisión 6.

La creación es **idempotente respecto de `solicitudId`**, garantizado por un índice único en el
esquema y no sólo por código: dos llamadas simultáneas sobre la misma asignación producen un
único viaje, y la segunda devuelve el existente (Q-6).

La contrapartida es que entre la aceptación de la oferta y la creación del viaje hay una
ventana en la que existe una solicitud `asignada` sin viaje. Es observable y no es dañina: el
conductor no está disponible para otra solicitud, y la creación del viaje es el primer paso del
conductor en la aplicación.

## Consecuencias

### Positivas

- El sistema tiene por primera vez un flujo completo, del registro a la finalización, probable
  de punta a punta.
- M2 y M3 dejan de responder `503`: historial y ambas calificaciones funcionan sin tocar su
  dominio. Es evidencia directa de que los puertos estaban bien trazados.
- La máquina de estados es una tabla de datos, auditable de un vistazo.
- El código de inicio está hasheado y con límite de intentos, y lo emite el pasajero: el inicio
  del viaje requiere su consentimiento explícito, no sólo la palabra del conductor.
- El SSE se recupera desde la base, así que no pierde transiciones aunque el proceso se
  reinicie. Las posiciones no se recuperan por diseño: la vigente llega en el `snapshot`.

### Negativas

- La referencia diferida es una indirección que hay que entender al leer `composicion.js`.
- El bus de eventos en proceso no sobrevive al escalado horizontal.
- El importe del cargo de cancelación es simulado hasta M7, y hay que decirlo en la defensa.
- Si la reapertura de la solicitud falla, queda una solicitud asignada a un conductor liberado
  hasta que la tarea de vencimientos la cierre.
- El inicio depende de una acción del pasajero, así que un pasajero que no emite el código
  bloquea el viaje. Es deliberado, pero hay que contarlo en la interfaz de TP3 para que el
  conductor entienda por qué no puede arrancar.
- El límite de cinco intentos permite que el conductor asignado bloquee el inicio de su propio
  viaje agotándolos. Queda registrado como `intento_fallido` en el historial, y el pasajero lo
  desbloquea emitiendo otro código.

## Criterio de revisión

1. Si la variante C necesita un estado intermedio para las incorporaciones de pasajeros, se
   amplía `TRANSICIONES` y se revisa esta tabla.
2. Si M7 define que el cargo de cancelación depende de la tarifa y no sólo del estado, la
   política de la decisión 3 se muda a M7 y M6 pasa a consultarla.
3. Si el despliegue deja de ser una sola instancia, el bus en proceso se reemplaza y se revisa
   la decisión 5.
4. Cuando exista el bus de eventos de TP2, la referencia diferida de la decisión 6 se elimina.

## Referencias

- `docs/plan.md`, secciones 4.1, 5.4 y 7 (fase 1).
- ADR 4: resolución de la carrera de asignación, de donde sale la regla de no cruzar esquemas
  en una transacción.
- ADR 6: arquitectura distribuida y propiedad de datos por módulo.
- `src/dominio/viajes/modelos.js`, constante `TRANSICIONES`.
- `src/dominio/viajes/servicio.js`, casos de uso de M6.
- `tests/dominio/viajes/servicio.test.js` y `tests/integracion/viajes.test.js`.

## Adenda M7 (21 de noviembre de 2026)

El corte 1a de M7 mantiene la decisión 3 en lo esencial: **M6 sigue decidiendo si corresponde
cargo** según el estado del viaje y `VIAJES_GRACIA_CANCELACION_MS`, y **M7 sólo pone el
precio**. La política no se muda a M7 porque depende del ciclo de vida, que es dominio de M6.

Cambios concretos:

- El adaptador local `crearServicioTarifasSimulado` se retiró. El puerto `ServicioTarifas` lo
  implementa ahora `crearServicioTarifas` (ver ADR 11).
- `calcularCargoCancelacion({ viaje, motivo })` conserva exactamente la forma
  `{ importe, moneda, origen, detalle }`; `origen` pasa de `tarifas-simulado` a `tarifas`.
- El importe se calcula con la versión vigente de `tarifas.parametros` y
  `viaje.estimacion.distanciaMetros`, con el tope configurado. `detalle.versionParametros`
  permite auditar qué versión lo produjo.
- El importe ya no es un número inventado por el adaptador, pero **el cobro real sigue
  pendiente** (RF-7.2, RF-7.3): `origen: "tarifas"` identifica el cálculo, no un pago.

La condición de revisión 2 sigue abierta: si en el futuro el cargo depende de la tarifa del
viaje y no sólo del estado, la política se revisa en M6 y M7.

