#!/usr/bin/env node
/**
 * Demostración end-to-end contra un servidor en ejecución.
 *
 * Recorre el flujo completo del sistema y narra cada paso: registro de un pasajero y un
 * conductor, habilitación administrativa, posición, solicitud de viaje, oferta, asignación
 * única, apertura del viaje, arribo, emisión del código por el pasajero, inicio verificado,
 * finalización, historial y calificaciones mutuas. Además se suscribe al flujo SSE del
 * viaje y muestra los eventos a medida que llegan.
 *
 * Uso:
 *   npm run demo                      (sin banderas)
 *   node scripts/demo.mjs --carrera 10
 *   node scripts/demo.mjs --url http://127.0.0.1:3000
 *   node scripts/demo.mjs --carrera 10    # 10 conductores compiten por la misma solicitud
 *
 * No necesita datos previos: crea todo lo que usa, con correos únicos. El usuario
 * administrador sale de la semilla (`npm run seed`); si no está, el script lo dice.
 *
 * Requiere `RATE_LIMIT_LOGIN_MAX` holgado en `.env`: la demo abre una sesión por
 * participante y el valor de ejemplo (5) alcanza sólo para el recorrido mínimo.
 */

import { exigirBanderasCompletas } from '../src/infra/cli/argumentos.js';

const ORIGEN = { latitud: -34.6037, longitud: -58.3816, direccion: 'Av. de Mayo 1370, CABA' };
const DESTINO = { latitud: -34.5889, longitud: -58.3930, direccion: 'Av. Córdoba 1200, CABA' };
const CONTRASENA = 'Password123!';
const DOCUMENTO = { referencia: 'demo-documento', venceEn: '2090-12-31' };

const argumentos = process.argv.slice(2);
function argumento(nombre, porDefecto) {
  const indice = argumentos.indexOf(`--${nombre}`);
  return indice === -1 ? porDefecto : argumentos[indice + 1];
}

// Este parseo cae en silencio al valor por defecto si la bandera no está, así que sin este
// aviso `npm run demo -- --carrera 10` en PowerShell correría con un conductor sin decirlo.
exigirBanderasCompletas({
  opciones: ['url', 'admin-email', 'admin-pass', 'carrera'],
  invocacionDirecta: 'node scripts/demo.mjs --carrera 10',
});

const BASE = (argumento('url', process.env.DEMO_URL ?? 'http://127.0.0.1:3000')).replace(/\/$/, '');
// Valores por defecto tomados de `src/infra/db/semilla.js`.
const ADMIN_EMAIL = argumento('admin-email', process.env.DEMO_ADMIN_EMAIL ?? 'admin@taxii.test');
const ADMIN_PASS = argumento('admin-pass', process.env.DEMO_ADMIN_PASS ?? 'Admin123!');
const CONDUCTORES = Number(argumento('carrera', '1'));

const sello = Date.now().toString(36);
let paso = 0;

const color = process.stdout.isTTY
  ? { gris: '\x1b[90m', verde: '\x1b[32m', rojo: '\x1b[31m', negrita: '\x1b[1m', fin: '\x1b[0m' }
  : { gris: '', verde: '', rojo: '', negrita: '', fin: '' };

function titulo(texto) {
  paso += 1;
  console.log(`\n${color.negrita}${String(paso).padStart(2, '0')}. ${texto}${color.fin}`);
}

function detalle(texto) {
  console.log(`    ${color.gris}${texto}${color.fin}`);
}

function ok(texto) {
  console.log(`    ${color.verde}✓${color.fin} ${texto}`);
}

class ErrorDemo extends Error {}

