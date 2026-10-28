import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { SignJWT, jwtVerify } from 'jose';
import { ErrorDeAutenticacion } from '../../dominio/errores.js';

export function crearServicioTokens({ secreto, emisor, audiencia, ttlAccesoSegundos }) {
  const clave = new TextEncoder().encode(secreto);

  return {
    async firmarAcceso({ usuarioId, rol, sesionId }) {
      return new SignJWT({ rol, sid: sesionId, tipo: 'acceso' })
        .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
        .setSubject(usuarioId)
        .setIssuer(emisor)
        .setAudience(audiencia)
        .setIssuedAt()
        .setJti(randomUUID())
        .setExpirationTime(`${ttlAccesoSegundos}s`)
        .sign(clave);
    },

    async verificarAcceso(token) {
      try {
        const { payload } = await jwtVerify(token, clave, {
          algorithms: ['HS256'],
          issuer: emisor,
          audience: audiencia,
        });

        if (
          payload.tipo !== 'acceso' ||
          typeof payload.sub !== 'string' ||
          typeof payload.sid !== 'string' ||
          typeof payload.rol !== 'string'
        ) {
          throw new Error('Claims incompletos');
        }

        return {
          usuarioId: payload.sub,
          rol: payload.rol,
          sesionId: payload.sid,
        };
      } catch {
        throw new ErrorDeAutenticacion(
          'TOKEN_INVALIDO',
          'El token de acceso no es válido o expiró.',
        );
      }
    },

    generarTokenOpaco() {
      return randomBytes(48).toString('base64url');
    },

    hashToken(token) {
      return createHash('sha256').update(token).digest('hex');
    },
  };
}
