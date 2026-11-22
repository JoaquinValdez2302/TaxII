import { parseArgs } from 'node:util';
import { exigirBanderasCompletas } from './infra/cli/argumentos.js';
import { cargarEntorno } from './config/entorno.js';
import { altaDeCuenta } from './dominio/identidad/casos-uso/comun.js';
import { ROLES_VALIDOS } from './dominio/identidad/Usuario.js';
import { crearPool } from './infra/db/pool.js';
import { crearRepositorioUsuariosPg } from './infra/db/identidad/repositorioUsuariosPg.js';
import { detallarError } from './infra/observabilidad/detallarError.js';
import { relojSistema } from './infra/relojSistema.js';
import { crearHasherBcrypt } from './infra/seguridad/hasherBcrypt.js';

/**
 * Alta de una cuenta desde la línea de comandos, con cualquier rol.
 *
 * Existe para resolver el arranque en frío: `POST /admin/usuarios` exige un administrador
 * autenticado, así que sobre una base recién migrada no habría forma de crear el primero.
 * Acá la autorización es el acceso al servidor y a `DATABASE_URL`, no un token.
 *
 * Llama a `altaDeCuenta`, la misma función del dominio que usan el registro público y el
 * alta administrativa, de modo que las validaciones, la normalización del email y el hasheo
 * de la contraseña son exactamente los mismos por los tres caminos.
 *
 * La contraseña no se toma por argumento a propósito: quedaría en el historial del shell y
 * sería visible en la lista de procesos. Se pide por teclado, sin eco, o por la variable de
 * entorno TAXII_CONTRASENA cuando hace falta automatizarlo.
 */

const USO = `Uso:
  node src/crear-usuario.js --email <email> --nombre "<nombre>" --rol <rol>

Roles: ${ROLES_VALIDOS.join(', ')}

La contraseña se pide por teclado. Para uso no interactivo, definí TAXII_CONTRASENA.`;

function pedirContrasena(etiqueta) {
  return new Promise((resolver, rechazar) => {
    const { stdin, stdout } = process;

    if (!stdin.isTTY) {
      rechazar(new Error(
        'No hay terminal interactiva para pedir la contraseña: definí TAXII_CONTRASENA.',
      ));
      return;
    }

    stdout.write(etiqueta);
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');

    let valor = '';

    const terminar = (error, resultado) => {
      stdin.removeListener('data', alEscribir);
      stdin.setRawMode(false);
      stdin.pause();
      stdout.write('\n');
      if (error) rechazar(error);
      else resolver(resultado);
    };

    const alEscribir = (tecla) => {
      for (const caracter of tecla) {
        if (caracter === '\r' || caracter === '\n') return terminar(null, valor);
        // Ctrl+C: cancelar sin dejar la terminal en modo crudo.
        if (caracter === '\u0003') return terminar(new Error('Cancelado.'));
        if (caracter === '\u007f' || caracter === '\b') {
          valor = valor.slice(0, -1);
          continue;
        }
        valor += caracter;
      }
      return undefined;
    };

    stdin.on('data', alEscribir);
  });
}

let entorno;
try {
  entorno = cargarEntorno();
} catch (error) {
  console.error(error.message);
  process.exit(1);
}

const OPCIONES = {
  email: { type: 'string' },
  nombre: { type: 'string' },
  rol: { type: 'string' },
  ayuda: { type: 'boolean', short: 'h' },
};

let opciones;
let posicionales;
try {
  ({ values: opciones, positionals: posicionales } = parseArgs({
    options: OPCIONES,
    allowPositionals: true,
  }));
} catch (error) {
  console.error(`${error.message}\n\n${USO}`);
  process.exit(1);
}

exigirBanderasCompletas({
  opciones: Object.keys(OPCIONES),
  posicionales,
  invocacionDirecta:
    'node src/crear-usuario.js --email admin2@taxii.test --nombre "Admin Dos" --rol administrador',
});

if (opciones.ayuda) {
  console.info(USO);
  process.exit(0);
}

const faltantes = ['email', 'nombre', 'rol'].filter((campo) => !opciones[campo]);
if (faltantes.length > 0) {
  console.error(`Faltan argumentos: ${faltantes.join(', ')}.\n\n${USO}`);
  process.exit(1);
}

if (!ROLES_VALIDOS.includes(opciones.rol)) {
  console.error(`Rol inválido: ${opciones.rol}.\n\n${USO}`);
  process.exit(1);
}

if (entorno.PERSISTENCIA !== 'postgres') {
  console.error('npm run crear-usuario requiere PERSISTENCIA=postgres.');
  console.error('Con PERSISTENCIA=memoria los datos viven en el proceso y se pierden al salir.');
  process.exit(1);
}

let contrasena;
try {
  contrasena = process.env.TAXII_CONTRASENA ?? await pedirContrasena('Contraseña: ');
  if (!process.env.TAXII_CONTRASENA) {
    const repetida = await pedirContrasena('Repetir contraseña: ');
    if (repetida !== contrasena) {
      console.error('Las contraseñas no coinciden.');
      process.exit(1);
    }
  }
} catch (error) {
  console.error(detallarError(error));
  process.exit(1);
}

const pool = crearPool(entorno);

try {
  const usuario = await altaDeCuenta(
    {
      repositorioUsuarios: crearRepositorioUsuariosPg(pool),
      hasher: crearHasherBcrypt(entorno.BCRYPT_COSTO),
      reloj: relojSistema,
    },
    {
      email: opciones.email,
      nombre: opciones.nombre,
      contrasena,
      rol: opciones.rol,
    },
  );

  console.info(`Cuenta creada: ${usuario.email} (${usuario.rol}), id ${usuario.id}.`);
} catch (error) {
  console.error(`Error al crear la cuenta: ${detallarError(error)}`);
  process.exitCode = 1;
} finally {
  await pool.end();
}
