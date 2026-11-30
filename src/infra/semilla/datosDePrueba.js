import { USUARIOS_DE_PRUEBA } from './usuariosDePrueba.js';

/**
 * Datos de prueba más allá de las cuentas: perfiles, vehículo, documentación, habilitación,
 * disponibilidad, posición y método de pago.
 *
 * Existe para que probar la aplicación no empiece por media hora de alta de datos. Un chofer
 * recién creado no puede hacer nada: no tiene perfil, ni vehículo, ni documentos, y hasta que
 * un administrador lo habilite no recibe una sola oferta. Con dos choferes y dos pasajeros
 * —el mínimo para un viaje compartido— eso son más de veinte formularios cada vez que se
 * reinicia la base. Esta siembra deja a los cuatro listos para operar.
 *
 * Se hace a través de los casos de uso y no escribiendo en las tablas, por dos razones: las
 * reglas de negocio se aplican igual —un vehículo sin documentación vigente no se habilita— y
 * el mismo código funciona con `PERSISTENCIA=memoria` y con PostgreSQL.
 *
 * Los vencimientos se calculan en el momento de sembrar y no son constantes del repositorio:
 * una fecha fija escrita hoy vence en algún momento, y a partir de ahí los choferes sembrados
 * dejan de ser elegibles sin que nadie toque nada. Esa es justo la clase de falla que aparece
 * durante una demostración.
 */

/** Años de vigencia de la documentación sembrada, contados desde la siembra. */
const ANIOS_DE_VIGENCIA = 10;

/** Obelisco. Los choferes se siembran alrededor, dentro del radio de búsqueda por omisión. */
const CENTRO = Object.freeze({ latitud: -34.6037, longitud: -58.3816 });

/** Separación entre choferes sembrados: cerca del centro, pero no en el mismo punto. */
const SEPARACION_GRADOS = 0.004;

const PERFILES_CHOFER = Object.freeze({
  'driver1@taxii.test': {
    perfil: { telefono: '+54 9 11 4000-0001', biografia: 'Chofer de prueba uno.' },
    vehiculo: {
      tipo: 'auto',
      patente: 'TAXII01',
      marca: 'Toyota',
      modelo: 'Corolla',
      anio: 2021,
      capacidadPasajeros: 5,
      accesible: false,
    },
  },
  'driver2@taxii.test': {
    perfil: { telefono: '+54 9 11 4000-0002', biografia: 'Chofer de prueba dos.' },
    vehiculo: {
      tipo: 'auto',
      patente: 'TAXII02',
      marca: 'Renault',
      modelo: 'Logan',
      anio: 2022,
      capacidadPasajeros: 5,
      accesible: true,
    },
  },
});

const PERFILES_PASAJERO = Object.freeze({
  'passenger1@taxii.test': { telefono: '+54 9 11 5000-0001' },
  'passenger2@taxii.test': { telefono: '+54 9 11 5000-0002' },
});

/** Tarjeta simulada que la pasarela acepta. La que rechaza se agrega a mano cuando se quiere. */
const TOKEN_DE_PAGO = 'tok_visa_4242';

function fechaDeVencimiento(ahora) {
  const vence = new Date(ahora.getTime());
  vence.setUTCFullYear(vence.getUTCFullYear() + ANIOS_DE_VIGENCIA);
  return vence.toISOString().slice(0, 10);
}

function actorDe(usuario) {
  return { id: usuario.id, rol: usuario.rol, email: usuario.email };
}

function posicionDeChofer(indice) {
  return {
    latitud: CENTRO.latitud + indice * SEPARACION_GRADOS,
    longitud: CENTRO.longitud + indice * SEPARACION_GRADOS,
  };
}

async function usuarioPorEmail(repositorioUsuarios, email) {
  const usuario = await repositorioUsuarios.buscarPorEmailNormalizado(email.trim().toLowerCase());
  return usuario ? usuario.aPublico() : null;
}

/**
 * @returns {Promise<{choferes: number, pasajeros: number, omitidos: number}>}
 */
