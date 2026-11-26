import { randomUUID } from 'node:crypto';
import { parseArgs } from 'node:util';
import { setTimeout as esperar } from 'node:timers/promises';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { exigirBanderasCompletas } from '../src/infra/cli/argumentos.js';

/**
 * Simulador de carga para la tarea pesada del bloque 7 (secciones 4.7 y 6.6 del enunciado).
 *
 * Qué simula: 500 choferes habilitados reportando su posición de forma sostenida y 500
 * pasajeros que piden un viaje TODOS EN EL MISMO INSTANTE. Las 500 solicitudes salen en
 * paralelo, sin espaciado entre ellas, y los choferes compiten por atenderlas. Esa es la
 * tarea pesada de la sección 6.6: ingesta masiva de ubicaciones más búsqueda de candidatos
 * sobre 500 choferes, todo a la vez.
 *
 * Por qué una ráfaga y no un caudal sostenido: cualquier espera que el script meta entre
 * viajes le regala al sistema un respiro que en la aplicación real no existe, y entonces lo
 * medido es el espaciado del script y no cómo el sistema aguanta la sobrecarga. Acá no hay
 * esperas entre viajes ni reintentos: se dispara todo junto y se mide cuánto tarda el sistema
 * en resolverlo, con sus propios mecanismos.
 *
 * Qué mide:
 *   - latencia p50, p95, p99 y máxima de las 500 POST /despacho/solicitudes simultáneas;
 *   - cuántas de las 500 terminan asignadas, y cuánto tarda la ráfaga en resolverse;
 *   - latencia de GET /health durante la ráfaga, el endpoint liviano que pide la sección 4.7;
 *   - lag del event loop, CPU del proceso y memoria, leídos de GET /metricas.
 *
 * El lag NO se estima desde afuera: lo informa el servidor con monitorEventLoopDelay, como
 * exige la sección 11.2. La latencia que ve este script mezcla lag con trabajo real; el
 * histograma del proceso separa una cosa de la otra.
 *
 * Los dos sondeos (el del chofer por sus ofertas y el del pasajero por su solicitud) son del
 * instrumento: un cliente real recibiría la oferta por push. Suman un piso al tiempo hasta la
 * asignación, así que el informe los declara y los cuenta aparte.
 *
 * Para comparar las versiones ingenua y final se levanta el servidor dos veces con distinto
 * UBICACION_INGESTA y se corre este mismo comando; cada escenario dura 30 segundos y se repite
 * tres veces. Las muestras crudas se guardan con --salida.
 */

const OPCIONES = {
  url: { type: 'string', default: 'http://localhost:3000' },
  choferes: { type: 'string', default: '500' },
  pasajeros: { type: 'string', default: '500' },
  plazo: { type: 'string', default: '120' },
  'duracion-segundos': { type: 'string', default: '30' },
  'timeout-peticion': { type: 'string', default: '120' },
  repeticiones: { type: 'string', default: '3' },
  salida: { type: 'string' },
  'intervalo-ubicacion': { type: 'string', default: '2000' },
  'intervalo-oferta': { type: 'string', default: '250' },
  'intervalo-sondeo': { type: 'string', default: '250' },
  admin: { type: 'string', default: 'admin@taxii.test' },
  'admin-contrasena': { type: 'string', default: 'Admin123!' },
  concurrencia: { type: 'string', default: '40' },
  geometria: { type: 'string', default: 'pareada' },
  propio: { type: 'boolean' },
  ayuda: { type: 'boolean', short: 'h' },
};

const { values: opciones, positionals } = parseArgs({
  options: OPCIONES,
  allowPositionals: true,
});

exigirBanderasCompletas({
  opciones: Object.keys(OPCIONES),
  posicionales: positionals,
  invocacionDirecta:
    'node scripts/carga.mjs --choferes 500 --pasajeros 500 --duracion-segundos 30 --repeticiones 3',
});

