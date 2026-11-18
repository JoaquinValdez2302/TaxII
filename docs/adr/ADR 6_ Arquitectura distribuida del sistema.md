# ADR 6: Arquitectura distribuida, monolito modular y operación

- **Estado:** Aceptado. Las decisiones marcadas como objetivo se implementan en TP2 y TP3.
- **Fecha:** 31 de octubre de 2026
- **Participantes:** Joaquín Rubén Valdez, Ian Gabriel Hakanson, Lucas Rabinovich

## Contexto

El sistema es el backend de una plataforma de viajes compartidos organizado en nueve módulos
funcionales: identidad, clientes, conductores y vehículos, ubicación, despacho, viajes, tarifas,
notificaciones y reservas. El código se desarrolla con Node.js 22, Express 5, PostgreSQL y Docker
Compose, con una arquitectura hexagonal en la que el dominio no depende de la infraestructura.

El equipo es pequeño y el producto debe evolucionar desde un núcleo funcional hasta una plataforma
con integraciones externas, mensajería, caché, observabilidad y despliegue reproducible. La cátedra
exige, además, resolver condiciones de carrera, garantizar idempotencia, exponer health checks,
correlacionar logs, contenerizar cada módulo y documentar las alternativas descartadas.

Este ADR consolida las decisiones de arquitectura distribuida que atraviesan todo el sistema. No
reemplaza al ADR 2, al ADR 3 ni al ADR 7: los complementa y define cómo conviven. Cada decisión
distingue entre lo que ya está implementado y lo que se adopta como objetivo verificable para las
siguientes fases.

## 1. Monolito modular frente a microservicios

### Opciones consideradas

- **Microservicios desde el inicio.** Cada módulo sería un servicio independiente, con su propio
  despliegue, base de datos y ciclo de vida. Gana la independencia de escalado y de equipos. Pierde
  la simplicidad: aparecen transacciones distribuidas, consistencia eventual, fallas de red,
  duplicación de infraestructura, contratos entre servicios y una carga operativa que un equipo de
  tres personas no puede sostener sin descuidar el dominio.
- **Monolito tradicional sin límites internos.** Un único proceso y una única base sin separación
  por módulos. Es simple de arrancar, pero mezcla responsabilidades, permite consultas cruzadas y
  vuelve muy costoso extraer un módulo cuando el sistema crezca.
- **Monolito modular.** Un único despliegue con nueve contextos delimitados, un esquema PostgreSQL
  por módulo, puertos y adaptadores, y un único punto de composición. Gana la consistencia
  transaccional y la simplicidad operativa, conservando límites explícitos. Pierde la independencia
  de despliegue y exige disciplina para no romper las fronteras entre módulos.

### Decisión

Se adopta un **monolito modular**. Cada módulo es dueño de su esquema y no consulta tablas de otro
módulo; la comunicación interna se realiza por casos de uso, puertos y adaptadores. El cableado se
concentra en `src/composicion.js`. Un módulo sólo se separará en un servicio cuando exista una razón
medida: necesidad de escalar de forma independiente, cadencia de despliegue distinta, equipo
dedicado, requisito regulatorio de aislamiento o un cuello de botella que no pueda resolverse dentro
del proceso.

### Consecuencias

- **Gana el sistema:** transacciones locales, una sola base para el núcleo, despliegue y depuración
  simples, y límites claros que permiten extraer módulos sin reescribir el dominio.
- **Pierde el sistema:** independencia de despliegue y de escalado por módulo; un fallo del proceso
  afecta a todos los contextos.
- **Queda más difícil:** mantener la disciplina de no cruzar esquemas, no compartir tablas y no
  importar infraestructura desde el dominio.

### Qué nos haría cambiar de decisión

Que un módulo necesite escalar o desplegarse con una cadencia incompatible con el resto, que el
equipo crezca hasta formar equipos independientes por contexto, o que una medición demuestre que el
proceso único es el cuello de botella del recorrido crítico.

## 2. Idempotencia y deduplicación

### Opciones consideradas

- **Sin idempotencia, confiar en el reintento del cliente.** Es la opción más simple, pero un
  reintento por timeout, una desconexión o un mensaje repetido puede crear dos viajes, dos cobros o
  dos activaciones.
- **Sólo restricciones únicas en la base.** Evita duplicados evidentes, pero no devuelve la misma
  respuesta, no cubre efectos externos y no protege operaciones de varios pasos.
