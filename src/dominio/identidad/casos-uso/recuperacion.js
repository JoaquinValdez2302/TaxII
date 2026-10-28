import { randomUUID } from 'node:crypto';
import { ErrorDeValidacion } from '../../errores.js';
import { normalizarEmail, validarContrasena } from '../valores.js';

export function crearSolicitarRecuperacion({
  repositorioUsuarios,
  repositorioRecuperacion,
  servicioTokens,
  notificador,
  reloj,
  ttlRecuperacionMs,
}) {
  return async function solicitarRecuperacion({ email }) {
    let emailNormalizado;
    try {
      emailNormalizado = normalizarEmail(email);
    } catch {
      return { enviado: true };
    }

    const usuario = await repositorioUsuarios.buscarPorEmailNormalizado(emailNormalizado);
    if (!usuario || !usuario.estaActivo()) {
      return { enviado: true };
    }

    const ahora = reloj.ahora();
    await repositorioRecuperacion.invalidarPendientesDeUsuario(usuario.id, ahora);

    const token = servicioTokens.generarTokenOpaco();
    await repositorioRecuperacion.crear({
      id: randomUUID(),
      usuarioId: usuario.id,
      hashToken: servicioTokens.hashToken(token),
      expiraEn: new Date(ahora.getTime() + ttlRecuperacionMs),
      usadoEn: null,
    });

    try {
      await notificador.enviar({ email: usuario.email, token });
    } catch {
      // La respuesta no debe revelar si el envío falló ni si la cuenta existe.
    }

    return { enviado: true };
  };
}

export function crearConfirmarRecuperacion({
  repositorioUsuarios,
  repositorioRecuperacion,
  repositorioSesiones,
  hasher,
  servicioTokens,
  reloj,
}) {
  return async function confirmarRecuperacion({ token, nuevaContrasena }) {
    const invalido = new ErrorDeValidacion(
      'TOKEN_RECUPERACION_INVALIDO',
      'El token de recuperación no es válido o ya expiró.',
    );

    if (typeof token !== 'string' || token.length === 0) {
      throw invalido;
    }

    const registro = await repositorioRecuperacion.buscarPorHash(
      servicioTokens.hashToken(token),
    );

    const ahora = reloj.ahora();
    if (!registro || registro.usadoEn || registro.expiraEn.getTime() <= ahora.getTime()) {
      throw invalido;
    }

    validarContrasena(nuevaContrasena, 'nuevaContrasena');
    const hashContrasena = await hasher.hashear(nuevaContrasena);

    const consumido = await repositorioRecuperacion.consumir(registro.id, ahora);
    if (!consumido) {
      throw invalido;
    }

    await repositorioUsuarios.actualizarHashContrasena(registro.usuarioId, hashContrasena, ahora);
    await repositorioSesiones.revocarTodasDeUsuario(registro.usuarioId, ahora);

    return { restablecida: true };
  };
}