const USO = `Uso:
  node scripts/carga.mjs [opciones]
  npm run carga                   (sin banderas)

  --propio                 Levanta la aplicación en este mismo proceso (ignora --url)
  --url                    Base de un servidor ya levantado (http://localhost:3000)
  --choferes               Choferes simulados (500)
  --pasajeros              Pasajeros que piden un viaje simultáneamente (500)
  --plazo                  Tope duro de segundos por repetición; debe ser >= duración (120)
  --duracion-segundos      Segundos que dura cada repetición (30)
  --timeout-peticion       Segundos antes de abortar UNA petición (120). Nada que ver con
                           la ventana: tiene que ser holgadamente mayor que la latencia
                           esperada, o se mide el aborto en lugar del sistema.
  --repeticiones           Cantidad de repeticiones por escenario (3)
  --salida                 Archivo JSON donde se guardan los datos crudos (opcional)
  --intervalo-ubicacion    Milisegundos entre reportes de posición de cada chofer (2000)
  --intervalo-oferta       Milisegundos entre sondeos de ofertas de cada chofer (250)
  --intervalo-sondeo       Milisegundos entre sondeos de su solicitud de cada pasajero (250)
  --concurrencia           Altas en paralelo durante la preparación (40)
  --geometria              Dónde se ubican choferes y pasajeros (pareada)
                           pareada: un chofer y un pasajero por celda, separadas más que
                             el radio de búsqueda. Cada solicitud tiene exactamente un
                             candidato posible, así que los 500 viajes se forman siempre
                             y lo que se mide es cuánto tarda el sistema, no cuántos
                             choferes quedaron libres.
                           densa: todos en ~1 km, como una ciudad en hora pico. Cada
                             solicitud ve a los 500 choferes: pone a prueba la búsqueda
                             espacial y la carrera por un mismo chofer, a costa de que
                             parte de los viajes no se formen dentro de la ventana.
  --admin                  Email del administrador (admin@taxii.test)
  --admin-contrasena       Contraseña del administrador

La preparación crea cuentas reales por HTTP. Con 500 choferes son unas 5000 peticiones, así
que conviene correr el servidor con BCRYPT_COSTO=4: con el costo de producción el alta sola
tarda varios minutos y lo que se mide es bcrypt, no el sistema.

Con --propio no hace falta levantar nada aparte: el script arranca la aplicación con los
adaptadores en memoria, con BCRYPT_COSTO=4 y el límite de login abierto, mide y la cierra.
Es el camino de una sola terminal, y mide el proceso que corre el script. Para medir el
servidor de verdad (PostgreSQL, otra máquina) usá --url contra un servidor ya levantado.

Contra --url hace falta RATE_LIMIT_LOGIN_MAX holgado: la preparación abre una sesión por
participante, así que con 500 choferes y 500 pasajeros son 1000 logins.`;

if (opciones.ayuda) {
  console.info(USO);
  process.exit(0);
}

let BASE = opciones.url.replace(/\/$/, '');

/**
 * Con --propio el script es su propio servidor. Reutiliza el ayudante de los tests porque es
 * el único lugar que ya sabe armar la aplicación completa con adaptadores en memoria; el
 * costo es que este script de desarrollo depende de `tests/`, lo que no vale para `src/`.
 */
let cerrarPropio = null;
if (opciones.propio) {
  const { crearAppDePrueba } = await import('../tests/ayudas/app.js');
  const propio = await crearAppDePrueba({
    SEMILLA_AL_ARRANCAR: 'true',
    BCRYPT_COSTO: '4',
    RATE_LIMIT_LOGIN_MAX: '1000000',
  });
  BASE = propio.baseUrl;
  cerrarPropio = propio.cerrar;

  // `crearAppDePrueba` no arranca las tareas periódicas: eso lo hace `src/servidor.js`. Sin
  // esto el job que vence ofertas y REOFERTA solicitudes nunca corre, así que una ráfaga se
  // quedaría con casi todas las solicitudes sin resolver y mediríamos un sistema lisiado.
  // `propio.cerrar()` lo detiene, porque `cerrar` de la aplicación llama a `detener`.
  propio.vencimientosDespacho.iniciar();

  console.info('Aplicación levantada en este proceso (memoria, BCRYPT_COSTO=4).');
  console.info(
    'Despacho: ' +
    `${propio.entorno.DESPACHO_OFERTAS_SIMULTANEAS} ofertas por solicitud, ` +
    `TTL ${propio.entorno.DESPACHO_OFERTA_TTL_MS} ms, ` +
    `reoferta cada ${propio.entorno.DESPACHO_VENCIMIENTOS_INTERVALO_MS} ms.`,
  );
}
const CHOFERES = Number(opciones.choferes);
const PASAJEROS = Number(opciones.pasajeros);
const PLAZO_MS = Number(opciones.plazo) * 1000;
const DURACION_MS = Number(opciones['duracion-segundos']) * 1000;
/**
 * Cuánto espera UNA petición antes de abortar. Es deliberadamente una bandera propia y no
 * `--duracion-segundos`: son cosas sin relación, y haberlas compartido invalidó la primera
 * medición. Con la ventana de 30 s como timeout, las 500 peticiones simultáneas abortaban
 * antes de que el servidor llegara a responder, y entonces lo informado era el techo del
 * instrumento y no la latencia del sistema. Debe quedar holgadamente por encima de la
 * latencia esperada bajo carga.
 */