- **Clave de idempotencia persistida.** Se registra `(alcance, clave)`, una huella SHA-256 del
  cuerpo, el estado `en_proceso` o `completada` y la respuesta original. La misma clave con la misma
  huella devuelve la respuesta guardada; con otra huella se rechaza; mientras está en proceso se
  responde con un conflicto reintentable. Gana seguridad ante reintentos y trazabilidad. Pierde
  almacenamiento y exige limpieza por TTL y disciplina del cliente para enviar el encabezado.

### Decisión

Se adopta la **clave de idempotencia persistida** para toda operación que crea recursos, cobra,
activa reservas o dispara efectos externos. El encabezado es `Idempotency-Key`, el alcance es la
operación lógica y la respuesta se conserva durante 24 horas por defecto. La reserva se hace con
una restricción única `(alcance, clave)`; una operación fallida libera la reserva para permitir el
reintento.

La idempotencia HTTP se complementa con dos defensas: restricciones únicas del dominio, como
`(cliente_id, viaje_id)` en calificaciones, y deduplicación de mensajes asíncronos por identificador
de evento o clave de negocio cuando se incorpore RabbitMQ en TP2. Un consumidor repetido no debe
volver a aplicar el efecto.

La implementación actual está en `src/dominio/idempotencia/servicio.js`,
`src/infra/http/idempotencia.js` y la migración `002_idempotencia.sql`. La misma clave con cuerpo
distinto produce `409 CLAVE_IDEMPOTENCIA_REUTILIZADA`; una operación en curso produce
`409 OPERACION_EN_PROCESO`. En las siguientes fases el alcance deberá incluir al actor cuando la
clave provenga de un cliente autenticado.

### Consecuencias

- **Gana el sistema:** reintentos seguros, una sola respuesta observable y protección contra dobles
  efectos aunque el cliente no sepa si la operación anterior terminó.
- **Pierde el sistema:** una tabla adicional, latencia de escritura y la necesidad de limpiar claves
  vencidas.
- **Queda más difícil:** definir correctamente el alcance de cada clave, manejar operaciones que
  combinan base de datos y efectos externos, y evitar que una clave quede bloqueada por un proceso
  que murió antes de liberar la reserva.

### Qué nos haría cambiar de decisión

Que aparezca un proveedor externo con su propia idempotencia y convenga delegarla, que el volumen de
claves haga insostenible el almacenamiento, o que se requiera garantía de efecto exactamente una vez
en lugar de efecto único observable.

## 3. Condiciones de carrera y control de concurrencia

### Opciones consideradas

- **Mutex en memoria de la aplicación.** Resuelve el caso de un único proceso, pero no protege entre
  instancias, se pierde al reiniciar y no coordina transacciones.
- **Bloqueo optimista con versión.** Es eficiente con baja contención, pero en la aceptación
  simultánea de cincuenta choferes genera muchas colisiones, reintentos y respuestas de conflicto
  que el usuario debe entender.
- **Bloqueo pesimista de fila dentro de una transacción.** `SELECT ... FOR UPDATE` serializa el
  acceso a los recursos críticos. Gana corrección y razonamiento simple bajo alta contención. Pierde
  concurrencia y exige transacciones cortas y un orden de bloqueo cuidadoso.
- **Nivel `SERIALIZABLE`.** Ofrece la mayor garantía, pero incrementa abortos y reintentos y es más
  costoso de operar como estrategia general.

### Decisión

Se adopta el **bloqueo pesimista de fila con transacciones PostgreSQL** para la asignación de viaje,
la toma del último lugar y la carrera entre cancelación y aceptación. La secuencia es siempre la
misma: bloquear primero el viaje, luego el chofer y después los recursos dependientes; cuando se
bloquean varias filas del mismo tipo, se ordenan por identificador. Dentro de la transacción se
vuelve a validar el estado, se actualiza y se confirma. Las restricciones únicas actúan como última
defensa: por ejemplo, un viaje activo por chofer y una única incorporación por asiento.

Los bloqueos se mantienen el menor tiempo posible, sin llamadas externas dentro de la transacción.
Ante `40P01` (deadlock) o `40001` (serialization failure) se reintenta un número acotado de veces con
espera aleatoria. Las operaciones no críticas pueden usar bloqueo optimista si la contención medida
lo justifica. La carrera obligatoria, los tests Q-1 a Q-5 y la incorporación de pasajeros de la
variante C se implementan en M5, M6 y VC.

