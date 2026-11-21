import { ErrorDeValidacion } from '../../errores.js';
import { ROLES_AUTORREGISTRO } from '../Usuario.js';
import { altaDeCuenta } from './comun.js';

/**
 * Registro público (`POST /auth/registro`). Sólo admite los roles de autorregistro: dejar
 * que el cuerpo del pedido elija `operador` o `administrador` sería permitir que cualquiera
 * se autoproclame personal, que es la escalada de privilegios más barata que existe. Las
 * cuentas con rol elevado se crean desde `POST /admin/usuarios`, o con
 * `npm run crear-usuario` cuando todavía no hay ningún administrador.
 */
export function crearRegistrarUsuario({ repositorioUsuarios, hasher, reloj }) {
  return async function registrarUsuario({ email, nombre, contrasena, rol }) {
    if (!ROLES_AUTORREGISTRO.includes(rol)) {
      throw new ErrorDeValidacion(
        'ROL_NO_PERMITIDO',
        'Sólo es posible registrarse como pasajero o chofer.',
        [{ campo: 'rol', mensaje: `Valores permitidos: ${ROLES_AUTORREGISTRO.join(', ')}.` }],
      );
    }

    return altaDeCuenta(
      { repositorioUsuarios, hasher, reloj },
      { email, nombre, contrasena, rol },
    );
  };
}