const TIMEOUT_MS = Number(opciones['timeout-peticion']) * 1000;
const REPETICIONES = Number(opciones.repeticiones);
const SALIDA = opciones.salida;
const INTERVALO_UBICACION = Number(opciones['intervalo-ubicacion']);
const INTERVALO_OFERTA = Number(opciones['intervalo-oferta']);
const INTERVALO_SONDEO = Number(opciones['intervalo-sondeo']);
const CONCURRENCIA = Number(opciones.concurrencia);

for (const [nombre, valor] of Object.entries({
  choferes: CHOFERES, pasajeros: PASAJEROS, plazo: PLAZO_MS,
  'duracion-segundos': DURACION_MS, 'timeout-peticion': TIMEOUT_MS,
  repeticiones: REPETICIONES, concurrencia: CONCURRENCIA,
  'intervalo-ubicacion': INTERVALO_UBICACION, 'intervalo-oferta': INTERVALO_OFERTA,
  'intervalo-sondeo': INTERVALO_SONDEO,
})) {
  if (!Number.isFinite(valor) || valor <= 0) {
    console.error(`El valor de --${nombre} no es válido.\n\n${USO}`);
    process.exit(1);
  }
}

if (PLAZO_MS < DURACION_MS) {
  console.error('--plazo debe ser mayor o igual que --duracion-segundos.');
  process.exit(1);
}

if (!['pareada', 'densa'].includes(opciones.geometria)) {
  console.error('--geometria debe ser "pareada" o "densa".');
  process.exit(1);
}

if (opciones.geometria === 'pareada' && CHOFERES !== PASAJEROS) {
  console.error('--geometria pareada empareja por índice: --choferes y --pasajeros deben ser iguales.');
  process.exit(1);
}

const GEOMETRIA = opciones.geometria;

const SELLO = randomUUID().replaceAll('-', '').slice(0, 8).toUpperCase();
const ORIGEN = { latitud: -34.6037, longitud: -58.3816 };
const DESTINO = { latitud: -34.5889, longitud: -58.3930 };
const DESPLAZAMIENTO_PASAJEROS = 10_001;
const DOCUMENTO = { referencia: 'carga-documento', venceEn: '2090-12-31' };

const METROS_POR_GRADO_LAT = 111_320;

// Separación entre celdas en la geometría pareada. Tiene que ser holgadamente mayor que el
// radio de búsqueda del despacho (UBICACION_RADIO_BUSQUEDA_M, 3 km por omisión) para que el
// pasajero de una celda no alcance al chofer de la celda vecina. Con 8 km hay margen incluso
// si se sube el radio al doble.
const SEPARACION_PAREADA_M = 8_000;
const DISTANCIA_AL_CHOFER_M = 300;
const DISTANCIA_AL_DESTINO_M = 2_500;

function metrosPorGradoLng(latitud) {
  return METROS_POR_GRADO_LAT * Math.cos((latitud * Math.PI) / 180);
}

/** Corre un punto `metros` en la dirección `rumbo` (grados, 0 = norte). */
function desplazar({ latitud, longitud }, metros, rumbo) {
  const radianes = (rumbo * Math.PI) / 180;
  const destino = latitud + (metros * Math.cos(radianes)) / METROS_POR_GRADO_LAT;
  return {
    latitud: destino,
    longitud: longitud + (metros * Math.sin(radianes)) / metrosPorGradoLng(destino),
  };
}

/** Dispersa a los choferes en ~1 km alrededor del origen para que la búsqueda tenga trabajo. */
function cerca(indice) {
  const angulo = (indice * 137.508 * Math.PI) / 180;
  const radio = 0.009 * Math.sqrt((indice % 97) / 97);
  return {
    latitud: ORIGEN.latitud + radio * Math.cos(angulo),
    longitud: ORIGEN.longitud + radio * Math.sin(angulo),
  };
}

/**
 * Centro de la celda del par `indice`, en una cuadrícula cuadrada centrada en el origen.
 */
function celda(indice) {
  const lado = Math.ceil(Math.sqrt(Math.max(PASAJEROS, 1)));
  const mitad = Math.floor(lado / 2);
  const fila = Math.floor(indice / lado) - mitad;
  const columna = (indice % lado) - mitad;
  const latitud = ORIGEN.latitud + (fila * SEPARACION_PAREADA_M) / METROS_POR_GRADO_LAT;
  return {
    latitud,
    longitud: ORIGEN.longitud + (columna * SEPARACION_PAREADA_M) / metrosPorGradoLng(latitud),
  };
}

/** Dónde se para el chofer `indice`. */
function posicionDeChofer(indice) {
  return GEOMETRIA === 'densa' ? cerca(indice) : celda(indice);
}

