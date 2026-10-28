# ADR 7: Sesiones revocables con refresh rotativo sobre JWT

- **Estado:** Aceptado
- **Fecha:** 28 de octubre de 2026
- **Participantes:** Joaquín Rubén Valdez, Ian Gabriel Hakanson, Lucas Rabinovich

## Contexto

El ADR 3 adoptó JWT para autenticación sin estado. Sin embargo, el módulo M1 exige revocar
credenciales y sesiones (RF-1.5), bloquear cuentas de inmediato y permitir cerrar sesión. Un JWT
puro no puede invalidarse antes de su expiración sin un mecanismo adicional. Además, el sistema
necesita refresh tokens de larga duración sin almacenar credenciales en texto plano.

Restricciones:

- Node.js 22, Express, PostgreSQL y SQL puro.
- El token de acceso se envía en `Authorization: Bearer`.
- No se pueden guardar tokens de refresco ni contraseñas en claro.
- El costo de verificar una sesión en cada pedido debe ser acotado.

## Opciones consideradas

### 1. JWT completamente stateless, sin tabla de sesiones

- **Ventajas:** ninguna consulta adicional por pedido; máxima simplicidad y escalabilidad horizontal.
- **Desventajas:** no permite revocación inmediata; un token robado sigue siendo válido hasta su
  expiración. Obliga a TTL muy cortos y a aceptar la ventana de riesgo.

### 2. Sesiones stateful con cookie HttpOnly

- **Ventajas:** revocación inmediata y sencilla; el token no queda accesible a JavaScript.
- **Desventajas:** requiere estado en servidor y protección CSRF; contradice la decisión del ADR 3 y
  complica clientes móviles o desacoplados.

### 3. JWT de acceso corto + sesión revocable + refresh opaco rotativo

- **Ventajas:** mantiene el token de acceso como JWT para autorización por rol; permite revocar de
  inmediato comprobando la sesión; el refresh se guarda hasheado, rota en cada uso y detecta
  reutilización. El costo es una lectura indexada por pedido autenticado.
- **Desventajas:** una consulta adicional a PostgreSQL por pedido protegido y una tabla que crece
  con las sesiones, sujeta a limpieza por expiración.

## Decisión

Se adopta la opción 3:

- El token de acceso es un JWT HS256 de 15 minutos con `sub`, `rol`, `sid`, `iss`, `aud`, `iat`,
  `exp` y `jti`.
- Cada login crea una fila en `identidad.sesiones` con un refresh opaco de 30 días, almacenado como
  hash SHA-256.
- El middleware de autenticación verifica la firma del JWT **y** que la sesión `sid` siga activa y
  que el usuario esté activo.
- El refresh rota de forma atómica: el hash anterior deja de ser válido en la misma sentencia que
  instala el nuevo.
- Logout, bloqueo de cuenta y recuperación de contraseña revocan las sesiones afectadas.

## Consecuencias

- **Gana el sistema:** revocación inmediata sin renunciar a JWT, refresh de larga duración sin
  almacenar secretos en claro, rotación con detección de reutilización y autorización por rol
  basada en el estado actual de la base, no en un claim viejo.
- **Pierde el sistema:** una consulta indexada a `identidad.sesiones` por pedido autenticado y la
  necesidad de limpiar sesiones expiradas.
- **Queda más difícil:** escalar horizontalmente sin compartir la base de sesiones; si en el futuro
  se separa identidad en otro servicio, la verificación deberá resolverse por API o caché.

## Qué nos haría cambiar de decisión

- Que la latencia de la verificación de sesión deje de cumplir la meta de rendimiento bajo la carga
  de 500 choferes, incluso con el índice por `usuario_id` y `refresh_hash`.
- La necesidad de validar identidad entre servicios sin acceso a la base de identidad, lo que
  llevaría a introspección con caché o a un proveedor OAuth 2.0 / OpenID Connect (RF-1.6).
