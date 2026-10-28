import { randomUUID } from 'node:crypto';
import { ErrorDeAutenticacion } from '../../errores.js';
import { normalizarEmail } from '../valores.js';

const HASH_FICTICIO = '$2b$12$nzGPOuBBpxBZfy9NrkwDvOgsdsQLGFRPWBNdBZ63osoBQA5.JfeQS';

export function crearAutenticar({
  repositorioUsuarios,
  repositorioSesiones,
  hasher,
  servicioTokens,
  reloj,
  ttlAccesoMs,
  ttlRefrescoMs,
}) {
  return async function autenticar({ email, contrasena }) {
    let emailNormalizado;
    try {
      emailNormalizado = normalizarEmail(email);
    } catch {
      throw credencialesInvalidas();
    }

    const usuario = await repositorioUsuarios.buscarPorEmailNormalizado(emailNormalizado);

    const hash = usuario?.hashContrasena ?? HASH_FICTICIO;
    const contrasenaValida = await hasher.verificar(contrasena, hash);

    if (!usuario || !contrasenaValida) {
      throw credencialesInvalidas();
    }

    if (!usuario.estaActivo()) {
      throw new ErrorDeAutenticacion('CUENTA_BLOQUEADA', 'La cuenta se encuentra bloqueada.');
    }

    const ahora = reloj.ahora();
    const sesionId = randomUUID();
    const refresco = servicioTokens.generarTokenOpaco();
    const expiraEn = new Date(ahora.getTime() + ttlRefrescoMs);

    await repositorioSesiones.crear({
      id: sesionId,
      usuarioId: usuario.id,
      hashRefresco: servicioTokens.hashToken(refresco),
      expiraEn,
      creadaEn: ahora,
      revocadaEn: null,
    });

    const acceso = await servicioTokens.firmarAcceso({
      usuarioId: usuario.id,
      rol: usuario.rol,
      sesionId,
    });

    return {
      usuario: usuario.aPublico(),
      tokens: {
        tipo: 'Bearer',
        acceso,
        refresco,
        expiraEnAcceso: new Date(ahora.getTime() + ttlAccesoMs).toISOString(),
        expiraEnRefresco: expiraEn.toISOString(),
      },
    };
  };
}

function credencialesInvalidas() {
  return new ErrorDeAutenticacion(
    'CREDENCIALES_INVALIDAS',
    'El email o la contraseña no son correctos.',
  );
}