/**
 * De dónde a dónde pide el pasajero `indice`.
 *
 * En `densa` cada pasajero pide desde su propio punto —si todos pidieran desde el mismo, las N
 * solicitudes ofertarían a los mismos pocos choferes y lo medido sería una contención inventada
 * por el script— pero igual todos ven a todos los choferes, así que parte de los viajes no
 * llega a formarse dentro de la ventana.
 *
 * En `pareada` cada par vive en su propia celda, separada de las demás por más que el radio de
 * búsqueda. El pasajero `i` tiene al chofer `i` a 300 m y al resto a más de 7 km, de modo que
 * es su único candidato posible: los N viajes se forman siempre y sin carrera. Eso deja la
 * medición limpia —se mide cuánto tarda el sistema en formar N viajes, no cuántos formó— a
 * cambio de que la búsqueda espacial deje de tener trabajo: la consulta por celdas geohash
 * devuelve una posición en lugar de N. Para cargar la búsqueda, `densa`; para medir la
 * tarea pesada del enunciado, `pareada`.
 */
function viajeDePasajero(indice) {
  if (GEOMETRIA === 'densa') {
    return { origen: cerca(indice + DESPLAZAMIENTO_PASAJEROS), destino: DESTINO };
  }
  const centro = celda(indice);
  return {
    origen: desplazar(centro, DISTANCIA_AL_CHOFER_M, 0),
    destino: desplazar(centro, DISTANCIA_AL_DESTINO_M, 90),
  };
}

