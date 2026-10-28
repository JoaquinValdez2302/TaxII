import { ErrorDeAutenticacion } from '../../../dominio/errores.js';

export function crearAutenticar({
  servicioTokens,
  repositorioSesiones,
  repositorioUsuarios,
  reloj,
}) {
  return async function autenticar(req, _res, next) {
    try {
      const encabezado = req.get('authorization') ?? '';
      const [tipo, token] = encabezado.split(' ');

      if (tipo?.toLowerCase() !== 'bearer' || !token) {
        throw new ErrorDeAutenticacion(
          'TOKEN_REQUERIDO',
          'Debe enviar un token de acceso en el encabezado Authorization.',
        );
      }

      const datos = await servicioTokens.verificarAcceso(token);
      const sesion = await repositorioSesiones.buscarActivaPorId(
        datos.sesionId,
        reloj.ahora(),
      );

      if (!sesion) {
        throw new ErrorDeAutenticacion(
          'SESION_REVOCADA',
          'La sesión fue revocada. Inicie sesión nuevamente.',
        );
      }

      const usuario = await repositorioUsuarios.buscarPorId(datos.usuarioId);

      if (!usuario || !usuario.estaActivo()) {
        throw new ErrorDeAutenticacion(
          'CUENTA_BLOQUEADA',
          'La cuenta se encuentra bloqueada o no existe.',
        );
      }

      req.autenticacion = {
        usuarioId: usuario.id,
        rol: usuario.rol,
        sesionId: sesion.id,
      };
      req.usuario = usuario;

      next();
    } catch (error) {
      next(error);
    }
  };
}