async function llamar(ruta, { method = 'GET', body, token, clave, esperado } = {}) {
  const encabezados = {};
  if (body !== undefined) encabezados['content-type'] = 'application/json';
  if (token) encabezados.authorization = `Bearer ${token}`;
  if (clave) encabezados['idempotency-key'] = clave;

  let respuesta;
  try {
    respuesta = await fetch(`${BASE}${ruta}`, {
      method,
      headers: encabezados,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (error) {
    throw new ErrorDemo(
      `No se pudo conectar con ${BASE}. ¿Está levantado el servidor? (${error.message})`,
    );
  }

  const texto = await respuesta.text();
  let cuerpo = null;
  if (texto) {
    try { cuerpo = JSON.parse(texto); } catch { cuerpo = texto; }
  }

  // El límite de intentos de login es bajo a propósito (RNF de seguridad), pero la demo
  // necesita una sesión por participante. Conviene decirlo con todas las letras.
  if (respuesta.status === 429) {
    throw new ErrorDemo(
      `${method} ${ruta} devolvió 429: se alcanzó el límite de intentos de login.\n` +
      `    La demo necesita ${2 + CONDUCTORES} inicios de sesión y RATE_LIMIT_LOGIN_MAX es más bajo.\n` +
      '    Subí ese valor en .env (por ejemplo RATE_LIMIT_LOGIN_MAX=100), reiniciá el servidor\n' +
      '    y volvé a correr la demo. Es un valor de desarrollo: no lo dejes así en producción.',
    );
  }

  if (esperado !== undefined && respuesta.status !== esperado) {
    throw new ErrorDemo(
      `${method} ${ruta} devolvió ${respuesta.status}, se esperaba ${esperado}.\n` +
      `    Respuesta: ${JSON.stringify(cuerpo)}`,
    );
  }

  return { estado: respuesta.status, cuerpo, encabezados: respuesta.headers };
}

async function registrar(rol, etiqueta) {
  const email = `demo-${etiqueta}-${sello}@taxii.local`;
  await llamar('/auth/registro', {
    method: 'POST', esperado: 201,
    body: { email, nombre: `Demo ${etiqueta}`, contrasena: CONTRASENA, rol },
  });
  const login = await llamar('/auth/login', {
    method: 'POST', esperado: 200, body: { email, contrasena: CONTRASENA },
  });
  return {
    email,
    usuarioId: login.cuerpo.usuario.id,
    token: login.cuerpo.tokens.acceso,
  };
}

async function entrarComoAdministrador() {
  const login = await llamar('/auth/login', {
    method: 'POST', body: { email: ADMIN_EMAIL, contrasena: ADMIN_PASS },
  });
  if (login.estado !== 200) {
    throw new ErrorDemo(
      `No se pudo entrar como administrador (${ADMIN_EMAIL}).\n` +
      '    Corré "npm run seed" para cargar los usuarios de prueba, o pasá\n' +
      '    --admin-email y --admin-pass con credenciales válidas.',
    );
  }
  return { token: login.cuerpo.tokens.acceso };
}

async function prepararConductor(adminToken, indice) {
  const chofer = await registrar('chofer', `chofer${indice}`);

  await llamar('/conductores/me', {
    method: 'PUT', token: chofer.token, esperado: 200,
    body: { telefono: '+54 11 5555-0000' },
  });

  const vehiculo = await llamar('/conductores/me/vehiculos', {
    method: 'POST', token: chofer.token, esperado: 201,
    body: {
      tipo: 'auto',
      patente: `D${sello.slice(-4).toUpperCase()}${String(indice).padStart(2, '0')}`,
      marca: 'Fiat', modelo: 'Cronos', anio: 2021, capacidadPasajeros: 4, accesible: false,
    },
  });
  const vehiculoId = vehiculo.cuerpo.vehiculo.id;

  await llamar('/conductores/me/documentos/licencia', {
    method: 'PUT', token: chofer.token, esperado: 200, body: DOCUMENTO,
  });
  for (const tipo of ['seguro', 'cedula']) {
    await llamar(`/conductores/me/vehiculos/${vehiculoId}/documentos/${tipo}`, {
      method: 'PUT', token: chofer.token, esperado: 200, body: DOCUMENTO,
    });
  }

  await llamar(`/conductores/${chofer.usuarioId}/habilitacion`, {
    method: 'PATCH', token: adminToken, esperado: 200,
    body: { estado: 'habilitado', motivo: 'Documentación verificada en la demo' },
  });
  await llamar(`/conductores/vehiculos/${vehiculoId}/habilitacion`, {
    method: 'PATCH', token: adminToken, esperado: 200,
    body: { estado: 'habilitado', motivo: 'Vehículo verificado en la demo' },
  });
  await llamar('/conductores/me/disponibilidad', {
    method: 'PUT', token: chofer.token, esperado: 200,
    body: { conectado: true, disponible: true, vehiculoId },
  });
  await llamar('/ubicaciones/conductores/me', {
    method: 'PUT', token: chofer.token, esperado: 200,
    body: { latitud: ORIGEN.latitud, longitud: ORIGEN.longitud, exactitudMetros: 5 },
  });

  return { ...chofer, vehiculoId };
}

/** Se suscribe al SSE del viaje con `fetch`, porque la API exige el encabezado Authorization. */
function observarEventos(viajeId, token) {
  const control = new AbortController();
  const recibidos = [];

  const tarea = (async () => {
    const respuesta = await fetch(`${BASE}/viajes/${viajeId}/eventos`, {
      headers: { authorization: `Bearer ${token}`, accept: 'text/event-stream' },
      signal: control.signal,
    });
    if (respuesta.status !== 200) return;

    const lector = respuesta.body.getReader();
    const decodificador = new TextDecoder();
    let pendiente = '';

    try {
      for (;;) {
        const { value, done } = await lector.read();
        if (done) break;
        pendiente += decodificador.decode(value, { stream: true });

        let corte = pendiente.indexOf('\n\n');
        while (corte !== -1) {
          const bloque = pendiente.slice(0, corte);
          pendiente = pendiente.slice(corte + 2);
          const evento = { id: null, tipo: null };
          for (const linea of bloque.split('\n')) {
            if (linea.startsWith('id: ')) evento.id = Number(linea.slice(4));
            if (linea.startsWith('event: ')) evento.tipo = linea.slice(7);
          }
          if (evento.tipo) {
            recibidos.push(evento);
            const etiqueta = evento.id === null ? '' : ` #${evento.id}`;
            console.log(`    ${color.gris}· SSE${etiqueta}: ${evento.tipo}${color.fin}`);
          }
          corte = pendiente.indexOf('\n\n');
        }
      }
    } catch { /* El cierre deliberado llega como AbortError. */ }
  })();

  return {
    recibidos,
    cerrar: async () => {
      control.abort();
      await tarea.catch(() => {});
    },
  };
}

const esperar = (ms) => new Promise((resolver) => setTimeout(resolver, ms));

async function principal() {
  console.log(`${color.negrita}TaxII — demostración end-to-end${color.fin}`);
  detalle(`Servidor: ${BASE}`);
  detalle(`Conductores en la carrera: ${CONDUCTORES}`);

  titulo('Comprobar que el servidor está vivo y listo');
  const salud = await llamar('/health', { esperado: 200 });
  ok(`/health responde ${salud.cuerpo.estado}`);
  const listo = await llamar('/ready');
  if (listo.estado !== 200) {
    throw new ErrorDemo(
      '/ready devolvió 503: falta aplicar las migraciones. Corré "npm run setup".',
    );
  }
  ok('/ready responde listo: el esquema está aplicado');

  titulo('Entrar como administrador y registrar al pasajero');
  const admin = await entrarComoAdministrador();
  ok(`administrador autenticado (${ADMIN_EMAIL})`);
  const pasajero = await registrar('pasajero', 'pasajero');
  ok(`pasajero registrado: ${pasajero.email}`);
  await llamar('/clientes/me', {
    method: 'PUT', token: pasajero.token, esperado: 200,
    body: { telefono: '+54 11 6666-7777' },
  });
  ok('perfil de cliente creado');

  titulo(`Preparar ${CONDUCTORES} conductor(es): vehículo, documentos, habilitación y posición`);
  const conductores = [];
  for (let indice = 0; indice < CONDUCTORES; indice += 1) {
    conductores.push(await prepararConductor(admin.token, indice));
    detalle(`conductor ${indice + 1} habilitado y disponible en el origen`);
  }
  ok('conductores habilitados, disponibles y con posición vigente');

  titulo('Estimar el recorrido (RF-5.1)');
  const estimacion = await llamar('/despacho/estimaciones', {
    method: 'POST', token: pasajero.token, esperado: 200,
    body: { origen: ORIGEN, destino: DESTINO },
  });
  ok(`${Math.round(estimacion.cuerpo.estimacion.distanciaMetros)} m, ` +
     `${Math.round(estimacion.cuerpo.estimacion.duracionSegundos / 60)} min estimados`);

  titulo('Solicitar el viaje y emitir ofertas (RF-5.1, RF-5.3)');
  const solicitud = await llamar('/despacho/solicitudes', {
    method: 'POST', token: pasajero.token, esperado: 201,
    body: { origen: ORIGEN, destino: DESTINO, tipoVehiculo: 'auto', plazas: 1 },
  });
  const solicitudId = solicitud.cuerpo.solicitud.id;
  ok(`solicitud ${solicitudId.slice(0, 8)} en estado ` +
     `${solicitud.cuerpo.solicitud.estado}, ${solicitud.cuerpo.ofertasEmitidas} oferta(s)`);

  titulo('Aceptar la oferta: asignación única (RF-5.6, ADR 4)');
  const ofertas = [];
  for (const conductor of conductores) {
    const suyas = await llamar('/despacho/ofertas/me', { token: conductor.token, esperado: 200 });
    if (suyas.cuerpo.ofertas.length > 0) {
      ofertas.push({ conductor, ofertaId: suyas.cuerpo.ofertas[0].id });
    }
  }
  if (ofertas.length === 0) {
    throw new ErrorDemo('Ningún conductor recibió oferta. Revisá la posición y la habilitación.');
  }

  const respuestas = await Promise.all(ofertas.map(({ conductor, ofertaId }) =>
    llamar(`/despacho/ofertas/${ofertaId}/respuesta`, {
      method: 'POST', token: conductor.token, body: { decision: 'aceptada' },
    }).then((respuesta) => ({ conductor, respuesta }))));

  const ganador = respuestas.find(({ respuesta }) => respuesta.estado === 200);
  const perdedores = respuestas.filter(({ respuesta }) => respuesta.estado !== 200);
  if (!ganador) {
    throw new ErrorDemo('Nadie pudo aceptar la oferta.');
  }
  ok(`ganó 1 de ${respuestas.length} conductor(es)`);
  for (const { respuesta } of perdedores) {
    detalle(`rechazo ${respuesta.estado} ${respuesta.cuerpo.error.codigo}`);
  }
  const conductor = ganador.conductor;

  titulo('Abrir el viaje desde la asignación (RF-6.1)');
  const apertura = await llamar('/viajes', {
    method: 'POST', token: conductor.token, esperado: 201,
    body: { solicitudId },
  });
  const viaje = apertura.cuerpo.viaje;
  ok(`viaje ${viaje.id.slice(0, 8)} en estado ${viaje.estado}`);

  titulo('Suscribirse al flujo de eventos del viaje (SSE, ADR 8)');
  const observador = observarEventos(viaje.id, pasajero.token);
  await esperar(300);
  ok('suscripción abierta; los eventos van apareciendo abajo');

  titulo('Declarar el arribo del conductor (RF-6.3)');
  const arribo = await llamar(`/viajes/${viaje.id}/arribo`, {
    method: 'POST', token: conductor.token, esperado: 200,
  });
  ok(`estado: ${arribo.cuerpo.viaje.estado}`);
  await esperar(200);

  titulo('El pasajero emite el código de inicio (RF-6.4)');
  const codigo = await llamar(`/viajes/${viaje.id}/codigo-verificacion`, {
    method: 'POST', token: pasajero.token, esperado: 201,
  });
  const codigoVerificacion = codigo.cuerpo.codigoVerificacion;
  ok(`código emitido: ${codigoVerificacion} (sólo lo ve el pasajero)`);
  await esperar(200);

  const vistaConductor = await llamar(`/viajes/${viaje.id}`, {
    token: conductor.token, esperado: 200,
  });
  if (JSON.stringify(vistaConductor.cuerpo).includes(codigoVerificacion)) {
    throw new ErrorDemo('El código apareció en la vista del conductor; eso es un fallo grave.');
  }
  ok('el conductor no puede leer el código por la API');

  titulo('Un código equivocado se rechaza con intentos restantes');
  const incorrecto = codigoVerificacion === '000000' ? '111111' : '000000';
  const fallido = await llamar(`/viajes/${viaje.id}/inicio`, {
    method: 'POST', token: conductor.token, body: { codigoVerificacion: incorrecto },
  });
  ok(`rechazo ${fallido.estado} ${fallido.cuerpo.error.codigo}`);
  detalle(fallido.cuerpo.error.mensaje);
  await esperar(200);

  titulo('Iniciar el viaje con el código correcto (RF-6.4)');
  const inicio = await llamar(`/viajes/${viaje.id}/inicio`, {
    method: 'POST', token: conductor.token, esperado: 200,
    body: { codigoVerificacion },
  });
  ok(`estado: ${inicio.cuerpo.viaje.estado}`);
  await esperar(200);

  titulo('Finalizar el viaje con los datos del recorrido (RF-6.5)');
  const fin = await llamar(`/viajes/${viaje.id}/finalizacion`, {
    method: 'POST', token: conductor.token, esperado: 200,
    body: { distanciaMetros: 2_450, duracionSegundos: 600, observaciones: 'Demostración' },
  });
  ok(`estado: ${fin.cuerpo.viaje.estado}, ` +
     `${fin.cuerpo.viaje.recorrido.distanciaMetros} m recorridos`);
  await esperar(400);

  titulo('Revisar el historial de transiciones (RF-6.8)');
  const transiciones = await llamar(`/viajes/${viaje.id}/transiciones`, {
    token: pasajero.token, esperado: 200,
  });
  for (const transicion of transiciones.cuerpo.transiciones) {
    detalle(`#${transicion.secuencia} ${transicion.tipo}: ` +
            `${transicion.estadoAnterior ?? '—'} → ${transicion.estadoNuevo} ` +
            `(${transicion.actorRol ?? 'sistema'})`);
  }
  ok(`${transiciones.cuerpo.transiciones.length} transiciones registradas`);

  titulo('Historial y calificaciones: M2 y M3 ya no responden 503');
  const historial = await llamar('/clientes/me/viajes', { token: pasajero.token, esperado: 200 });
  ok(`el pasajero ve ${historial.cuerpo.viajes.length} viaje(s) en su historial`);

  const delPasajero = await llamar('/clientes/me/calificaciones', {
    method: 'POST', token: pasajero.token, esperado: 201,
    body: { viajeId: viaje.id, puntaje: 5, comentario: 'Excelente viaje' },
  });
  ok(`el pasajero calificó al conductor con ${delPasajero.cuerpo.calificacion.puntaje}`);

  const delConductor = await llamar('/conductores/me/calificaciones', {
    method: 'POST', token: conductor.token, esperado: 201,
    body: {
      viajeId: viaje.id, clienteUsuarioId: pasajero.usuarioId,
      puntaje: 5, comentario: 'Pasajero puntual',
    },
  });
  ok(`el conductor calificó al pasajero con ${delConductor.cuerpo.calificacion.puntaje}`);

  titulo('Cerrar la suscripción SSE');
  await observador.cerrar();
  ok(`${observador.recibidos.length} eventos recibidos en vivo`);

  console.log(`\n${color.verde}${color.negrita}Demostración completa.${color.fin}`);
  console.log(`${color.gris}Viaje: ${viaje.id}`);
  console.log(`Solicitud: ${solicitudId}`);
  console.log(`Pasajero: ${pasajero.email}`);
  console.log(`Conductor: ${conductor.email}`);
  console.log(`Contraseña de los usuarios creados: ${CONTRASENA}${color.fin}`);
}

principal().catch((error) => {
  if (error instanceof ErrorDemo) {
    console.error(`\n${color.rojo}${color.negrita}La demostración se detuvo.${color.fin}`);
    console.error(`${color.rojo}${error.message}${color.fin}`);
  } else {
    console.error(`\n${color.rojo}Error inesperado:${color.fin}`);
    console.error(error);
  }
  process.exitCode = 1;
});
