# ADR 3: Estrategia de autenticación con JWT y verificación de autorización por recurso

- **Estado:** Aceptado
- **Fecha:** 17 de octubre de 2026
- **Participantes:** Lucas Rabinovich, Ian Gabriel Hakanson, Joaquín Rubén Valdez

> **Nota de formato.** Este ADR existió primero como PDF. Se transcribió a Markdown el 30 de
> noviembre de 2026 para que fuera editable y revisable en el repositorio como los demás. El
> contenido es el del PDF; lo único agregado es la sección «Estado de la decisión al 30/11/2026»
> del final. El PDF queda como copia histórica.

## Contexto

El backend requiere un mecanismo seguro y escalable para identificar a los usuarios autenticados y
controlar el acceso a los diferentes endpoints de la API. La cátedra exige definir formalmente el
sistema de autenticación —JWT o sesiones basadas en cookies— y detallar cómo se garantiza la
autorización por recurso para evitar vulnerabilidades de acceso cruzado (IDOR / BOLA), donde un
usuario autenticado intente acceder o modificar recursos pertenecientes a otro usuario.

## Opciones consideradas

### 1. Sesiones basadas en cookies (con estado)

- **Ventajas:** ofrece revocación inmediata de sesiones eliminando el registro en el almacenamiento
  central —base de datos o caché— y protege contra ataques de XSS al utilizar cookies con las
  directivas `HttpOnly` y `Secure`.
- **Desventajas:** requiere mantener estado en el servidor, obligando a consultar la base de datos
  o un servidor de caché como Redis en cada petición para validar la sesión, y exige la
  implementación obligatoria de protecciones contra CSRF debido al envío automático de cookies por
  parte del cliente.

### 2. JSON Web Tokens (JWT) (sin estado)

- **Ventajas:** es una solución sin estado en el servidor; las afirmaciones del usuario, como su
  identificador y su rol, están firmadas criptográficamente dentro del token y se verifican
  mediante middleware en memoria, sin requerir consultas adicionales a la base de datos para la
  autenticación básica. Facilita la interoperabilidad con clientes móviles o arquitecturas
  desacopladas mediante el encabezado `Authorization: Bearer <token>`.
- **Desventajas:** dificulta la revocación inmediata de un token emitido antes de su fecha de
  expiración sin implementar mecanismos auxiliares, como una lista negra de tokens invalidados, e
  incrementa ligeramente el tamaño de los encabezados HTTP en cada solicitud.

## Decisión

Se decide adoptar **JSON Web Tokens (JWT)** para la autenticación de usuarios.

En cuanto a la autorización por recurso, se establece la regla estricta de que la pertenencia o el
permiso sobre el recurso **no se valida únicamente con el token ni con la interfaz de usuario**,
sino que se verifica directamente en la capa de aplicación en cada consulta. El identificador del
usuario autenticado se extrae del JWT validado y se contrasta explícitamente en las consultas a la
base de datos o en los casos de uso contra el dueño del recurso solicitado.

## Consecuencias

- **Lo que gana el sistema:** una arquitectura de autenticación desacoplada, ligera y altamente
  escalable, sin sobrecarga de lecturas de sesión en la base de datos para cada petición HTTP,
  sumada a una protección robusta contra accesos no autorizados a recursos ajenos al validar la
  propiedad del recurso en el servidor.
- **Lo que pierde el sistema:** la capacidad de invalidar de forma instantánea y nativa un token
  de acceso individual emitido a un usuario antes de que alcance su tiempo de expiración.
- **Qué queda más difícil de ahora en adelante:** controlar el cierre forzado de sesiones en
  tiempo real, lo que exige definir tiempos de expiración reducidos para el token de acceso, y
  mantener la disciplina de incorporar la verificación de propiedad del recurso en cada endpoint
  que reciba identificadores por parámetro de ruta o cuerpo de la solicitud.

## Qué nos haría cambiar de decisión

Requisitos de seguridad estrictos que exijan la invalidación instantánea e incondicional de
sesiones individuales desde un panel de administración, o la necesidad imperativa de almacenar
sesiones complejas en servidor que superen la capacidad práctica del payload de un JWT.

## Estado de la decisión al 30/11/2026

La decisión se aplicó, y la desventaja que este ADR aceptó —no poder revocar— terminó siendo
inaceptable para M1, que exige revocar credenciales y bloquear cuentas de inmediato (RF-1.5). Esa
tensión se resolvió sin dar marcha atrás con JWT: **el ADR 7 agregó sesiones revocables con
refresh rotativo**, que es el «mecanismo auxiliar» que esta sección anticipaba. El token de acceso
sigue siendo sin estado y de vida corta (`JWT_TTL_ACCESO_SEGUNDOS`, 15 minutos por omisión); lo
revocable es la sesión de refresco, que sí tiene estado en la base.

La regla de autorización por recurso se sostuvo y es verificable:

- La verificación está en los casos de uso del dominio, no en la ruta: `puedeConsultar`,
  `exigirPasajero`, `exigirPersonal` y las comprobaciones de pertenencia de cada módulo.
- Ningún endpoint acepta un `usuarioId` del cliente para decidir de quién son los datos: las
  rutas propias son `/me`, y las que reciben un identificador ajeno exigen rol de operador o
  administrador.
- La disciplina que este ADR señalaba como «más difícil» se cubrió con pruebas dedicadas: los
  catorce archivos de `tests/seguridad/` verifican, módulo por módulo, que un usuario autenticado
  no alcance el recurso de otro, con códigos como `SOLICITUD_AJENA`, `UBICACION_AJENA`,
  `ORDEN_AJENA` y `LIQUIDACION_AJENA`.
