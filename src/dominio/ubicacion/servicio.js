import {
  ErrorDeAutorizacion, ErrorDeConflicto, ErrorDeValidacion, ErrorNoEncontrado,
} from '../errores.js';
import { ROLES } from '../identidad/Usuario.js';
import { ConductorCercano, Posicion } from './modelos.js';
import {
  celdasCercanas, codificarGeohash, coordenadasValidas, distanciaHaversine,
  exactitudValida, rumboValido,
} from './valores.js';

const TOLERANCIA_MARCA_FUTURA_MS = 60_000;

export function crearCasosUbicacion({
  repositorio,
  servicioConductores,
  servicioMapas,
  reloj,
  configuracion,
}) {
  const ahora = () => reloj.ahora();

  function exigirConductor(actor) {
    if (actor.rol !== ROLES.CHOFER) {
      throw new ErrorDeAutorizacion('USUARIO_NO_ES_CONDUCTOR', 'Se requiere el rol de conductor.');
    }
  }

  async function exigirConectado(actor) {
    const estado = await servicioConductores.consultarEstadoOperativo({ usuarioId: actor.id });
    if (!estado || estado.estadoOperativo === 'desconectado') {
      throw new ErrorDeConflicto('CONDUCTOR_NO_CONECTADO', 'El conductor debe estar conectado para reportar ubicación.');
    }
  }

  function normalizarCoordenadas(latitud, longitud, codigo) {
    if (!coordenadasValidas(latitud, longitud)) {
      throw new ErrorDeValidacion(codigo, 'Las coordenadas están fuera de rango.');
    }
    return { latitud, longitud };
  }

  function normalizarMarcaTemporal(valor) {
    const recibidaEn = ahora();
    const registradaEn = valor ? new Date(valor) : recibidaEn;
    if (Number.isNaN(registradaEn.getTime())) {
      throw new ErrorDeValidacion('MARCA_TEMPORAL_INVALIDA', 'La marca temporal de la posición no es válida.');
    }
    if (registradaEn.getTime() - recibidaEn.getTime() > TOLERANCIA_MARCA_FUTURA_MS) {
      throw new ErrorDeValidacion('MARCA_TEMPORAL_INVALIDA', 'La marca temporal de la posición está en el futuro.');
    }
    return { registradaEn, recibidaEn };
  }

  return {
    async registrarPosicion({ actor, datos }) {
      exigirConductor(actor);
      await exigirConectado(actor);
      const { latitud, longitud } = normalizarCoordenadas(
        datos.latitud, datos.longitud, 'COORDENADAS_INVALIDAS',
      );
      if (!exactitudValida(datos.exactitudMetros)) {
        throw new ErrorDeValidacion('EXACTITUD_INVALIDA', 'La exactitud debe ser un número no negativo.');
      }
      if (!rumboValido(datos.rumbo)) {
        throw new ErrorDeValidacion('RUMBO_INVALIDO', 'El rumbo debe estar entre 0 y 359 grados.');
      }
      const { registradaEn, recibidaEn } = normalizarMarcaTemporal(datos.registradaEn);
      const posicion = new Posicion({
        conductorUsuarioId: actor.id,
        latitud,
        longitud,
        exactitudM: datos.exactitudMetros ?? null,
        rumbo: datos.rumbo ?? null,
        geohash: codificarGeohash(latitud, longitud, configuracion.geohashPrecision),
        registradaEn,
        recibidaEn,
      });
      const guardada = await repositorio.guardarPosicion(posicion);
      if (!guardada) {
        throw new ErrorDeConflicto('POSICION_ANTIGUA', 'La posición reportada es más antigua que la vigente.');
      }
      return { posicion: guardada.aPublico() };
    },

    async obtenerPosicionVigente({ actor, usuarioId }) {
      if (actor.id !== usuarioId && ![ROLES.OPERADOR, ROLES.ADMINISTRADOR].includes(actor.rol)) {
        throw new ErrorDeAutorizacion('UBICACION_AJENA', 'No tiene acceso a la ubicación de este conductor.');
      }
      const posicion = await repositorio.obtenerVigente(usuarioId);
      if (!posicion) {
        throw new ErrorNoEncontrado('POSICION_NO_REGISTRADA', 'El conductor no registró una ubicación vigente.');
      }
      return { posicion: posicion.aPublico() };
    },

    async buscarCercanos({ origen, radio, tipoVehiculo, plazas = 1, accesible = false }) {
      const normalizado = normalizarCoordenadas(
        origen.latitud, origen.longitud, 'ORIGEN_INVALIDO',
      );
      const radioMetros = radio ?? configuracion.radioBusquedaM;
      const geohashes = celdasCercanas(
        normalizado.latitud, normalizado.longitud, radioMetros, configuracion.geohashPrecision,
      );
      const desde = new Date(ahora().getTime() - configuracion.ttlMs);
      const posiciones = await repositorio.buscarVigentesEnCeldas({ geohashes, desde });

      const candidatos = [];
      for (const posicion of posiciones) {
        const distancia = distanciaHaversine(normalizado, posicion);
        if (distancia > radioMetros) {
          continue;
        }
        const elegible = await servicioConductores.evaluarCandidato({
          usuarioId: posicion.conductorUsuarioId,
          tipo: tipoVehiculo,
          plazas,
          accesible,
        });
        if (!elegible?.elegible) {
          continue;
        }
        const ruta = await servicioMapas.estimarRuta({
          origen: { latitud: posicion.latitud, longitud: posicion.longitud },
          destino: normalizado,
        });
        candidatos.push(new ConductorCercano({
          conductorUsuarioId: posicion.conductorUsuarioId,
          vehiculoId: elegible.vehiculoId,
          tipo: elegible.tipo,
          plazas: elegible.plazas,
          accesible: elegible.accesible,
          distanciaMetros: Math.round(distancia),
          etaSegundos: ruta.duracionSegundos,
        }));
      }
      candidatos.sort((a, b) => a.distanciaMetros - b.distanciaMetros);
      return {
        origen: normalizado,
        radio: radioMetros,
        candidatos: candidatos.map((candidato) => candidato.aPublico()),
      };
    },

    async estimarEta({ origen, destino }) {
      const origenNormalizado = normalizarCoordenadas(
        origen.latitud, origen.longitud, 'ORIGEN_INVALIDO',
      );
      const destinoNormalizado = normalizarCoordenadas(
        destino.latitud, destino.longitud, 'DESTINO_INVALIDO',
      );
      const ruta = await servicioMapas.estimarRuta({
        origen: origenNormalizado,
        destino: destinoNormalizado,
      });
      return {
        origen: origenNormalizado,
        destino: destinoNormalizado,
        distanciaMetros: ruta.distanciaMetros,
        duracionSegundos: ruta.duracionSegundos,
      };
    },

    async geocodificar({ direccion }) {
      const resultado = await servicioMapas.geocodificar({ direccion });
      if (!resultado) {
        throw new ErrorNoEncontrado('DIRECCION_NO_GEOCODIFICABLE', 'La dirección no pudo resolverse.');
      }
      return resultado;
    },
  };
}