### Consecuencias

- **Gana el sistema:** exactamente una asignación, un solo ganador del último lugar y estados
  terminales coherentes ante cancelación concurrente.
- **Pierde el sistema:** throughput en los recursos bloqueados y tolerancia a transacciones largas.
- **Queda más difícil:** elegir y documentar el orden de bloqueo, detectar interbloqueos, mantener
  transacciones cortas y probar los escenarios concurrentes contra una base real.

### Qué nos haría cambiar de decisión

Que la contención produzca una latencia inaceptable incluso con transacciones cortas, que aparezcan
deadlocks pese al orden determinista, o que la asignación deba coordinarse entre bases o servicios
distintos y ya no alcance un bloqueo local de PostgreSQL.

## 4. Health checks, balanceo y autorecuperación

### Opciones consideradas

- **Sin health checks.** El proceso puede estar vivo pero sin base de datos y el proxy le sigue
  enviando tráfico. La detección depende de que un usuario reporte el error.
- **Un único endpoint que verifica todo.** Si la base falla, el orquestador reinicia el proceso una
  y otra vez aunque el problema no esté en la aplicación. Liveness y readiness quedan confundidos.
- **Liveness y readiness separados.** `/health` indica que el proceso está vivo; `/ready` indica que
  puede atender pedidos porque sus dependencias críticas están disponibles. Gana un diagnóstico
  correcto y permite reiniciar o sacar de rotación según corresponda. Pierde simplicidad y exige
  definir qué dependencia es crítica y con qué timeout se consulta.

### Decisión

Se adoptan **liveness y readiness separados**. `/health` responde rápido y sólo comprueba el
proceso. `/ready` verifica las dependencias críticas con timeout acotado; hoy consulta que existan
las tablas de identidad y clientes, y en TP2 incorporará caché y mensajería con una política
explícita de degradación. Docker Compose usa healthchecks y la política de reinicio del orquestador
para autorecuperación. El servidor atiende `SIGTERM`, deja de aceptar conexiones nuevas, espera
hasta diez segundos y cierra el pool de base de datos.

Cuando haya más de una instancia, el balanceo se hará en el reverse proxy o en el orquestador. No se
usan sesiones pegajosas: el estado de sesión está en PostgreSQL y el token identifica la sesión, por
lo que cualquier instancia puede atender cualquier pedido. Los timeouts y reintentos acotados evitan
que una dependencia lenta bloquee indefinidamente al proceso.

### Consecuencias

- **Gana el sistema:** detección temprana de fallas, reinicio seguro, despliegues sin tráfico a
  instancias no listas y recuperación ordenada.
- **Pierde el sistema:** dos endpoints y configuración adicional por entorno.
- **Queda más difícil:** calibrar timeouts y decidir si una dependencia degradada debe sacar a la
  instancia de rotación o sólo reducir funcionalidad.

### Qué nos haría cambiar de decisión

Que el readiness provoque caídas en cascada cuando falla una dependencia no crítica, que el
orquestador requiera un contrato de salud distinto, o que la latencia de los chequeos afecte el
recorrido crítico.

## 5. Logs, métricas y trazas distribuidas

> **Actualización (ADR 10).** Esta sección conserva el análisis histórico. La decisión vigente
> reemplaza el endpoint Prometheus y la adopción futura de OpenTelemetry por instrumentación
> OpenTelemetry y exportación OTLP/HTTP directa a Grafana Cloud. Ver
> [ADR 10](<ADR 10_ Observabilidad con OpenTelemetry y Grafana Cloud.md>) y
> [`docs/observabilidad.md`](../observabilidad.md).

### Opciones consideradas

- **Logs de texto y medición manual.** Es lo más barato, pero no permite correlacionar pedidos,
  agregar métricas ni analizar percentiles con confianza.
- **Logs JSON con identificador de correlación y métricas propias.** Los logs se estructuran, se
  propagan por `AsyncLocalStorage` y las métricas se exponen para calcular p50, p95 y p99, pedidos
  por segundo, tiempo hasta la asignación, lag del event loop y memoria. Gana observabilidad
  suficiente con bajo costo. Pierde trazas completas entre servicios y exige instrumentación
  manual.
