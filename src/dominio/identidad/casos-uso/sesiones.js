import { ErrorDeAutenticacion, ErrorDeAutorizacion, ErrorNoEncontrado } from '../../errores.js';
import { ROLES } from '../Usuario.js';

export function crearRenovarSesion({
  repositorioUsuarios,
  repositorioSesiones,
  servicioTokens,
  reloj,
  ttlAccesoMs,
  ttlRefrescoMs,
}) {
  return async function renovarSesion({ refresco }) {
    if (typeof refresco !== 'string' || refresco.length === 0) {
      throw refrescoInvalido();
    }

    const hashRefresco = servicioTokens.hashToken(refresco);
    const ahora = reloj.ahora();
    const sesion = await repositorioSesiones.buscarActivaPorHash(hashRefresco, ahora);

    if (!sesion) {
      throw refrescoInvalido();
    }

    const usuario = await repositorioUsuarios.buscarPorId(sesion.usuarioId);
    if (!usuario || !usuario.estaActivo()) {
      throw refrescoInvalido();
    }

    const nuevoRefresco = servicioTokens.generarTokenOpaco();
    const nuevaExpiracion = new Date(ahora.getTime() + ttlRefrescoMs);
    const rotada = await repositorioSesiones.rotar(
      sesion.id,
      hashRefresco,
      servicioTokens.hashToken(nuevoRefresco),
      nuevaExpiracion,
      ahora,
    );

    if (!rotada) {
      throw refrescoInvalido();
    }

    const acceso = await servicioTokens.firmarAcceso({
      usuarioId: usuario.id,
      rol: usuario.rol,
      sesionId: sesion.id,
    });

    return {
      usuario: usuario.aPublico(),
      tokens: {
        tipo: 'Bearer',
        acceso,
        refresco: nuevoRefresco,
        expiraEnAcceso: new Date(ahora.getTime() + ttlAccesoMs).toISOString(),
        expiraEnRefresco: nuevaExpiracion.toISOString(),
      },
    };
  };
}

export function crearCerrarSesion({ repositorioSesiones, reloj }) {
  return async function cerrarSesion({ sesionId }) {
    await repositorioSesiones.revocar(sesionId, reloj.ahora());
  };
}

export function crearRevocarSesiones({ repositorioUsuarios, repositorioSesiones, reloj }) {
  return async function revocarSesiones({ actor, usuarioId }) {
    const objetivo = usuarioId ?? actor.id;

    if (objetivo !== actor.id && actor.rol !== ROLES.ADMINISTRADOR) {
      throw new ErrorDeAutorizacion(
        'NO_PUEDE_REVOCAR_SESIONES_AJENAS',
        'Sólo un administrador puede revocar las sesiones de otro usuario.',
      );
    }

    const usuario = await repositorioUsuarios.buscarPorId(objetivo);
    if (!usuario) {
      throw new ErrorNoEncontrado('USUARIO_NO_ENCONTRADO', 'El usuario no existe.');
    }

    const revocadas = await repositorioSesiones.revocarTodasDeUsuario(objetivo, reloj.ahora());
    return { revocadas };
  };
}

function refrescoInvalido() {
  return new ErrorDeAutenticacion(
    'REFRESCO_INVALIDO',
    'La sesión no es válida o ya expiró. Inicie sesión nuevamente.',
  );
}
