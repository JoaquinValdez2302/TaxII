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

/**
 * Cuántos candidatos elegibles devuelve `buscarCercanos` cuando quien llama no pide una
 * cantidad. Es el caso de la ruta de operación, que muestra una lista para mirar; el despacho
 * sí pide una cantidad concreta, la que va a ofertar.
 */
const CANDIDATOS_POR_OMISION = 20;

/**
 * Cuántos conductores se está dispuesto a evaluar por cada candidato pedido, antes de darse
 * por vencido. Acota el caso en que casi nadie resulta elegible: sin este tope, pedir 3
 * candidatos entre 500 conductores no elegibles volvería a recorrerlos a todos.
 *
 * El valor es holgado a propósito, y no cuesta nada en el caso sano: el bucle corta apenas
 * reúne los candidatos pedidos, así que con conductores libres cerca evalúa tres y se va. El
 * tope sólo entra en juego cuando los más cercanos están ocupados, y ahí conviene que mire
 * lejos antes que devolver vacío. Con 5 era demasiado corto: en una medición con un tercio de
 * los conductores ocupados, las solicitudes cuyos 15 vecinos estaban todos tomados se
 * quedaban sin ninguna oferta, y la tasa de asignación caía repetición a repetición.
 */
const FACTOR_DE_EXPLORACION = 25;

/**
 * Tope de conteo de `contarCercanos`. Ocho alcanza para lo que el cartel tiene que decir —si
 * hay uno, si hay varios, si no hay ninguno— y acota el costo: cada candidato evaluado son
 * varias consultas, y esto se consulta cada vez que el pasajero mueve el pin del origen.
 */
const TOPE_DE_CONTEO = 8;

export function crearCasosUbicacion({
  repositorio,
  servicioConductores,
  servicioMapas,
  servicioViajes,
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

  const casos = {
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

      // Seguimiento en vivo (ADR 8, decisión 5). M4 no sabe qué es un viaje: avisa por el
      // puerto y es M6, del otro lado, quien decide si este conductor tiene un viaje activo
      // y a quién le importa su posición.
      //
      // El fallo no puede voltear el reporte: la posición ya está guardada y es el dato que
      // alimenta al despacho. El seguimiento es un añadido sobre un hecho consumado, así que
      // se traga el error acá. El adaptador del puerto lo registra, que es donde hay logger.
      try {
        await servicioViajes?.publicarPosicionDeConductor?.({
          conductorUsuarioId: actor.id,
          posicion: guardada.aPublico(),
        });
      } catch {
        // Deliberado: ver arriba.
      }

      return { posicion: guardada.aPublico() };
    },

    /**
     * Puerto interno para M6: el «puerto futuro» que `puertos.js` ya anticipaba. No recibe
     * `actor` a propósito, igual que `buscarCercanos`: lo llama otro módulo del sistema y no
     * un usuario, y quien autoriza es M6 sobre el viaje. No se expone en ninguna ruta, y por
     * eso no reemplaza a `obtenerPosicionVigente`, que sí verifica al actor.
     */
    async obtenerPosicionDeConductor({ conductorUsuarioId }) {
      const posicion = await repositorio.obtenerVigente(conductorUsuarioId);
      return posicion ? posicion.aPublico() : null;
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

    /**
     * Candidatos más cercanos a un punto.
     *
     * Primero se ordena por distancia, que es aritmética local, y recién después se consulta
     * por los primeros. El orden importa: antes se evaluaba a TODOS los conductores del radio
     * —dos esperas cada uno, una a M3 y otra al servicio de mapas— y se ordenaba al final,
     * para después quedarse con tres. Con 500 conductores dentro del radio eso eran 1000
     * esperas secuenciales por solicitud para emitir 3 ofertas: el 99% del trabajo se tiraba.
     * En la ráfaga de 500 pedidos simultáneos ninguno llegaba a responder en dos minutos.
     *
     * La distancia es lo único que decide el orden, y se puede calcular sin preguntarle nada
     * a nadie. Así que ahora se recorre la lista ya ordenada y se consulta sólo hasta reunir
     * los candidatos pedidos. El resultado es el mismo —los elegidos salen igual de entre los
     * más cercanos— con una fracción de las consultas.
     */
    async buscarCercanos({
      origen, radio, tipoVehiculo, plazas = 1, accesible = false,
      limite = CANDIDATOS_POR_OMISION, excluidos,
    }) {
      const normalizado = normalizarCoordenadas(
        origen.latitud, origen.longitud, 'ORIGEN_INVALIDO',
      );
      const radioMetros = radio ?? configuracion.radioBusquedaM;
      const geohashes = celdasCercanas(
        normalizado.latitud, normalizado.longitud, radioMetros, configuracion.geohashPrecision,
      );
      const desde = new Date(ahora().getTime() - configuracion.ttlMs);
      const posiciones = await repositorio.buscarVigentesEnCeldas({ geohashes, desde });

      const descartados = excluidos instanceof Set ? excluidos : new Set(excluidos ?? []);
      const cuantos = Math.max(1, limite);

      // Fase sin esperas: distancia, radio, exclusiones y orden.
      const porDistancia = posiciones
        .map((posicion) => ({ posicion, distancia: distanciaHaversine(normalizado, posicion) }))
        .filter(({ posicion, distancia }) => (
          distancia <= radioMetros && !descartados.has(posicion.conductorUsuarioId)
        ))
        .sort((a, b) => a.distancia - b.distancia);

      // Fase con esperas: sólo sobre la cabeza de la lista.
      const tope = cuantos * FACTOR_DE_EXPLORACION;
      const candidatos = [];
      let evaluados = 0;

      for (const { posicion, distancia } of porDistancia) {
        if (candidatos.length >= cuantos || evaluados >= tope) {
          break;
        }
        evaluados += 1;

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

      return {
        origen: normalizado,
        radio: radioMetros,
        candidatos: candidatos.map((candidato) => candidato.aPublico()),
      };
    },

    /**
     * Cuántos conductores elegibles hay cerca de un punto. Lo usa el pasajero al marcar el
     * origen, antes de pedir nada, y es lo único de la búsqueda que se le expone: devuelve un
     * número y no la lista, porque para decidir si pedir un viaje alcanza con saber que hay
     * alguien, y cualquier dato por conductor —vehículo, distancia, patente— sería contar de
     * más sobre gente que no eligió ser consultada.
     *
     * Cuenta hasta `tope` y avisa si lo alcanzó, en lugar de recorrer todos los conductores
     * del radio: evaluar la elegibilidad de cada candidato cuesta varias consultas, y para un
     * cartel que dice «hay choferes cerca» no hace falta saber si son nueve o noventa.
     */
    async contarCercanos({
      origen, radio, tipoVehiculo, plazas = 1, accesible = false, tope = TOPE_DE_CONTEO,
    }) {
      const { origen: normalizado, radio: radioMetros, candidatos } = await casos.buscarCercanos({
        origen, radio, tipoVehiculo, plazas, accesible, limite: Math.max(1, tope),
      });

      return {
        origen: normalizado,
        radio: radioMetros,
        cantidad: candidatos.length,
        topeAlcanzado: candidatos.length >= Math.max(1, tope),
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

  return casos;
}