- **APM y trazas distribuidas desde el inicio.** Ofrece visibilidad profunda, pero agrega agente,
  backend de trazas, muestreo y costo operativo antes de que existan llamadas distribuidas.

### Decisión

Se adoptan **logs JSON estructurados** con fecha, nivel, mensaje, `requestId`, método, ruta, estado y
duración. La correlación se propaga mediante `AsyncLocalStorage` y se devuelve en `x-request-id`. No
se registran contraseñas, tokens, cuerpos sensibles ni datos personales innecesarios. El nivel se
controla por `LOG_LEVEL`.

Las métricas se exponen en un endpoint compatible con Prometheus en TP2, con histogramas para
p50/p95/p99, contadores de pedidos y errores, tiempo hasta la asignación, pedidos por segundo, lag
del event loop con `monitorEventLoopDelay` y uso de memoria. En TP3 se agregan alertas sobre
readiness, tasa de errores y latencia.

La traza se resuelve primero con `requestId` y, cuando existan integraciones entre servicios, se
propaga el estándar W3C `traceparent` y se incorpora OpenTelemetry. Los consumidores de mensajes
conservan el identificador de correlación en el sobre del evento. La implementación actual de logs
está en `src/infra/observabilidad/logger.js`, `contexto.js` y el middleware `requestId.js`.

### Consecuencias

- **Gana el sistema:** diagnóstico por pedido, mediciones reproducibles y una base común para los
  tests de carga y la defensa.
- **Pierde el sistema:** almacenamiento de logs y costo de instrumentación.
- **Queda más difícil:** mantener la correlación a través de mensajes y llamadas externas, aplicar
  retención y redacción, y evitar que el volumen de logs afecte el rendimiento.

### Qué nos haría cambiar de decisión

Que un incidente no pueda diagnosticarse con logs y métricas, que aparezcan llamadas distribuidas
que exijan trazas completas, o que la retención y el costo de observabilidad superen el beneficio
para el equipo.

## 6. API Gateway y reverse proxy

### Opciones consideradas

- **Exponer Express directamente.** Es lo más simple, pero deja en la aplicación TLS, límites de
  tamaño, timeouts de borde, cabeceras, rate limiting global y ruteo. La superficie pública queda
  acoplada al proceso.
- **Gateway completo tipo Kong, Envoy o un API Gateway cloud.** Ofrece ruteo avanzado, cuotas,
  transformación y autenticación centralizada. Agrega un componente crítico, configuración y costo
  operativo; para un monolito modular es una capa que todavía no se justifica.
- **Reverse proxy liviano con Nginx o Caddy.** Termina TLS, aplica timeouts, límites de cuerpo,
  cabeceras de seguridad, compresión, logs de acceso y un rate limit básico. Gana una separación
  clara entre borde y aplicación con poca complejidad. Pierde capacidades avanzadas de gateway y
  suma un componente a operar.

### Decisión

Se adopta un **reverse proxy liviano** como borde de la plataforma. La aplicación sigue siendo la
dueña de la autenticación, la autorización por recurso y la lógica de negocio; el proxy sólo resuelve
transporte, TLS, ruteo, timeouts, límites y observabilidad de borde. En desarrollo local se incluye
en el perfil de Compose cuando se pruebe el despliegue completo. `CONFIAR_EN_PROXY` habilita la
lectura correcta de la IP y el protocolo originales.

El rate limiting de login y operaciones costosas permanece en la aplicación, porque necesita
conocer la ruta y el usuario; el proxy puede agregar una cuota gruesa por IP como primera barrera.
Si en el futuro el monolito se divide, el proxy podrá rutear por módulo, pero no se adopta un
service mesh ni un gateway completo en esta etapa.

### Consecuencias

- **Gana el sistema:** un punto único de entrada, TLS y políticas de borde sin ensuciar el dominio.
- **Pierde el sistema:** simplicidad de despliegue y algo de latencia por el salto adicional.
- **Queda más difícil:** mantener la configuración del proxy alineada con las rutas y los límites de
  la aplicación.

### Qué nos haría cambiar de decisión

La necesidad de cuotas por cliente, transformación de contratos, múltiples backends, mTLS entre
servicios o un requisito de seguridad que no pueda resolverse con un proxy simple.

## 7. REST frente a gRPC