async function llamar(ruta, { method = 'GET', token, body, esperado } = {}) {
  const encabezados = {};
  if (body !== undefined) encabezados['content-type'] = 'application/json';
  if (token) encabezados.authorization = `Bearer ${token}`;

  const comienzo = performance.now();
  let respuesta;
  try {
    respuesta = await fetch(`${BASE}${ruta}`, {
      method, headers: encabezados, body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (error) {
    return { estado: 0, cuerpo: null, ms: performance.now() - comienzo, error };
  }
  const ms = performance.now() - comienzo;

  const texto = await respuesta.text();
  let cuerpo = null;
  if (texto) {
    try { cuerpo = JSON.parse(texto); } catch { cuerpo = texto; }
  }

  if (esperado !== undefined && respuesta.status !== esperado) {
    throw new Error(
      `${method} ${ruta} devolvió ${respuesta.status}, se esperaba ${esperado}: ${texto.slice(0, 200)}`,
    );
  }
  return { estado: respuesta.status, cuerpo, ms };
}

/** Ejecuta `tareas` con un tope de concurrencia, para no tirar abajo el servidor en el alta. */
async function enTandas(cantidad, tope, tarea) {
  const resultados = new Array(cantidad);
  let siguiente = 0;
  const trabajador = async () => {
    for (;;) {
      const indice = siguiente;
      siguiente += 1;
      if (indice >= cantidad) return;
      resultados[indice] = await tarea(indice);
    }
  };
  await Promise.all(Array.from({ length: Math.min(tope, cantidad) }, trabajador));
  return resultados;
}

async function registrar(rol, etiqueta) {
  const email = `carga-${SELLO}-${etiqueta}@taxii.test`;
  const contrasena = 'Password123!';
  await llamar('/auth/registro', {
    method: 'POST', esperado: 201,
    body: { email, nombre: `Carga ${etiqueta}`, contrasena, rol },
  });
  const login = await llamar('/auth/login', {
    method: 'POST', esperado: 200, body: { email, contrasena },
  });
  return {
    email,
    token: login.cuerpo.tokens.acceso,
    usuarioId: login.cuerpo.usuario.id,
  };
}

async function prepararChofer(adminToken, indice, repeticion) {
  const chofer = await registrar('chofer', `r${repeticion}-chofer${indice}`);

  await llamar('/conductores/me', {
    method: 'PUT', token: chofer.token, esperado: 200,
    body: { telefono: '+54 11 5555-0000' },
  });

  const vehiculo = await llamar('/conductores/me/vehiculos', {
    method: 'POST', token: chofer.token, esperado: 201,
    body: {
      tipo: 'auto',
      patente: `C${randomUUID().replaceAll('-', '').slice(0, 8).toUpperCase()}`,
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
    body: { estado: 'habilitado', motivo: 'Preparación del simulador de carga' },
  });
  await llamar(`/conductores/vehiculos/${vehiculoId}/habilitacion`, {
    method: 'PATCH', token: adminToken, esperado: 200,
    body: { estado: 'habilitado', motivo: 'Preparación del simulador de carga' },
  });
  await llamar('/conductores/me/disponibilidad', {
    method: 'PUT', token: chofer.token, esperado: 200,
    body: { conectado: true, disponible: true, vehiculoId },
  });

  const posicion = posicionDeChofer(indice);
  await llamar('/ubicaciones/conductores/me', {
    method: 'PUT', token: chofer.token, esperado: 200,
    body: { ...posicion, exactitudMetros: 5 },
  });

  return { ...chofer, vehiculoId, posicion };
}

async function prepararPasajero(indice, repeticion) {
  const pasajero = await registrar('pasajero', `r${repeticion}-pasajero${indice}`);
  await llamar('/clientes/me', {
    method: 'PUT', token: pasajero.token, esperado: 200,
    body: { telefono: '+54 11 4444-0000' },
  });
  return { ...pasajero, ...viajeDePasajero(indice) };
}

function percentil(muestras, porcentaje) {
  if (muestras.length === 0) return null;
  const ordenadas = [...muestras].sort((a, b) => a - b);
  const posicion = Math.ceil((porcentaje / 100) * ordenadas.length) - 1;
  return ordenadas[Math.min(Math.max(posicion, 0), ordenadas.length - 1)];
}

function resumir(muestras, segundos) {
  return {
    n: muestras.length,
    p50: percentil(muestras, 50),
    p95: percentil(muestras, 95),
    p99: percentil(muestras, 99),
    max: muestras.length ? Math.max(...muestras) : null,
    porSegundo: segundos > 0 ? muestras.length / segundos : 0,
  };
}

const ms = (valor) => (valor === null ? '—' : `${valor.toFixed(1)} ms`);

/**
 * Cada chofer reporta su posición al ritmo configurado y acepta la primera oferta vigente que
 * vea.
 *
 * El sondeo de ofertas es del instrumento, no del sistema: un chofer real recibe la oferta por
 * push, así que `--intervalo-oferta` es un piso que este script le suma al tiempo hasta la
 * asignación. Se informa aparte, para que no se lea como latencia del sistema.
 */
function bucleChofer(chofer, indice, control, contadores) {
  return (async () => {
    let proximoReporte = 0;
    let asignado = false;
    while (!control.detenido) {
      if (performance.now() >= proximoReporte) {
        proximoReporte = performance.now() + INTERVALO_UBICACION;
        const reporte = await llamar('/ubicaciones/conductores/me', {
          method: 'PUT', token: chofer.token,
          body: { ...posicionDeChofer(indice), exactitudMetros: 5 },
        });
        contadores.ubicaciones += 1;
        if (reporte.estado !== 200) contadores.ubicacionesFallidas += 1;
      }

      // Un chofer con viaje asignado deja de mirar ofertas, igual que en la aplicación: sigue
      // reportando posición porque está manejando. Sin esto seguía aceptando ofertas ya
      // descartadas y el informe se llenaba de rechazos que no dicen nada del sistema.
      if (!asignado) {
        const ofertas = await llamar('/despacho/ofertas/me', { token: chofer.token });
        contadores.sondeosOferta += 1;
        const oferta = ofertas.cuerpo?.ofertas?.find((o) => o.estado === 'ofrecida');
        if (oferta) {
          const respuesta = await llamar(`/despacho/ofertas/${oferta.id}/respuesta`, {
            method: 'POST', token: chofer.token, body: { decision: 'aceptada' },
          });
          contadores.aceptaciones += 1;
          if (respuesta.estado === 200) asignado = true;
          else contadores.aceptacionesFallidas += 1;
        }
      }

      if (!control.detenido) await esperar(INTERVALO_OFERTA);
    }
  })();
}

/**
 * Un pasajero: una sola solicitud, disparada junto con todas las demás, y después el
 * seguimiento hasta que el sistema la resuelva.
 *
 * No hay espera entre viajes ni reintentos a propósito. Lo que se mide es la ráfaga
 * simultánea, y cualquier espaciado que agregue el script le daría al sistema un respiro que
 * en la aplicación real no existe: mediríamos el espaciado y no la sobrecarga.
 */
async function pedirYSeguir(pasajero, control, muestras, comienzo) {
  muestras.disparadas += 1;
  const solicitud = await llamar('/despacho/solicitudes', {
    method: 'POST', token: pasajero.token,
    body: { origen: pasajero.origen, destino: pasajero.destino },
  });

  // Sólo entra en los percentiles lo que obtuvo respuesta del servidor. Un `estado: 0` es un
  // fetch que abortó o que ni llegó, y su duración es la del timeout del instrumento: si se
  // registrara como latencia, los percentiles medirían el aborto. Se cuenta aparte, como
  // rechazo, que es lo que es.
  if (solicitud.estado !== 0) {
    muestras.solicitud.push(solicitud.ms);
  } else {
    muestras.sinRespuesta += 1;
  }

  if (solicitud.estado !== 201) {
    // `estado: 0` no es una respuesta HTTP sino un fetch que ni llegó. Bajo sobrecarga eso
    // suele ser el servidor cortando o rechazando la conexión, así que el motivo importa
    // tanto como el conteo: informarlo como "0" escondería la causa.
    if (solicitud.estado === 0) {
      const causa = solicitud.error?.cause?.code ?? solicitud.error?.code ??
        solicitud.error?.message ?? 'desconocida';
      muestras.rechazos.push(`conexión fallida: ${causa}`);
    } else {
      const codigo = solicitud.cuerpo?.error?.codigo;
      muestras.rechazos.push(codigo ? `${solicitud.estado} ${codigo}` : String(solicitud.estado));
    }
    return;
  }

  const solicitudId = solicitud.cuerpo.solicitud.id;

  while (!control.detenido) {
    const estado = await llamar(`/despacho/solicitudes/${solicitudId}`, { token: pasajero.token });
    muestras.sondeosSolicitud += 1;

    const actual = estado.cuerpo?.solicitud?.estado;
    if (actual === 'asignada') {
      // Medido desde el disparo de la ráfaga, no desde esta solicitud: al ser simultáneas, lo
      // que importa es cuánto tarda el sistema en resolver la ráfaga entera.
      muestras.asignacion.push(performance.now() - comienzo);
      return;
    }
    if (actual === 'sin_conductores') {
      muestras.sinConductores += 1;
      return;
    }
    if (actual === 'cancelada') {
      muestras.canceladas += 1;
      return;
    }

    await esperar(INTERVALO_SONDEO);
  }

  muestras.sinResolver += 1;
}

function bucleSalud(control, muestras) {
  return (async () => {
    while (!control.detenido) {
      const respuesta = await llamar('/health');
      if (respuesta.estado !== 0) {
        muestras.salud.push(respuesta.ms);
      }
      await esperar(100);
    }
  })();
}

async function rafaga({ adminToken, choferes, pasajeros, repeticion }) {
  await llamar('/metricas/reiniciar', { method: 'POST', token: adminToken });

  const control = { detenido: false };
  const muestras = {
    solicitud: [], asignacion: [], salud: [], rechazos: [],
    disparadas: 0, sinRespuesta: 0,
    sinConductores: 0, canceladas: 0, sinResolver: 0, sondeosSolicitud: 0,
  };
  const contadores = {
    ubicaciones: 0, ubicacionesFallidas: 0, sondeosOferta: 0,
    aceptaciones: 0, aceptacionesFallidas: 0,
  };

  const tareasChoferes = choferes.map((c, i) => bucleChofer(c, i, control, contadores));
  const tareaSalud = bucleSalud(control, muestras);

  // Una vuelta de reporte antes de disparar: si no, el despacho buscaría candidatos sobre
  // posiciones del alta y no sobre choferes que están reportando, que es el caso real.
  await esperar(Math.min(INTERVALO_UBICACION, 2000));

  console.info(`\nDisparando ${pasajeros.length} solicitudes simultáneas...`);
  const comienzo = performance.now();
  const seguimientos = pasajeros.map((p) => pedirYSeguir(p, control, muestras, comienzo));

  await Promise.all([
    Promise.race([
      Promise.allSettled(seguimientos),
      esperar(PLAZO_MS),
    ]),
    esperar(DURACION_MS),
  ]);
  const segundos = (performance.now() - comienzo) / 1000;
  const metricas = await llamar('/metricas', { token: adminToken });

  control.detenido = true;
  await Promise.allSettled([...seguimientos, ...tareasChoferes, tareaSalud]);

  return {
    nombre: `repetición ${repeticion}`,
    repeticion, segundos, muestras, contadores,
    solicitud: resumir(muestras.solicitud, segundos),
    asignacion: resumir(muestras.asignacion, segundos),
    salud: resumir(muestras.salud, segundos),
    proceso: metricas.cuerpo,
  };
}

function informar(resultados) {
  console.info('\n════ Resultados ════\n');
  const fila = (etiqueta, valores) => console.info(`  ${etiqueta.padEnd(38)}${valores.join('')}`);
  const col = (v) => String(v).padStart(18);
  const titulo = (texto) => console.info(`\n  ${texto}`);

  console.info(`  ${''.padEnd(38)}${resultados.map((r) => col(r.nombre)).join('')}`);
  console.info(`  ${'-'.repeat(38 + 18 * resultados.length)}`);

  titulo('La ráfaga');
  fila('solicitudes disparadas', resultados.map((r) => col(r.muestras.disparadas)));
  fila('con respuesta del servidor', resultados.map((r) => col(r.solicitud.n)));
  fila('abortadas sin respuesta', resultados.map((r) => col(r.muestras.sinRespuesta)));
  fila('POST /despacho/solicitudes p50', resultados.map((r) => col(ms(r.solicitud.p50))));
  fila('POST /despacho/solicitudes p95', resultados.map((r) => col(ms(r.solicitud.p95))));
  fila('POST /despacho/solicitudes p99', resultados.map((r) => col(ms(r.solicitud.p99))));
  fila('POST /despacho/solicitudes máximo', resultados.map((r) => col(ms(r.solicitud.max))));
  fila('POST /despacho/solicitudes por s', resultados.map((r) => col(r.solicitud.porSegundo.toFixed(1))));

  titulo('Resolución de la ráfaga');
  fila('asignadas', resultados.map((r) => col(r.asignacion.n)));
  fila('hasta la asignación p50', resultados.map((r) => col(ms(r.asignacion.p50))));
  fila('hasta la asignación p95', resultados.map((r) => col(ms(r.asignacion.p95))));
  fila('hasta la asignación p99', resultados.map((r) => col(ms(r.asignacion.p99))));
  fila('hasta la asignación máximo', resultados.map((r) => col(ms(r.asignacion.max))));
  fila('sin conductores', resultados.map((r) => col(r.muestras.sinConductores)));
  fila('canceladas', resultados.map((r) => col(r.muestras.canceladas)));
  fila('rechazadas al pedir', resultados.map((r) => col(r.muestras.rechazos.length)));
  fila('sin resolver al cerrar ventana', resultados.map((r) => col(r.muestras.sinResolver)));
  fila('ráfaga resuelta en', resultados.map((r) => col(`${r.segundos.toFixed(1)} s`)));

  titulo('El resto de la API durante la ráfaga');
  fila('GET /health p50', resultados.map((r) => col(ms(r.salud.p50))));
  fila('GET /health p95', resultados.map((r) => col(ms(r.salud.p95))));
  fila('GET /health p99', resultados.map((r) => col(ms(r.salud.p99))));

  titulo('El proceso');
  fila('lag event loop p50', resultados.map((r) => col(ms(r.proceso?.lagEventLoop?.p50Ms ?? null))));
  fila('lag event loop p95', resultados.map((r) => col(ms(r.proceso?.lagEventLoop?.p95Ms ?? null))));
  fila('lag event loop p99', resultados.map((r) => col(ms(r.proceso?.lagEventLoop?.p99Ms ?? null))));
  fila('lag event loop máximo', resultados.map((r) => col(ms(r.proceso?.lagEventLoop?.maxMs ?? null))));
  fila('CPU del proceso', resultados.map((r) => col(`${r.proceso?.cpu?.porcentaje ?? '—'} %`)));
  fila('CPU total del proceso', resultados.map((r) => col(`${r.proceso?.cpu?.totalMs ?? '—'} ms`)));
  fila('memoria RSS', resultados.map((r) => col(`${r.proceso?.memoria?.rssMiB ?? '—'} MiB`)));
  fila('heap usado', resultados.map((r) => col(`${r.proceso?.memoria?.heapUsadoMiB ?? '—'} MiB`)));

  titulo('Peticiones que agregó el instrumento');
  fila('ubicaciones reportadas', resultados.map((r) => col(r.contadores.ubicaciones)));
  fila('sondeos de oferta', resultados.map((r) => col(r.contadores.sondeosOferta)));
  fila('sondeos de solicitud', resultados.map((r) => col(r.muestras.sondeosSolicitud)));
  fila('aceptaciones enviadas', resultados.map((r) => col(r.contadores.aceptaciones)));

  // Una solicitud que no aparece en ninguna fila es un error del instrumento, no un
  // resultado: si el total no cierra, el informe lo dice en lugar de dejarlo pasar.
  for (const r of resultados) {
    const contadas = r.asignacion.n + r.muestras.sinConductores + r.muestras.canceladas +
      r.muestras.rechazos.length + r.muestras.sinResolver;
    if (contadas !== r.muestras.disparadas) {
      console.info(
        `\n  ⚠ ${r.nombre}: ${r.muestras.disparadas} disparadas pero ${contadas} contadas. ` +
        'Faltan filas en el informe.',
      );
    }
  }

  // Una medición donde buena parte de las peticiones abortó no es una medición lenta: es una
  // medición inválida, porque los percentiles se calculan sobre las pocas que sí contestaron.
  // Esto se avisa fuerte, porque exactamente este caso pasó inadvertido una vez y se publicaron
  // percentiles que eran el techo del instrumento.
  for (const r of resultados) {
    const proporcion = r.muestras.disparadas
      ? r.muestras.sinRespuesta / r.muestras.disparadas : 0;
    if (proporcion >= 0.05) {
      console.info('');
      console.info(`  ⚠ ${r.nombre}: ${r.muestras.sinRespuesta} de ${r.muestras.disparadas} ` +
        `peticiones (${Math.round(proporcion * 100)}%) abortaron sin respuesta.`);
      console.info(`    Los percentiles de arriba salen sólo de las ${r.solicitud.n} que sí`);
      console.info('    contestaron, así que NO describen el comportamiento del sistema bajo');
      console.info(`    esta carga. Subí --timeout-peticion (ahora ${TIMEOUT_MS / 1000} s) por`);
      console.info('    encima de la latencia esperada y volvé a medir.');
    }
  }

  const rechazos = resultados.flatMap((r) => r.muestras.rechazos);
  if (rechazos.length > 0) {
    const porCodigo = rechazos.reduce((acc, e) => ({ ...acc, [e]: (acc[e] ?? 0) + 1 }), {});
    console.info(`\n  Solicitudes rechazadas: ${JSON.stringify(porCodigo)}`);
  }

  const fallos = resultados.flatMap((r) => [
    r.contadores.ubicacionesFallidas > 0 ? `${r.contadores.ubicacionesFallidas} reportes de posición` : null,
    r.contadores.aceptacionesFallidas > 0 ? `${r.contadores.aceptacionesFallidas} aceptaciones (perdieron la carrera)` : null,
  ]).filter(Boolean);
  if (fallos.length > 0) console.info(`  Rechazos esperables por la carrera: ${fallos.join(', ')}`);

  console.info('');
  console.info(`  El tiempo hasta la asignación incluye hasta ${INTERVALO_OFERTA} ms de espera del`);
  console.info('  sondeo del chofer y ' + `${INTERVALO_SONDEO} ms del sondeo del pasajero: son pisos del`);
  console.info('  instrumento, no del sistema. Un cliente real recibiría la oferta por push.');
  console.info('');
}

async function guardarSalida(resultados) {
  await mkdir(dirname(SALIDA), { recursive: true });
  const contenido = {
    generadoEn: new Date().toISOString(),
    parametros: {
      url: BASE, choferes: CHOFERES, pasajeros: PASAJEROS, geometria: GEOMETRIA,
      duracionSegundos: DURACION_MS / 1000, repeticiones: REPETICIONES,
      plazoSegundos: PLAZO_MS / 1000, intervaloUbicacion: INTERVALO_UBICACION,
      intervaloOferta: INTERVALO_OFERTA, intervaloSondeo: INTERVALO_SONDEO,
    },
    resultados,
  };
  await writeFile(SALIDA, `${JSON.stringify(contenido, null, 2)}\n`);
  console.info(`\nDatos crudos guardados en ${SALIDA}`);
}

// ─────────────────────────────── ejecución ───────────────────────────────

const salud = await llamar('/health');
if (salud.estado !== 200) {
  console.error(`El servidor no responde en ${BASE}. ¿Está levantado?`);
  process.exit(1);
}

console.info(`Servidor: ${BASE}`);
console.info(
  `Choferes: ${CHOFERES} · Pasajeros: ${PASAJEROS} · ` +
  `Ventana: ${DURACION_MS / 1000} s · Repeticiones: ${REPETICIONES} · Plazo: ${PLAZO_MS / 1000} s`,
);
console.info(
  GEOMETRIA === 'pareada'
    ? 'Geometría: pareada · un chofer por pasajero, sin competencia entre viajes.'
    : 'Geometría: densa · todos en ~1 km, los viajes compiten por los mismos choferes.',
);

const admin = await llamar('/auth/login', {
  method: 'POST', esperado: 200,
  body: { email: opciones.admin, contrasena: opciones['admin-contrasena'] },
});
const adminToken = admin.cuerpo.tokens.acceso;

const verificacion = await llamar('/metricas', { token: adminToken });
if (verificacion.estado !== 200) {
  console.error('GET /metricas no responde 200: el servidor no expone el lag del event loop.');
  console.error('Sin eso no se puede medir lo que pide el bloque 7.');
  process.exit(1);
}

const resultados = [];
for (let repeticion = 1; repeticion <= REPETICIONES; repeticion += 1) {
  console.info(`\nRepetición ${repeticion} de ${REPETICIONES}`);

  console.info(`Preparando ${PASAJEROS} pasajeros...`);
  const pasajeros = await enTandas(PASAJEROS, CONCURRENCIA, (i) =>
    prepararPasajero(i, repeticion));

  console.info(`Preparando ${CHOFERES} choferes (10 peticiones cada uno)...`);
  const comienzoAlta = performance.now();
  const choferes = await enTandas(CHOFERES, CONCURRENCIA, (i) =>
    prepararChofer(adminToken, i, repeticion));
  console.info(`Listo en ${((performance.now() - comienzoAlta) / 1000).toFixed(1)} s.`);

  resultados.push(await rafaga({ adminToken, choferes, pasajeros, repeticion }));
}

informar(resultados);
if (SALIDA) {
  await guardarSalida(resultados);
}

if (cerrarPropio) {
  console.info('  Con --propio el generador y el servidor comparten event loop, así que parte');
  console.info('  de la latencia medida la causa este mismo script. Para números absolutos,');
  console.info('  levantá el servidor aparte y medí con --url.');
  console.info('');
  await cerrarPropio();
}