export async function sembrarDatosDePrueba({
  casosConductores,
  casosClientes,
  casosTarifas,
  casosUbicacion,
  repositorioUsuarios,
  reloj,
  registrar = () => {},
}) {
  const venceEn = fechaDeVencimiento(reloj.ahora());
  const documento = { referencia: 'semilla-de-prueba', venceEn };

  const administrador = await usuarioPorEmail(repositorioUsuarios, 'admin@taxii.test');
  if (!administrador) {
    registrar('siembra de datos omitida: no hay administrador sembrado');
    return { choferes: 0, pasajeros: 0, omitidos: 0 };
  }
  const actorAdministrador = actorDe(administrador);

  let choferes = 0;
  let pasajeros = 0;
  let omitidos = 0;
  let indice = 0;

  for (const semilla of USUARIOS_DE_PRUEBA) {
    const usuario = await usuarioPorEmail(repositorioUsuarios, semilla.email);
    if (!usuario) {
      omitidos += 1;
      continue;
    }
    const actor = actorDe(usuario);

    if (semilla.rol === 'chofer' && PERFILES_CHOFER[semilla.email]) {
      const posicion = posicionDeChofer(indice);
      indice += 1;
      const listo = await prepararChofer({
        actor,
        actorAdministrador,
        datos: PERFILES_CHOFER[semilla.email],
        documento,
        posicion,
        casosConductores,
        casosUbicacion,
        registrar,
      });
      if (listo) choferes += 1; else omitidos += 1;
      continue;
    }

    if (semilla.rol === 'pasajero') {
      const listo = await prepararPasajero({
        actor,
        telefono: PERFILES_PASAJERO[semilla.email]?.telefono ?? null,
        casosClientes,
        casosTarifas,
        registrar,
      });
      if (listo) pasajeros += 1; else omitidos += 1;
    }
  }

  return { choferes, pasajeros, omitidos };
}

/**
 * Deja un chofer en condiciones de recibir ofertas. El orden no es arbitrario: la habilitación
 * exige documentación vigente, y la disponibilidad exige el vehículo habilitado.
 *
 * Es idempotente por la patente: si el vehículo ya está, este chofer ya pasó por acá y lo
 * único que se vuelve a hacer es anunciarlo y reportar su posición, que caduca por TTL.
 */
async function prepararChofer({
  actor, actorAdministrador, datos, documento, posicion,
  casosConductores, casosUbicacion, registrar,
}) {
  try {
    await casosConductores.crearOActualizarPerfil({ actor, datos: datos.perfil });

    const { vehiculos } = await casosConductores.listarVehiculos({ actor, usuarioId: actor.id });
    let vehiculo = vehiculos.find((candidato) => candidato.patente === datos.vehiculo.patente);

    if (!vehiculo) {
      const creado = await casosConductores.crearVehiculo({ actor, datos: datos.vehiculo });
      vehiculo = creado.vehiculo;

      await casosConductores.actualizarDocumento({ actor, tipo: 'licencia', datos: documento });
      for (const tipo of ['seguro', 'cedula']) {
        await casosConductores.actualizarDocumento({
          actor, tipo, vehiculoId: vehiculo.id, datos: documento,
        });
      }

      await casosConductores.revisarConductor({
        actor: actorAdministrador,
        usuarioId: actor.id,
        estado: 'habilitado',
        motivo: 'Habilitado por la siembra de datos de prueba.',
      });
      await casosConductores.revisarVehiculo({
        actor: actorAdministrador,
        vehiculoId: vehiculo.id,
        estado: 'habilitado',
        motivo: 'Habilitado por la siembra de datos de prueba.',
      });
    }

    await casosConductores.establecerDisponibilidad({
      actor,
      datos: { conectado: true, disponible: true, vehiculoId: vehiculo.id },
    });

    /**
     * La posición se reporta siempre, incluso cuando el resto ya estaba, porque es lo único de
     * esta siembra que caduca: un chofer disponible sin posición vigente no aparece en ninguna
     * búsqueda.
     *
     * Y caduca rápido. `UBICACION_TTL_MS` son 30 segundos por omisión, así que esta posición
     * sirve para una prueba inmediata después de sembrar y nada más. Para una sesión de prueba
     * de verdad el chofer tiene que estar reportando —la pantalla `/chofer/ubicacion` lo hace
     * cada 5 segundos mientras está abierta, y el cliente de consola con `chofer ubicacion`—, o
     * hay que subir `UBICACION_TTL_MS`. Eso no es algo que la siembra pueda resolver escribiendo
     * una fila: el TTL existe justamente para que un chofer que dejó de reportar no reciba
     * ofertas que nadie va a contestar.
     */
    await casosUbicacion.registrarPosicion({ actor, datos: posicion });

    return true;
  } catch (error) {
    registrar(`siembra del chofer ${actor.email} incompleta: ${error.codigo ?? error.message}`);
    return false;
  }
}

/** Perfil y una tarjeta simulada predeterminada, que es lo que exige pagar un viaje. */
async function prepararPasajero({ actor, telefono, casosClientes, casosTarifas, registrar }) {
  try {
    await casosClientes.crearOActualizarPerfil({ actor, datos: { telefono } });

    const { metodos } = await casosTarifas.listarMetodosPago({ actor });
    if (metodos.length === 0) {
      await casosTarifas.registrarMetodoPago({
        actor,
        datos: { token: TOKEN_DE_PAGO, alias: 'Tarjeta de prueba' },
      });
    }

    return true;
  } catch (error) {
    registrar(`siembra del pasajero ${actor.email} incompleta: ${error.codigo ?? error.message}`);
    return false;
  }
}