### Opciones consideradas

- **REST/JSON con OpenAPI.** Es universal, fácil de inspeccionar y probar, se integra con navegadores
  y clientes móviles y coincide con el contrato exigido por la cátedra. Tiene más sobrecarga de
  texto y no ofrece streaming nativo.
- **gRPC con Protocol Buffers.** Ofrece contratos binarios, menor sobrecarga, streaming y buen
  rendimiento entre servicios. Agrega tooling, generación de código, una curva de aprendizaje y un
  contrato que no es OpenAPI; para el volumen actual no compensa.
- **GraphQL.** Permite consultas flexibles por parte del cliente, pero complica caché, autorización
  por campo y control de consultas costosas; no es necesario para este dominio.

### Decisión

Se adopta **REST/JSON con OpenAPI 3.1** para la API pública y para las llamadas síncronas internas.
Los flujos asíncronos se resuelven con eventos, no con llamadas que bloquean al emisor. gRPC queda
como opción futura sólo si una medición demuestra que la latencia o el volumen entre servicios
justifican el costo, y siempre detrás de un puerto para no acoplar el dominio al transporte.

### Consecuencias

- **Gana el sistema:** un contrato legible, pruebas de contrato sencillas y compatibilidad con
  cualquier cliente.
- **Pierde el sistema:** eficiencia de serialización y streaming nativo.
- **Queda más difícil:** optimizar llamadas internas de alto volumen sin agregar un segundo
  protocolo.

### Qué nos haría cambiar de decisión

Que el volumen o la latencia entre servicios se conviertan en un cuello de botella medido, que se
requiera streaming bidireccional o que un socio externo imponga gRPC como contrato.

## 8. Docker Compose para un sistema distribuido

### Opciones consideradas

- **Un solo contenedor con todo.** Es fácil de ejecutar, pero no representa la separación entre
  aplicación, base, caché, mensajería y proxy; tampoco permite probar fallas parciales.
- **Docker Compose.** Define servicios, redes, volúmenes, variables, healthchecks y dependencias en
  un archivo reproducible. Gana una composición clara y un comando único para desarrollo y E2E.
  Pierde alta disponibilidad, autoescalado y recuperación entre hosts.
- **Kubernetes.** Ofrece orquestación, autoescalado y autorecuperación, pero su complejidad operativa
  y de aprendizaje excede el alcance del trabajo y del equipo.

### Decisión

Se adopta **Docker Compose** como composición de referencia para desarrollo local, pruebas de
integración y E2E. Cada servicio declara healthcheck, red, variables de entorno, volúmenes y, cuando
corresponde, límites de recursos y perfiles. Las imágenes se etiquetan con versión y digest; no se
depende de `latest`. `depends_on` usa condiciones de salud para no iniciar la API antes de que la
base esté lista. La configuración sensible se toma del entorno y no se versiona.

Compose no se presenta como orquestador de producción: no reemplaza un balanceador, no garantiza
alta disponibilidad entre máquinas y no escala solo. Si en TP3 se publica en un entorno cloud, podrá
usarse un orquestador administrado, pero los contratos, healthchecks e imágenes deben ser los mismos.

### Consecuencias

- **Gana el sistema:** reproducibilidad, un comando para levantar dependencias y una topología
  explícita para las pruebas E2E.
- **Pierde el sistema:** alta disponibilidad y elasticidad.
- **Queda más difícil:** mantener sincronizados los perfiles, las versiones de imágenes y los
  healthchecks a medida que crecen los servicios.

### Qué nos haría cambiar de decisión

La necesidad de ejecutar en varias máquinas, escalar automáticamente, exigir alta disponibilidad o
publicar la plataforma en un entorno cuyo estándar sea Kubernetes u otro orquestador.

## 9. OAuth 2.0/OIDC, JWT y autorización entre servicios

### Opciones consideradas

- **Sesiones opacas con cookie.** Permiten revocación inmediata y ocultan el token a JavaScript, pero
  requieren estado y protección CSRF, y contradicen la decisión del ADR 3 para clientes móviles y
  desacoplados.
- **Proveedor OIDC completo desde el inicio.** Keycloak, Auth0 u otro proveedor ofrecen SSO, claves
  rotadas y estándares maduros. Agregan infraestructura, configuración y un dominio de identidad
  externo que hoy no se necesita.
