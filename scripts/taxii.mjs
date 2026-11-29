#!/usr/bin/env node
/**
 * Cliente de consola de TaxII: hace por comandos todo lo que hace el frontend.
 *
 * Existe por dos motivos. Uno es la demostración: la sección 1.4 del enunciado acepta una
 * colección de requests en lugar de interfaz, y esto es esa colección en forma ejecutable, sin
 * depender de que el navegador y el frontend estén levantados. El otro es que cada acción queda
 * como una línea copiable y repetible, que es lo que se necesita para mostrar una carrera, una
 * idempotencia o un rechazo de autorización delante de alguien.
 *
 * La sesión se guarda en `.taxii-sesion.json` (ignorado por git) para que no haya que pegar el
 * token en cada llamada, igual que el navegador guarda la suya. Se pueden tener varias sesiones
 * abiertas a la vez —un pasajero, un chofer, un operador— y alternar con `usar`.
 *
 *   node scripts/taxii.mjs                          lista todos los comandos
 *   node scripts/taxii.mjs login --email a@b.c --contrasena X
 *   node scripts/taxii.mjs pasajero pedir --origen -34.60,-58.38 --destino -34.58,-58.39
 *   node scripts/taxii.mjs chofer ofertas
 *
 * Conviene invocarlo directo con `node` y no con `npm run`: en PowerShell npm se come el `--`
 * y las banderas nunca llegan. Si pasa, el script lo detecta y lo dice.
 */

import { randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { exigirBanderasCompletas } from '../src/infra/cli/argumentos.js';

const ARCHIVO_SESION = new URL('../.taxii-sesion.json', import.meta.url);
const URL_BASE = process.env.TAXII_URL ?? 'http://127.0.0.1:3000';

// ───────────────────────────── sesión en disco ─────────────────────────────

async function leerSesion() {
  try {
    return JSON.parse(await readFile(ARCHIVO_SESION, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return { perfiles: {}, activo: null };
    throw error;
  }
}

async function escribirSesion(sesion) {
  await writeFile(ARCHIVO_SESION, `${JSON.stringify(sesion, null, 2)}\n`);
}

function perfilActivo(sesion) {
  const alias = sesion.activo;
  if (!alias || !sesion.perfiles[alias]) {
    throw new ErrorDeUso(
      'No hay ninguna sesión activa. Entrá con:\n'
      + '  node scripts/taxii.mjs login --email <correo> --contrasena <clave>',
    );
  }
  return { alias, ...sesion.perfiles[alias] };
}

class ErrorDeUso extends Error {}

// ───────────────────────────── llamadas HTTP ─────────────────────────────

/**
 * Una petición al servidor. Devuelve el cuerpo ya parseado y lanza con el detalle del servidor
 * cuando el estado no es el esperado, porque un error de la API dice bastante más que un código.
 */
async function pedir(ruta, { metodo = 'GET', cuerpo, token, clave, consulta } = {}) {
  const url = new URL(ruta, URL_BASE);
  for (const [nombre, valor] of Object.entries(consulta ?? {})) {
    if (valor !== undefined && valor !== null && valor !== '') url.searchParams.set(nombre, String(valor));
  }

  const encabezados = { accept: 'application/json' };
  if (token) encabezados.authorization = `Bearer ${token}`;
  if (cuerpo !== undefined) encabezados['content-type'] = 'application/json';
  // Toda mutación lleva clave: así un reintento del usuario no duplica el efecto, y `--clave`
  // permite repetir la misma a propósito para demostrar la idempotencia.
  if (metodo !== 'GET') encabezados['idempotency-key'] = clave ?? randomUUID();

  const respuesta = await fetch(url, {
    method: metodo,
    headers: encabezados,
    body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
  });

  const texto = await respuesta.text();
  let datos;
  try {
    datos = texto ? JSON.parse(texto) : null;
  } catch {
    datos = texto;
  }

  if (!respuesta.ok) {
    const detalle = typeof datos === 'object' && datos
      ? JSON.stringify(datos, null, 2)
      : String(datos ?? '');
    const codigo = datos?.error?.codigo;
    const vencido = respuesta.status === 401 && (codigo === 'TOKEN_INVALIDO' || codigo === 'TOKEN_EXPIRADO');
    const ayuda = vencido
      ? '\n\nLa sesión guardada ya no sirve. Renovala o volvé a entrar:\n'
        + '  node scripts/taxii.mjs sesion refrescar\n'
        + '  node scripts/taxii.mjs login --email <correo> --contrasena <clave>'
      : '';
    throw new ErrorDeUso(`${metodo} ${ruta} respondió ${respuesta.status}\n${detalle}${ayuda}`);
  }

  const reutilizado = respuesta.headers.get('idempotent-replayed') === 'true';
  return { datos, estado: respuesta.status, reutilizado };
}

/**
 * Con `--crudo` imprime sólo el cuerpo, en una línea, para poder encadenar comandos con `jq` o
 * con un script. Sin la bandera narra el estado, que es lo útil cuando lo maneja una persona.
 */
let salidaCruda = false;

function mostrar({ datos, estado, reutilizado }) {
  if (salidaCruda) {
    console.info(JSON.stringify(datos));
    return;
  }
  if (reutilizado) console.info('(respuesta reutilizada por idempotencia)');
  console.info(`HTTP ${estado}`);
  console.info(datos === null ? '(sin cuerpo)' : JSON.stringify(datos, null, 2));
}

// ───────────────────────────── ayudantes de entrada ─────────────────────────────

/** `-34.6037,-58.3816` o `-34.6037,-58.3816,Av. de Mayo 1370`. */
function punto(valor, nombre) {
  if (!valor) throw new ErrorDeUso(`Falta --${nombre}. Formato: --${nombre} "-34.6037,-58.3816"`);
  const partes = String(valor).split(',');
  const latitud = Number(partes[0]);
  const longitud = Number(partes[1]);
  if (!Number.isFinite(latitud) || !Number.isFinite(longitud)) {
    throw new ErrorDeUso(`--${nombre} debe ser "latitud,longitud". Recibí: ${valor}`);
  }
  const direccion = partes.slice(2).join(',').trim();
  return direccion ? { latitud, longitud, direccion } : { latitud, longitud };
}

function exigir(opciones, ...nombres) {
  for (const nombre of nombres) {
    if (opciones[nombre] === undefined) throw new ErrorDeUso(`Falta --${nombre}.`);
  }
}

function booleano(valor, porDefecto = true) {
  if (valor === undefined) return porDefecto;
  return valor === 'true' || valor === '1' || valor === 'si' || valor === 'sí';
}

const paginado = (o) => ({ limite: o.limite, desplazamiento: o.desplazamiento, estado: o.estado });

// ───────────────────────────── catálogo de comandos ─────────────────────────────

const S = 'string';
const sesionNo = { sesion: false };

const GRUPOS = {
  sesion: {
    titulo: 'Sesión',
    comandos: {
      registro: {
        resumen: 'Crea una cuenta y deja la sesión abierta',
        ...sesionNo,
        opciones: { rol: S, email: S, contrasena: S, nombre: S, telefono: S, alias: S },
        async ejecutar({ opciones, sesion }) {
          exigir(opciones, 'rol', 'email', 'contrasena');
          const cuerpo = {
            rol: opciones.rol,
            email: opciones.email,
            contrasena: opciones.contrasena,
            nombre: opciones.nombre ?? opciones.email.split('@')[0],
          };
          if (opciones.telefono) cuerpo.telefono = opciones.telefono;
          const alta = await pedir('/auth/registro', { metodo: 'POST', cuerpo });
          mostrar(alta);
          // El alta devuelve el usuario pero no emite tokens: sólo `/auth/login` los firma. Se
          // encadena el ingreso para que el comando cumpla lo que promete y deje la sesión lista.
          const entrada = await pedir('/auth/login', {
            metodo: 'POST',
            cuerpo: { email: opciones.email, contrasena: opciones.contrasena },
          });
          await guardarIngreso(sesion, opciones.alias ?? opciones.rol, entrada.datos, opciones.email);
        },
      },
      login: {
        resumen: 'Abre sesión y la guarda con un alias',
        ...sesionNo,
        opciones: { email: S, contrasena: S, alias: S },
        async ejecutar({ opciones, sesion }) {
          exigir(opciones, 'email', 'contrasena');
          const entrada = await pedir('/auth/login', {
            metodo: 'POST',
            cuerpo: { email: opciones.email, contrasena: opciones.contrasena },
          });
          mostrar(entrada);
          const rol = entrada.datos?.usuario?.rol ?? 'sesion';
          await guardarIngreso(sesion, opciones.alias ?? rol, entrada.datos, opciones.email);
        },
      },
      yo: { resumen: 'Quién soy según el servidor', ruta: '/auth/me' },
      sesiones: {
        resumen: 'Lista las sesiones guardadas',
        ...sesionNo,
        async ejecutar({ sesion }) {
          const alias = Object.keys(sesion.perfiles);
          if (alias.length === 0) return console.info('No hay sesiones guardadas.');
          for (const a of alias) {
            const p = sesion.perfiles[a];
            console.info(`${a === sesion.activo ? '*' : ' '} ${a.padEnd(14)} ${String(p.rol).padEnd(14)} ${p.email}`);
          }
          console.info('\nEl asterisco marca la activa. Para cambiarla:');
          console.info('  node scripts/taxii.mjs sesion usar --alias <nombre>');
        },
      },
      usar: {
        resumen: 'Cambia la sesión activa',
        ...sesionNo,
        opciones: { alias: S },
        async ejecutar({ opciones, sesion }) {
          exigir(opciones, 'alias');
          if (!sesion.perfiles[opciones.alias]) {
            throw new ErrorDeUso(
              `No tengo una sesión llamada "${opciones.alias}".\n`
              + '  node scripts/taxii.mjs sesion sesiones    para ver las guardadas',
            );
          }
          sesion.activo = opciones.alias;
          await escribirSesion(sesion);
          console.info(`Sesión activa: ${opciones.alias} (${sesion.perfiles[opciones.alias].rol})`);
        },
      },
      refrescar: {
        resumen: 'Renueva el token con el de refresco',
        async ejecutar({ perfil, sesion }) {
          const r = await pedir('/auth/refresh', { metodo: 'POST', cuerpo: { refresco: perfil.refresco } });
          mostrar(r);
          await guardarIngreso(sesion, perfil.alias, r.datos, perfil.email);
        },
      },
      salir: {
        resumen: 'Cierra la sesión activa en el servidor y la borra de disco',
        async ejecutar({ perfil, sesion }) {
          await pedir('/auth/logout', { metodo: 'POST', token: perfil.token, cuerpo: {} }).catch(() => null);
          delete sesion.perfiles[perfil.alias];
          sesion.activo = Object.keys(sesion.perfiles)[0] ?? null;
          await escribirSesion(sesion);
          console.info(`Sesión "${perfil.alias}" cerrada.`);
        },
      },
      revocar: {
        resumen: 'Revoca todas las sesiones de esta cuenta',
        async ejecutar({ perfil }) {
          mostrar(await pedir('/auth/revocar', { metodo: 'POST', token: perfil.token, cuerpo: {} }));
        },
      },
    },
  },

  pasajero: {
    titulo: 'Pasajero',
    comandos: {
      perfil: {
        resumen: 'Ve el perfil de cliente, o lo crea y actualiza con --telefono',
        opciones: { telefono: S, nacimiento: S },
        async ejecutar({ opciones, perfil }) {
          if (opciones.telefono === undefined && opciones.nacimiento === undefined) {
            return mostrar(await pedir('/clientes/me', { token: perfil.token }));
          }
          const cuerpo = {};
          if (opciones.telefono !== undefined) cuerpo.telefono = opciones.telefono;
          if (opciones.nacimiento !== undefined) cuerpo.fechaNacimiento = opciones.nacimiento;
          mostrar(await pedir('/clientes/me', { metodo: 'PUT', token: perfil.token, cuerpo }));
        },
      },
      'estado-cuenta': { resumen: 'Estado de la cuenta del cliente', ruta: '/clientes/me/estado-cuenta' },
      direcciones: { resumen: 'Direcciones frecuentes', ruta: '/clientes/me/direcciones' },
      'direccion-agregar': {
        resumen: 'Agrega una dirección frecuente',
        opciones: { etiqueta: S, punto: S, direccion: S, tipo: S },
        async ejecutar({ opciones, perfil }) {
          exigir(opciones, 'etiqueta', 'punto');
          const p = punto(opciones.punto, 'punto');
          const cuerpo = {
            etiqueta: opciones.etiqueta,
            direccion: opciones.direccion ?? p.direccion ?? opciones.etiqueta,
            latitud: p.latitud,
            longitud: p.longitud,
          };
          if (opciones.tipo) cuerpo.tipo = opciones.tipo;
          mostrar(await pedir('/clientes/me/direcciones', { metodo: 'POST', token: perfil.token, cuerpo }));
        },
      },
      'direccion-borrar': {
        resumen: 'Borra una dirección frecuente',
        opciones: { direccion: S },
        async ejecutar({ opciones, perfil }) {
          exigir(opciones, 'direccion');
          mostrar(await pedir(`/clientes/me/direcciones/${opciones.direccion}`, { metodo: 'DELETE', token: perfil.token }));
        },
      },
      preferencias: {
        resumen: 'Ve las preferencias, o las cambia (tipo-vehiculo: auto, moto, cualquiera)',
        opciones: { accesible: S, 'tipo-vehiculo': S, canal: S },
        async ejecutar({ opciones, perfil }) {
          const nada = ['accesible', 'tipo-vehiculo', 'canal'].every((o) => opciones[o] === undefined);
          if (nada) {
            return mostrar(await pedir('/clientes/me/preferencias', { token: perfil.token }));
          }
          const cuerpo = {};
          if (opciones.accesible !== undefined) cuerpo.requiereAccesibilidad = booleano(opciones.accesible);
          if (opciones['tipo-vehiculo'] !== undefined) cuerpo.tipoVehiculo = opciones['tipo-vehiculo'];
          if (opciones.canal !== undefined) cuerpo.canalComunicacion = opciones.canal;
          mostrar(await pedir('/clientes/me/preferencias', { metodo: 'PUT', token: perfil.token, cuerpo }));
        },
      },
      viajes: { resumen: 'Historial de viajes del pasajero', ruta: '/clientes/me/viajes', consulta: paginado },
      calificaciones: { resumen: 'Calificaciones que registró el pasajero', ruta: '/clientes/me/calificaciones' },
      calificar: {
        resumen: 'Califica al chofer de un viaje terminado',
        opciones: { viaje: S, puntaje: S, comentario: S },
        async ejecutar({ opciones, perfil }) {
          exigir(opciones, 'viaje', 'puntaje');
          const cuerpo = { viajeId: opciones.viaje, puntaje: Number(opciones.puntaje) };
          if (opciones.comentario) cuerpo.comentario = opciones.comentario;
          mostrar(await pedir('/clientes/me/calificaciones', { metodo: 'POST', token: perfil.token, cuerpo }));
        },
      },
      estimar: {
        resumen: 'Estimación de distancia y duración, sin crear nada',
        opciones: { origen: S, destino: S },
        async ejecutar({ opciones, perfil }) {
          const cuerpo = { origen: punto(opciones.origen, 'origen'), destino: punto(opciones.destino, 'destino') };
          mostrar(await pedir('/despacho/estimaciones', { metodo: 'POST', token: perfil.token, cuerpo }));
        },
      },
      cotizar: {
        resumen: 'Cotiza el precio antes de pedir el viaje',
        opciones: { origen: S, destino: S, 'tipo-vehiculo': S, plazas: S },
        async ejecutar({ opciones, perfil }) {
          const cuerpo = { origen: punto(opciones.origen, 'origen'), destino: punto(opciones.destino, 'destino') };
          if (opciones['tipo-vehiculo']) cuerpo.tipoVehiculo = opciones['tipo-vehiculo'];
          if (opciones.plazas) cuerpo.plazas = Number(opciones.plazas);
          mostrar(await pedir('/tarifas/cotizaciones', { metodo: 'POST', token: perfil.token, cuerpo }));
        },
      },
      pedir: {
        resumen: 'Pide un viaje',
        opciones: { origen: S, destino: S, 'tipo-vehiculo': S, plazas: S, accesible: S, clave: S },
        async ejecutar({ opciones, perfil }) {
          const cuerpo = { origen: punto(opciones.origen, 'origen'), destino: punto(opciones.destino, 'destino') };
          if (opciones['tipo-vehiculo']) cuerpo.tipoVehiculo = opciones['tipo-vehiculo'];
          if (opciones.plazas) cuerpo.plazas = Number(opciones.plazas);
          if (opciones.accesible !== undefined) cuerpo.accesible = booleano(opciones.accesible);
          mostrar(await pedir('/despacho/solicitudes', {
            metodo: 'POST', token: perfil.token, cuerpo, clave: opciones.clave,
          }));
        },
      },
      'mi-solicitud': { resumen: 'La solicitud activa del pasajero', ruta: '/despacho/solicitudes/me' },
      'cancelar-solicitud': {
        resumen: 'Cancela la solicitud antes de que la tome un chofer',
        opciones: { solicitud: S, motivo: S },
        async ejecutar({ opciones, perfil }) {
          exigir(opciones, 'solicitud');
          const cuerpo = { motivo: opciones.motivo ?? 'Cancelada desde el CLI' };
          mostrar(await pedir(`/despacho/solicitudes/${opciones.solicitud}/cancelacion`, {
            metodo: 'POST', token: perfil.token, cuerpo,
          }));
        },
      },
      'viaje-activo': { resumen: 'El viaje en curso', ruta: '/viajes/me/activo' },
      codigo: {
        resumen: 'Emite el código de verificación que el chofer necesita para iniciar',
        opciones: { viaje: S },
        async ejecutar({ opciones, perfil }) {
          exigir(opciones, 'viaje');
          mostrar(await pedir(`/viajes/${opciones.viaje}/codigo-verificacion`, {
            metodo: 'POST', token: perfil.token, cuerpo: {},
          }));
        },
      },
      'cancelar-viaje': {
        resumen: 'Cancela el viaje ya asignado',
        opciones: { viaje: S, motivo: S },
        async ejecutar({ opciones, perfil }) {
          exigir(opciones, 'viaje');
          mostrar(await pedir(`/viajes/${opciones.viaje}/cancelacion-cliente`, {
            metodo: 'POST', token: perfil.token, cuerpo: { motivo: opciones.motivo ?? 'Cancelado desde el CLI' },
          }));
        },
      },
      'compartido-cotizar': {
        resumen: 'Variante C: cuánto saldría sumarse a un viaje en curso',
        opciones: { viaje: S, origen: S, destino: S },
        async ejecutar({ opciones, perfil }) {
          exigir(opciones, 'viaje');
          const cuerpo = { origen: punto(opciones.origen, 'origen'), destino: punto(opciones.destino, 'destino') };
          mostrar(await pedir(`/viajes/${opciones.viaje}/pasajeros/cotizacion`, {
            metodo: 'POST', token: perfil.token, cuerpo,
          }));
        },
      },
      'compartido-sumarse': {
        resumen: 'Variante C: se suma a un viaje compartido',
        opciones: { viaje: S, origen: S, destino: S, clave: S },
        async ejecutar({ opciones, perfil }) {
          exigir(opciones, 'viaje');
          const cuerpo = { origen: punto(opciones.origen, 'origen'), destino: punto(opciones.destino, 'destino') };
          mostrar(await pedir(`/viajes/${opciones.viaje}/pasajeros`, {
            metodo: 'POST', token: perfil.token, cuerpo, clave: opciones.clave,
          }));
        },
      },
      'compartido-pasajeros': {
        resumen: 'Variante C: quiénes viajan en ese vehículo',
        opciones: { viaje: S },
        async ejecutar({ opciones, perfil }) {
          exigir(opciones, 'viaje');
          mostrar(await pedir(`/viajes/${opciones.viaje}/pasajeros`, { token: perfil.token }));
        },
      },
      'metodos-pago': { resumen: 'Métodos de pago simulados', ruta: '/tarifas/me/metodos-pago' },
      'metodo-agregar': {
        resumen: 'Agrega un método de pago (tok_visa_4242, tok_mastercard_5555, tok_rechazo_0000)',
        opciones: { alias: S, token: S },
        async ejecutar({ opciones, perfil }) {
          // La API nunca recibe PAN ni CVV: sólo un token opaco. La pasarela simulada tiene una
          // tabla cerrada de tokens, así que uno inventado se rechaza con METODO_PAGO_INVALIDO.
          // `tok_rechazo_0000` sirve de método válido cuyos cobros fallan, para demostrarlo.
          const cuerpo = { token: opciones.token ?? 'tok_visa_4242' };
          if (opciones.alias) cuerpo.alias = opciones.alias;
          mostrar(await pedir('/tarifas/me/metodos-pago', { metodo: 'POST', token: perfil.token, cuerpo }));
        },
      },
      'metodo-borrar': {
        resumen: 'Borra un método de pago',
        opciones: { metodo: S },
        async ejecutar({ opciones, perfil }) {
          exigir(opciones, 'metodo');
          mostrar(await pedir(`/tarifas/me/metodos-pago/${opciones.metodo}`, { metodo: 'DELETE', token: perfil.token }));
        },
      },
      pagos: { resumen: 'Órdenes de pago del pasajero', ruta: '/tarifas/me/pagos', consulta: paginado },
      'pagar-orden': {
        resumen: 'Paga una orden con la pasarela simulada',
        opciones: { orden: S, metodo: S, clave: S },
        async ejecutar({ opciones, perfil }) {
          exigir(opciones, 'orden');
          const cuerpo = opciones.metodo ? { metodoPagoId: opciones.metodo } : {};
          mostrar(await pedir(`/tarifas/me/ordenes/${opciones.orden}/pago`, {
            metodo: 'POST', token: perfil.token, cuerpo, clave: opciones.clave,
          }));
        },
      },
    },
  },

  chofer: {
    titulo: 'Chofer',
    comandos: {
      perfil: {
        resumen: 'Ve el perfil de conductor, o lo crea y actualiza con --telefono',
        opciones: { telefono: S, biografia: S },
        async ejecutar({ opciones, perfil }) {
          if (opciones.telefono === undefined && opciones.biografia === undefined) {
            return mostrar(await pedir('/conductores/me', { token: perfil.token }));
          }
          const cuerpo = {};
          if (opciones.telefono !== undefined) cuerpo.telefono = opciones.telefono;
          if (opciones.biografia !== undefined) cuerpo.biografia = opciones.biografia;
          mostrar(await pedir('/conductores/me', { metodo: 'PUT', token: perfil.token, cuerpo }));
        },
      },
      disponibilidad: {
        resumen: 'Se declara disponible o no disponible',
        opciones: { conectado: S, disponible: S, vehiculo: S },
        async ejecutar({ opciones, perfil }) {
          const cuerpo = {
            conectado: booleano(opciones.conectado),
            disponible: booleano(opciones.disponible),
          };
          if (opciones.vehiculo) cuerpo.vehiculoId = opciones.vehiculo;
          mostrar(await pedir('/conductores/me/disponibilidad', { metodo: 'PUT', token: perfil.token, cuerpo }));
        },
      },
      ubicacion: {
        resumen: 'Reporta la posición con --punto, o la consulta sin banderas',
        opciones: { punto: S, exactitud: S },
        async ejecutar({ opciones, perfil }) {
          if (!opciones.punto) {
            return mostrar(await pedir('/ubicaciones/conductores/me', { token: perfil.token }));
          }
          const cuerpo = { ...punto(opciones.punto, 'punto'), exactitudMetros: Number(opciones.exactitud ?? 5) };
          delete cuerpo.direccion;
          mostrar(await pedir('/ubicaciones/conductores/me', { metodo: 'PUT', token: perfil.token, cuerpo }));
        },
      },
      vehiculos: { resumen: 'Vehículos del chofer', ruta: '/conductores/me/vehiculos' },
      'vehiculo-agregar': {
        resumen: 'Da de alta un vehículo',
        opciones: { patente: S, marca: S, modelo: S, anio: S, capacidad: S, tipo: S, accesible: S },
        async ejecutar({ opciones, perfil }) {
          exigir(opciones, 'patente');
          const cuerpo = {
            tipo: opciones.tipo ?? 'auto',
            patente: opciones.patente,
            marca: opciones.marca ?? 'Marca',
            modelo: opciones.modelo ?? 'Modelo',
            anio: Number(opciones.anio ?? 2020),
            capacidadPasajeros: Number(opciones.capacidad ?? 4),
            accesible: booleano(opciones.accesible, false),
          };
          mostrar(await pedir('/conductores/me/vehiculos', { metodo: 'POST', token: perfil.token, cuerpo }));
        },
      },
      documentos: { resumen: 'Documentos cargados', ruta: '/conductores/me/documentos' },
      licencia: {
        resumen: 'Carga la licencia',
        opciones: { referencia: S, vence: S },
        async ejecutar({ opciones, perfil }) {
          const cuerpo = {
            referencia: opciones.referencia ?? 'licencia-cli',
            venceEn: opciones.vence ?? '2090-12-31',
          };
          mostrar(await pedir('/conductores/me/documentos/licencia', { metodo: 'PUT', token: perfil.token, cuerpo }));
        },
      },
      'documento-vehiculo': {
        resumen: 'Carga un documento del vehículo (seguro o cedula)',
        opciones: { vehiculo: S, tipo: S, referencia: S, vence: S },
        async ejecutar({ opciones, perfil }) {
          exigir(opciones, 'vehiculo', 'tipo');
          const cuerpo = {
            referencia: opciones.referencia ?? `${opciones.tipo}-cli`,
            venceEn: opciones.vence ?? '2090-12-31',
          };
          mostrar(await pedir(`/conductores/me/vehiculos/${opciones.vehiculo}/documentos/${opciones.tipo}`, {
            metodo: 'PUT', token: perfil.token, cuerpo,
          }));
        },
      },
      revisiones: { resumen: 'Historial de revisiones administrativas', ruta: '/conductores/me/revisiones' },
      ofertas: { resumen: 'Ofertas de viaje pendientes', ruta: '/despacho/ofertas/me' },
      responder: {
        resumen: 'Acepta o rechaza una oferta',
        opciones: { oferta: S, decision: S, clave: S },
        async ejecutar({ opciones, perfil }) {
          exigir(opciones, 'oferta');
          const cuerpo = { decision: opciones.decision ?? 'aceptada' };
          mostrar(await pedir(`/despacho/ofertas/${opciones.oferta}/respuesta`, {
            metodo: 'POST', token: perfil.token, cuerpo, clave: opciones.clave,
          }));
        },
      },
      'abrir-viaje': {
        resumen: 'Crea el viaje a partir de la solicitud asignada',
        opciones: { solicitud: S, clave: S },
        async ejecutar({ opciones, perfil }) {
          exigir(opciones, 'solicitud');
          mostrar(await pedir('/viajes', {
            metodo: 'POST', token: perfil.token, cuerpo: { solicitudId: opciones.solicitud }, clave: opciones.clave,
          }));
        },
      },
      arribo: {
        resumen: 'Declara que llegó al punto de encuentro',
        opciones: { viaje: S },
        async ejecutar({ opciones, perfil }) {
          exigir(opciones, 'viaje');
          mostrar(await pedir(`/viajes/${opciones.viaje}/arribo`, { metodo: 'POST', token: perfil.token, cuerpo: {} }));
        },
      },
      iniciar: {
        resumen: 'Inicia el viaje con el código que emitió el pasajero',
        opciones: { viaje: S, codigo: S },
        async ejecutar({ opciones, perfil }) {
          exigir(opciones, 'viaje', 'codigo');
          mostrar(await pedir(`/viajes/${opciones.viaje}/inicio`, {
            metodo: 'POST', token: perfil.token, cuerpo: { codigoVerificacion: opciones.codigo },
          }));
        },
      },
      finalizar: {
        resumen: 'Finaliza el viaje y dispara la tarifa',
        opciones: { viaje: S, distancia: S, duracion: S },
        async ejecutar({ opciones, perfil }) {
          exigir(opciones, 'viaje');
          const cuerpo = { distanciaMetros: Number(opciones.distancia ?? 1_949) };
          if (opciones.duracion) cuerpo.duracionSegundos = Number(opciones.duracion);
          mostrar(await pedir(`/viajes/${opciones.viaje}/finalizacion`, { metodo: 'POST', token: perfil.token, cuerpo }));
        },
      },
      'cancelar-viaje': {
        resumen: 'El chofer cancela el viaje',
        opciones: { viaje: S, motivo: S },
        async ejecutar({ opciones, perfil }) {
          exigir(opciones, 'viaje');
          mostrar(await pedir(`/viajes/${opciones.viaje}/cancelacion-conductor`, {
            metodo: 'POST', token: perfil.token, cuerpo: { motivo: opciones.motivo ?? 'Cancelado desde el CLI' },
          }));
        },
      },
      viajes: { resumen: 'Historial del chofer', ruta: '/conductores/me/viajes', consulta: paginado },
      calificaciones: { resumen: 'Calificaciones que registró el chofer', ruta: '/conductores/me/calificaciones' },
      calificar: {
        resumen: 'Califica al pasajero de un viaje terminado',
        opciones: { viaje: S, pasajero: S, puntaje: S, comentario: S },
        async ejecutar({ opciones, perfil }) {
          exigir(opciones, 'viaje', 'pasajero', 'puntaje');
          const cuerpo = {
            viajeId: opciones.viaje,
            clienteUsuarioId: opciones.pasajero,
            puntaje: Number(opciones.puntaje),
          };
          if (opciones.comentario) cuerpo.comentario = opciones.comentario;
          mostrar(await pedir('/conductores/me/calificaciones', { metodo: 'POST', token: perfil.token, cuerpo }));
        },
      },
      liquidaciones: { resumen: 'Liquidaciones del chofer', ruta: '/tarifas/me/liquidaciones', consulta: paginado },
    },
  },

  operador: {
    titulo: 'Operador',
    comandos: {
      viajes: { resumen: 'Viajes en curso', ruta: '/operador/viajes', consulta: paginado },
      solicitudes: { resumen: 'Cola de solicitudes', ruta: '/operador/solicitudes', consulta: paginado },
      viaje: {
        resumen: 'Detalle de un viaje',
        opciones: { viaje: S },
        async ejecutar({ opciones, perfil }) {
          exigir(opciones, 'viaje');
          mostrar(await pedir(`/viajes/${opciones.viaje}`, { token: perfil.token }));
        },
      },
      transiciones: {
        resumen: 'Historial de transiciones de un viaje',
        opciones: { viaje: S },
        async ejecutar({ opciones, perfil }) {
          exigir(opciones, 'viaje');
          mostrar(await pedir(`/viajes/${opciones.viaje}/transiciones`, { token: perfil.token }));
        },
      },
      'eventos-solicitud': {
        resumen: 'Eventos de una solicitud',
        opciones: { solicitud: S },
        async ejecutar({ opciones, perfil }) {
          exigir(opciones, 'solicitud');
          mostrar(await pedir(`/despacho/solicitudes/${opciones.solicitud}/eventos`, { token: perfil.token }));
        },
      },
      reofertar: {
        resumen: 'Fuerza una nueva ronda de ofertas',
        opciones: { solicitud: S },
        async ejecutar({ opciones, perfil }) {
          exigir(opciones, 'solicitud');
          mostrar(await pedir(`/despacho/solicitudes/${opciones.solicitud}/ofertas`, {
            metodo: 'POST', token: perfil.token, cuerpo: {},
          }));
        },
      },
      'cancelar-viaje': {
        resumen: 'Cancela un viaje por intervención del operador',
        opciones: { viaje: S, motivo: S },
        async ejecutar({ opciones, perfil }) {
          exigir(opciones, 'viaje', 'motivo');
          mostrar(await pedir(`/viajes/${opciones.viaje}/cancelacion-operador`, {
            metodo: 'POST', token: perfil.token, cuerpo: { motivo: opciones.motivo },
          }));
        },
      },
      'ubicacion-de': {
        resumen: 'Posición de un chofer (sólo operador y administrador)',
        opciones: { usuario: S },
        async ejecutar({ opciones, perfil }) {
          exigir(opciones, 'usuario');
          mostrar(await pedir(`/ubicaciones/conductores/${opciones.usuario}`, { token: perfil.token }));
        },
      },
    },
  },

  admin: {
    titulo: 'Administrador',
    comandos: {
      usuarios: { resumen: 'Lista de cuentas', ruta: '/admin/usuarios', consulta: (o) => ({ ...paginado(o), rol: o.rol, buscar: o.buscar }), opciones: { rol: S, buscar: S } },
      'crear-usuario': {
        resumen: 'Crea una cuenta con rol',
        opciones: { email: S, contrasena: S, rol: S, nombre: S },
        async ejecutar({ opciones, perfil }) {
          exigir(opciones, 'email', 'contrasena', 'rol');
          const cuerpo = {
            email: opciones.email,
            contrasena: opciones.contrasena,
            rol: opciones.rol,
            nombre: opciones.nombre ?? opciones.email.split('@')[0],
          };
          mostrar(await pedir('/admin/usuarios', { metodo: 'POST', token: perfil.token, cuerpo }));
        },
      },
      'estado-usuario': {
        resumen: 'Bloquea o reactiva una cuenta',
        opciones: { usuario: S, estado: S, motivo: S },
        async ejecutar({ opciones, perfil }) {
          exigir(opciones, 'usuario', 'estado');
          const cuerpo = { estado: opciones.estado };
          if (opciones.motivo) cuerpo.motivo = opciones.motivo;
          mostrar(await pedir(`/auth/usuarios/${opciones.usuario}/estado`, {
            metodo: 'PATCH', token: perfil.token, cuerpo,
          }));
        },
      },
      conductores: { resumen: 'Cola de conductores por habilitar', ruta: '/admin/conductores', consulta: paginado },
      'habilitar-conductor': {
        resumen: 'Habilita o rechaza un conductor',
        opciones: { usuario: S, estado: S, motivo: S },
        async ejecutar({ opciones, perfil }) {
          exigir(opciones, 'usuario');
          const cuerpo = {
            estado: opciones.estado ?? 'habilitado',
            motivo: opciones.motivo ?? 'Revisión desde el CLI',
          };
          mostrar(await pedir(`/conductores/${opciones.usuario}/habilitacion`, {
            metodo: 'PATCH', token: perfil.token, cuerpo,
          }));
        },
      },
      vehiculos: { resumen: 'Cola de vehículos por habilitar', ruta: '/admin/vehiculos', consulta: paginado },
      'habilitar-vehiculo': {
        resumen: 'Habilita o rechaza un vehículo',
        opciones: { vehiculo: S, estado: S, motivo: S },
        async ejecutar({ opciones, perfil }) {
          exigir(opciones, 'vehiculo');
          const cuerpo = {
            estado: opciones.estado ?? 'habilitado',
            motivo: opciones.motivo ?? 'Revisión desde el CLI',
          };
          mostrar(await pedir(`/conductores/vehiculos/${opciones.vehiculo}/habilitacion`, {
            metodo: 'PATCH', token: perfil.token, cuerpo,
          }));
        },
      },
      parametros: { resumen: 'Parámetros de tarifa vigentes', ruta: '/admin/tarifas/parametros' },
      ordenes: { resumen: 'Órdenes de pago de todo el sistema', ruta: '/admin/tarifas/ordenes', consulta: paginado },
      reintegro: {
        resumen: 'Reintegra una orden',
        opciones: { orden: S, motivo: S, importe: S },
        async ejecutar({ opciones, perfil }) {
          exigir(opciones, 'orden', 'motivo', 'importe');
          const cuerpo = { motivo: opciones.motivo, importe: Number(opciones.importe) };
          mostrar(await pedir(`/admin/tarifas/ordenes/${opciones.orden}/reintegros`, {
            metodo: 'POST', token: perfil.token, cuerpo,
          }));
        },
      },
      liquidaciones: { resumen: 'Liquidaciones de todos los choferes', ruta: '/admin/tarifas/liquidaciones', consulta: paginado },
    },
  },

  sistema: {
    titulo: 'Sistema',
    comandos: {
      salud: { resumen: 'Está vivo el proceso', ruta: '/health', sesion: false },
      listo: { resumen: 'Puede atender pedidos (base disponible)', ruta: '/ready', sesion: false },
      cercanos: {
        resumen: 'Conductores cercanos a un punto (operador y administrador)',
        opciones: { punto: S, radio: S },
        async ejecutar({ opciones, perfil }) {
          const p = punto(opciones.punto, 'punto');
          mostrar(await pedir('/ubicaciones/cercanos', {
            token: perfil.token,
            consulta: { latitud: p.latitud, longitud: p.longitud, radio: opciones.radio },
          }));
        },
      },
      seguir: {
        resumen: 'Se suscribe al flujo en tiempo real de un viaje (SSE) hasta Ctrl+C',
        opciones: { viaje: S, 'desde-evento': S },
        async ejecutar({ opciones, perfil }) {
          exigir(opciones, 'viaje');
          await seguirEventos(opciones.viaje, perfil.token, opciones['desde-evento']);
        },
      },
    },
  },
};

// ───────────────────────────── tiempo real ─────────────────────────────

/**
 * Lee el flujo SSE del viaje y lo narra. El `Last-Event-ID` está expuesto como bandera porque es
 * justamente lo que hay que poder mostrar: al reconectar desde un identificador, el servidor
 * reenvía lo que el cliente se perdió.
 */
async function seguirEventos(viajeId, token, desdeEvento) {
  const encabezados = { accept: 'text/event-stream', authorization: `Bearer ${token}` };
  if (desdeEvento) encabezados['last-event-id'] = String(desdeEvento);

  const respuesta = await fetch(new URL(`/viajes/${viajeId}/eventos`, URL_BASE), { headers: encabezados });
  if (!respuesta.ok) {
    throw new ErrorDeUso(`El flujo respondió ${respuesta.status}: ${await respuesta.text()}`);
  }

  console.info(`Escuchando el viaje ${viajeId}. Ctrl+C para cortar.\n`);
  const lector = respuesta.body.getReader();
  const decodificador = new TextDecoder();
  let resto = '';

  for (;;) {
    const { value, done } = await lector.read();
    if (done) break;
    resto += decodificador.decode(value, { stream: true });
    const bloques = resto.split('\n\n');
    resto = bloques.pop() ?? '';
    for (const bloque of bloques) {
      const id = bloque.match(/^id:\s*(.*)$/m)?.[1];
      const tipo = bloque.match(/^event:\s*(.*)$/m)?.[1] ?? 'message';
      const datos = bloque.match(/^data:\s*(.*)$/m)?.[1];
      const marca = new Date().toLocaleTimeString('es-AR');
      console.info(`[${marca}] ${tipo}${id ? ` (id ${id})` : ' (sin id)'}`);
      if (datos) {
        try {
          console.info(JSON.stringify(JSON.parse(datos), null, 2));
        } catch {
          console.info(datos);
        }
      }
      console.info('');
    }
  }
  console.info('El servidor cerró el flujo.');
}

// ───────────────────────────── armado y despacho ─────────────────────────────

async function guardarIngreso(sesion, alias, datos, email) {
  // El servidor devuelve los tokens anidados: { usuario, tokens: { acceso, refresco } }.
  const tokens = datos?.tokens ?? {};
  sesion.perfiles[alias] = {
    email,
    token: tokens.acceso,
    refresco: tokens.refresco,
    rol: datos?.usuario?.rol,
    usuarioId: datos?.usuario?.id,
  };
  if (!tokens.acceso) {
    throw new ErrorDeUso('El servidor no devolvió un token de acceso; la sesión quedaría inservible.');
  }
  sesion.activo = alias;
  await escribirSesion(sesion);
  if (!salidaCruda) console.info(`\nSesión guardada como "${alias}" y marcada como activa.`);
}

function ayuda() {
  console.info('Cliente de consola de TaxII. Hace por comandos lo mismo que el frontend.\n');
  console.info(`  Servidor: ${URL_BASE}   (cambialo con la variable de entorno TAXII_URL)\n`);
  console.info('  node scripts/taxii.mjs <grupo> <comando> [--banderas]\n');
  console.info('  Los comandos de abajo van SIEMPRE detrás de `node scripts/taxii.mjs`.\n');
  for (const [nombreGrupo, grupo] of Object.entries(GRUPOS)) {
    console.info(`${grupo.titulo}`);
    for (const [nombre, comando] of Object.entries(grupo.comandos)) {
      const banderas = Object.keys(comando.opciones ?? {}).map((o) => `--${o}`).join(' ');
      console.info(`  ${nombreGrupo} ${nombre}`.padEnd(38) + comando.resumen);
      if (banderas) console.info(''.padEnd(38) + banderas);
    }
    console.info('');
  }
  console.info('Ejemplos, para copiar y pegar enteros:\n');
  console.info('  node scripts/taxii.mjs login --email passenger1@taxii.test --contrasena Passenger123!');
  console.info('  node scripts/taxii.mjs pasajero pedir --origen "-34.6037,-58.3816" --destino "-34.5889,-58.3930"');
  console.info('  node scripts/taxii.mjs chofer ofertas');
  console.info('  node scripts/taxii.mjs sesion usar --alias chofer\n');
  console.info('Las sesiones se guardan en .taxii-sesion.json; podés tener varias abiertas a la vez.');
  console.info('Agregá --crudo a cualquier comando para que imprima sólo el JSON.');
  console.info('Recorrido completo por servicio: docs/recorrido-cli.md');
}

/**
 * `parseArgs` se niega a tomar un valor que empieza con guion, porque no puede distinguirlo de
 * otra bandera. Eso rompe justamente el caso más común acá: las coordenadas de Argentina son
 * todas negativas, y `--origen -34.60,-58.38` falla con «argument is ambiguous».
 *
 * La forma `--origen=-34.60,-58.38` sí la acepta, así que se reescribe antes de parsear. Se hace
 * sólo cuando la bandera es de texto y lo que sigue no es a su vez una bandera conocida, para no
 * tragarse por error el nombre de la opción siguiente.
 */
function unirValoresNegativos(args, esquema) {
  const salida = [];
  for (let i = 0; i < args.length; i += 1) {
    const actual = args[i];
    const nombre = actual.startsWith('--') && !actual.includes('=') ? actual.slice(2) : null;
    const siguiente = args[i + 1];
    const esValorNegativo = siguiente !== undefined
      && siguiente.startsWith('-')
      && !(siguiente.startsWith('--') && esquema[siguiente.slice(2)]);

    if (nombre && esquema[nombre]?.type === 'string' && esValorNegativo) {
      salida.push(`${actual}=${siguiente}`);
      i += 1;
      continue;
    }
    salida.push(actual);
  }
  return salida;
}

function resolver(argv) {
  const [primero, segundo] = argv;
  if (GRUPOS[primero]?.comandos?.[segundo]) {
    return { grupo: primero, nombre: segundo, comando: GRUPOS[primero].comandos[segundo], resto: argv.slice(2) };
  }
  // Atajo: los comandos de sesión se pueden escribir sin el grupo, porque son los más usados.
  if (GRUPOS.sesion.comandos[primero]) {
    return { grupo: 'sesion', nombre: primero, comando: GRUPOS.sesion.comandos[primero], resto: argv.slice(1) };
  }
  return null;
}

async function principal() {
  const argv = process.argv.slice(2);
  if (argv.length === 0 || argv[0] === '--ayuda' || argv[0] === '-h') return ayuda();

  const encontrado = resolver(argv);
  if (!encontrado) {
    console.error(`No conozco el comando "${argv.slice(0, 2).join(' ')}".\n`);
    console.error('Recordá que todo va detrás de `node scripts/taxii.mjs`.\n');
    return ayuda();
  }

  const { comando, grupo, nombre, resto } = encontrado;
  const esquema = Object.fromEntries(
    Object.entries(comando.opciones ?? {}).map(([o, tipo]) => [o, { type: tipo }]),
  );
  // Las de paginación y la clave de idempotencia valen para cualquier comando.
  for (const extra of ['limite', 'desplazamiento', 'estado', 'clave']) {
    esquema[extra] ??= { type: 'string' };
  }
  esquema.crudo = { type: 'boolean' };

  let opciones;
  let positionals;
  try {
    ({ values: opciones, positionals } = parseArgs({
      args: unirValoresNegativos(resto, esquema),
      options: esquema,
      allowPositionals: true,
      strict: true,
    }));
  } catch (error) {
    throw new ErrorDeUso(
      `${error.message}\n\n`
      + `Banderas de "${grupo} ${nombre}": `
      + `${Object.keys(comando.opciones ?? {}).map((o) => `--${o}`).join(' ') || '(ninguna)'}`,
    );
  }

  exigirBanderasCompletas({
    opciones: Object.keys(esquema),
    posicionales: positionals,
    invocacionDirecta: `node scripts/taxii.mjs ${grupo} ${nombre} --...`,
  });

  salidaCruda = Boolean(opciones.crudo);

  const sesion = await leerSesion();
  const necesitaSesion = comando.sesion !== false;
  const perfil = necesitaSesion ? perfilActivo(sesion) : null;

  if (comando.ejecutar) {
    return comando.ejecutar({ opciones, sesion, perfil });
  }

  // Los comandos declarativos son una sola lectura: ruta fija y, si corresponde, query.
  const consulta = typeof comando.consulta === 'function' ? comando.consulta(opciones) : undefined;
  return mostrar(await pedir(comando.ruta, { token: perfil?.token, consulta }));
}

try {
  await principal();
} catch (error) {
  if (error instanceof ErrorDeUso) {
    console.error(error.message);
    process.exit(1);
  }
  if (error?.cause?.code === 'ECONNREFUSED') {
    console.error(`No hay nadie escuchando en ${URL_BASE}.`);
    console.error('Levantá el servidor con `docker compose up -d --wait api` o `npm run dev:memoria`.');
    process.exit(1);
  }
  throw error;
}
