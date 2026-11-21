import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { validarEntorno } from '../../src/config/entorno.js';
import { crearAplicacion, crearRepositoriosMemoria } from '../../src/composicion.js';
import { parametrosTarifaDesdeEntorno } from '../../src/infra/tarifas/parametrosDeEntorno.js';
import { crearHasherBcrypt } from '../../src/infra/seguridad/hasherBcrypt.js';
import { crearNotificadorMemoria } from '../../src/infra/memoria/notificadorMemoria.js';
import { Usuario } from '../../src/dominio/identidad/Usuario.js';

process.env.LOG_LEVEL = 'error';
process.env.OTEL_HABILITADO = 'false';
process.env.OTEL_SDK_DISABLED = 'true';

export async function crearAppDePrueba(overrides = {}, dependenciasExtra = {}) {
  const entorno = validarEntorno({
    NODE_ENV: 'test',
    PORT: '3000',
    PERSISTENCIA: 'memoria',
    JWT_SECRET: 'secreto-de-prueba-con-mas-de-32-caracteres-000',
    JWT_EMISOR: 'taxii-test',
    JWT_AUDIENCIA: 'taxii-test',
    JWT_TTL_ACCESO_SEGUNDOS: '900',
    JWT_TTL_REFRESCO_SEGUNDOS: '2592000',
    BCRYPT_COSTO: '4',
    CORS_ORIGENES: 'http://permitido.test',
    LOG_LEVEL: 'error',
    RATE_LIMIT_LOGIN_MAX: '100',
    RATE_LIMIT_LOGIN_VENTANA_MS: '60000',
    RECUPERACION_TTL_MS: '1800000',
    IDEMPOTENCIA_TTL_MS: '86400000',
    CONFIAR_EN_PROXY: 'false',
    ...overrides,
  });

  const repositorios = crearRepositoriosMemoria({
    parametrosTarifa: parametrosTarifaDesdeEntorno(entorno),
  });
  const hasher = crearHasherBcrypt(4);
  const notificador = crearNotificadorMemoria();

  const aplicacion = await crearAplicacion({
    entorno,
    dependencias: { repositorios, hasher, notificador, ...dependenciasExtra },
  });

  const servidor = aplicacion.app.listen(0);
  await once(servidor, 'listening');
  const { port } = servidor.address();

  return {
    ...aplicacion,
    servidor,
    entorno,
    repositorios,
    notificador,
    hasher,
    baseUrl: `http://127.0.0.1:${port}`,
    cerrar: async () => {
      await new Promise((resolve) => servidor.close(resolve));
      await aplicacion.cerrar();
    },
  };
}

export async function peticion(
  baseUrl,
  ruta,
  { method = 'GET', body, token, headers = {} } = {},
) {
  const encabezados = { ...headers };
  if (body !== undefined) {
    encabezados['content-type'] = 'application/json';
  }
  if (token) {
    encabezados.authorization = `Bearer ${token}`;
  }

  const respuesta = await fetch(`${baseUrl}${ruta}`, {
    method,
    headers: encabezados,
    body: body === undefined ? undefined : JSON.stringify(body),
  });

  const texto = await respuesta.text();
  let cuerpo = null;
  if (texto) {
    try {
      cuerpo = JSON.parse(texto);
    } catch {
      cuerpo = texto;
    }
  }

  return {
    estado: respuesta.status,
    cuerpo,
    encabezados: respuesta.headers,
  };
}

export async function crearUsuarioDirecto(
  repositorios,
  hasher,
  { email, contrasena = 'Password123!', nombre = 'Usuario de prueba', rol = 'pasajero' },
) {
  const ahora = new Date();
  const usuario = new Usuario({
    id: randomUUID(),
    email,
    nombre,
    rol,
    hashContrasena: await hasher.hashear(contrasena),
    estado: 'activo',
    creadoEn: ahora,
    actualizadoEn: ahora,
  });
  await repositorios.usuarios.guardar(usuario);
  return usuario;
}

export async function registrarYEntrar(app, { email, contrasena = 'Password123!', rol = 'pasajero' }) {
  const registro = await peticion(app.baseUrl, '/auth/registro', {
    method: 'POST',
    body: { email, nombre: 'Persona de prueba', contrasena, rol },
  });

  const login = await peticion(app.baseUrl, '/auth/login', {
    method: 'POST',
    body: { email, contrasena },
  });

  return {
    registro,
    login,
    usuario: login.cuerpo?.usuario,
    token: login.cuerpo?.tokens?.acceso,
    refresco: login.cuerpo?.tokens?.refresco,
  };
}