- **JWT HS256 con sesión revocable y compatible con OIDC.** Mantiene el token de acceso corto y la
  verificación de sesión del ADR 7, con claims estándar. Para servicio a servicio usa OAuth 2.0
  client credentials con tokens cortos y alcance limitado. Gana simplicidad y revocación sin renunciar
  a la interoperabilidad. Pierde la gestión automática de claves y el SSO que daría un IdP.

### Decisión

Se mantiene **JWT HS256 para el acceso de usuarios** con `sub`, `rol`, `sid`, `iss`, `aud`, `iat`,
`exp` y `jti`, junto con la sesión revocable del ADR 7. El token de acceso dura quince minutos y el
refresh es opaco, rotativo y almacenado como hash. La autorización por recurso se verifica en el
caso de uso, no sólo en el token.

Para las integraciones de TP2 se adopta **OAuth 2.0 client credentials** entre servicios: cada
consumidor recibe credenciales propias, obtiene un token corto con `aud` y `scope` y no reutiliza
tokens de usuario. Los secretos se configuran por entorno. Cuando exista un proveedor de identidad o
más de un servicio que deba confiar en tokens ajenos, se migrará a **OpenID Connect con RS256 y
JWKS**, manteniendo los mismos claims y la verificación de sesión donde corresponda.

### Consecuencias

- **Gana el sistema:** un modelo de identidad coherente, revocación inmediata, tokens de servicio
  acotados y un camino claro hacia OIDC sin reescribir los casos de uso.
- **Pierde el sistema:** gestión manual del secreto HS256 y ausencia de SSO.
- **Queda más difícil:** distribuir y rotar el secreto simétrico, y verificar tokens de servicios
  externos cuando haya más de un emisor.

### Qué nos haría cambiar de decisión

La incorporación de usuarios externos o SSO, la necesidad de que varios servicios validen tokens sin
compartir el secreto, un requisito de rotación de claves o una auditoría de seguridad que exija un
proveedor OIDC.

## 10. Blue-Green Deployment

### Opciones consideradas

- **Recrear en el lugar.** Es simple y no requiere infraestructura adicional, pero produce una
  interrupción y el rollback implica volver a desplegar.
- **Rolling deployment.** Mantiene disponibilidad y no duplica toda la capacidad, pero convive con
  dos versiones al mismo tiempo y exige compatibilidad de esquema y de contrato.
- **Blue-Green.** Se despliega la versión nueva en un entorno inactivo, se ejecutan smoke tests y se
  conmuta el tráfico del proxy. El rollback es inmediato: se vuelve al entorno anterior. Gana
  seguridad de release y reversión rápida. Pierde capacidad duplicada y exige migraciones de base
  compatibles con ambas versiones.
- **Canary deployment.** Se descarta explícitamente por las razones de la sección 11.

### Decisión

Se adopta **Blue-Green como estrategia objetivo de despliegue** para producción o entornos cloud.
No se implementa en TP1 ni en el desarrollo local; se documenta y se prueba en TP3 si existe un
entorno de despliegue real. La secuencia es: construir y versionar la imagen, levantar el entorno
inactivo, esperar readiness, ejecutar smoke tests, conmutar el proxy y conservar el entorno anterior
para rollback. Las migraciones siguen el patrón expand-contract: primero se agrega lo compatible,
luego se despliega el código y recién después se elimina lo obsoleto. Nunca se aplica una migración
destructiva antes de que ambas versiones puedan convivir.

### Consecuencias

- **Gana el sistema:** releases con rollback rápido y sin mezcla de versiones en el mismo pool.
- **Pierde el sistema:** el costo de duplicar capacidad durante el despliegue.
- **Queda más difícil:** diseñar migraciones compatibles con dos versiones y automatizar la
  conmutación y los smoke tests.

### Qué nos haría cambiar de decisión

Que el costo de duplicar capacidad sea inaceptable, que la base no permita migraciones compatibles,
o que el orquestador ofrezca rolling o canary con métricas y automatización suficientes para superar
el beneficio de Blue-Green.

## 11. Opciones descartadas explícitamente

- **CQRS: separar escritura y lectura.** Se descarta porque el sistema no tiene hoy una asimetría
  entre lecturas y escrituras que justifique dos modelos, ni necesita consistencia eventual. CQRS
  agregaría proyecciones, sincronización, duplicación de datos y una superficie de fallas nueva. Se
  revisaría si aparecen reportes pesados, una carga de lectura muy superior a la de escritura o la
  necesidad de modelos de consulta especializados.
- **Canary Deployment.** Se descarta porque requiere dividir tráfico, medir métricas por versión y
  automatizar la promoción, además de convivir con dos versiones. Con el volumen actual y sin un
  sistema de SLO maduro, Blue-Green ofrece rollback suficiente con menos complejidad. Se revisaría
  cuando existan varias instancias, métricas confiables y una necesidad real de liberación gradual.
- **Feature flags.** Se descartan porque agregan ramas de ejecución, flags obsoletos, una matriz de
  pruebas más grande y una superficie de error y de seguridad. Para el alcance actual alcanza con
  configuración por entorno y despliegues versionados. Se revisarían si se adopta trunk-based
  development con necesidad de liberar funcionalidad oculta o de experimentar por segmento.

## 12. Adopción por fases

- **TP1:** monolito modular, esquemas por módulo, idempotencia persistida, salud y readiness, logs
  JSON con `requestId`, apagado ordenado, JWT con sesión revocable y Compose con PostgreSQL y API.
- **TP2:** reverse proxy, endpoint de métricas, correlación `traceparent`, Redis y RabbitMQ,
  deduplicación de mensajes, client credentials entre servicios, timeouts y reintentos acotados, y
  Compose con la topología completa.
- **TP3:** procedimiento Blue-Green documentado y probado si hay entorno de despliegue, trazas
  OpenTelemetry si existen llamadas distribuidas, pruebas E2E sobre contenedores y revisión de este
  ADR con las mediciones de la tarea pesada.

## 13. Consecuencias globales

- **Gana el sistema:** un núcleo consistente y fácil de operar, límites claros para crecer, reintentos
  seguros, control de concurrencia verificable y un camino definido hacia la distribución.
- **Pierde el sistema:** la independencia de despliegue y escalado que darían los microservicios, y
  algo de simplicidad operativa por el proxy y la observabilidad.
- **Queda más difícil:** sostener la disciplina de fronteras, calibrar bloqueos y timeouts, limpiar
  claves de idempotencia, mantener migraciones compatibles y evitar que la observabilidad se vuelva
  más costosa que el beneficio que aporta.

## 14. Criterios de revisión globales

Este ADR se revisará si ocurre alguno de estos hechos:

- una medición muestra que el monolito no cumple la meta de latencia o throughput del recorrido
  crítico;
- el equipo crece y aparecen equipos independientes por módulo;
- se incorpora un proveedor de identidad o varios servicios deben validar tokens de distintos
  emisores;
- una dependencia externa exige un contrato, protocolo o estrategia de despliegue diferente;
- los incidentes de producción no pueden diagnosticarse con logs, métricas y correlación;
- el costo operativo de la topología supera el valor que aporta al producto.

## 15. Trazabilidad

- **RNF-02, RNF-04 y RNF-05:** monolito modular, un despliegue por módulo lógico y propiedad de datos
  por esquema (secciones 1 y 8).
- **RNF-08:** concurrencia sin doble asignación, doble activación, doble finalización ni doble cobro
  (sección 3).
- **RNF-09, RF-7.6 y VC-6:** idempotencia en operaciones críticas y consumidores (sección 2).
- **RNF-13:** timeouts, reintentos acotados y tratamiento explícito de indisponibilidad (secciones 3,
  4, 6 y 9).
- **RNF-14:** health checks, logs estructurados y correlación por solicitud, viaje o reserva
  (secciones 4 y 5).
- **RNF-16 y las mediciones de la tarea pesada:** percentiles, RPS, lag del event loop y memoria
  (sección 5).
- **RNF-18 y RNF-20:** portabilidad, composición reproducible y documentación de decisiones
  (secciones 8, 10 y este documento).

Evidencia actual en el repositorio: `src/composicion.js`, `src/infra/db/migraciones/`,
`src/dominio/idempotencia/servicio.js`, `src/infra/http/idempotencia.js`,
`src/infra/http/rutas/salud.js`, `src/servidor.js`, `src/infra/observabilidad/`,
`src/infra/seguridad/tokensJose.js`, `docker-compose.yml`, `openapi.yaml` y los ADR 2, 3 y 7.
