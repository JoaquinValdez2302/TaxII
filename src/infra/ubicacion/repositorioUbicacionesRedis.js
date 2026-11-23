import { Posicion } from '../../dominio/ubicacion/modelos.js';

/**
 * Repositorio de ubicaciones sobre Redis (ADR 12, decisión 1). Redis es la fuente de verdad
 * de la posición vigente de cada conductor y de su TTL; el historial completo sigue siendo
 * PostgreSQL (`HistorialUbicaciones`), que este repositorio delega al aceptar una posición.
 *
 * Estructura de claves:
 * - `ubicacion:vigente:{conductorUsuarioId}`: hash con los campos de la posición vigente,
 *   con `EXPIRE` igual al TTL (`UBICACION_TTL_MS`).
 * - `ubicacion:celda:{geohash}`: conjunto ordenado de conductores; el score es el instante de
 *   expiración de la posición (`recibidaEn + ttlMs`).
 *
 * La actualización es una sola operación atómica (script Lua) que preserva la semántica
 * last-write-wins del upsert condicional de PostgreSQL: si la posición recibida es más nueva
 * que la vigente, reemplaza el hash, renueva el TTL y mueve al conductor a la celda nueva;
 * si es más vieja, la descarta.
 */
const PREFIJO_VIGENTE = 'ubicacion:vigente:';
const PREFIJO_CELDA = 'ubicacion:celda:';

const GUION_ACTUALIZAR = `
local vigente = KEYS[1]
local celdaNueva = KEYS[2]
local registradaEn = tonumber(ARGV[1])
local guardada = tonumber(redis.call('HGET', vigente, 'registradaEn'))
if guardada and guardada >= registradaEn then
  return 0
end
local geohashViejo = redis.call('HGET', vigente, 'geohash')
redis.call('HSET', vigente,
  'latitud', ARGV[2],
  'longitud', ARGV[3],
  'exactitudM', ARGV[4],
  'rumbo', ARGV[5],
  'geohash', ARGV[6],
  'registradaEn', ARGV[1],
  'recibidaEn', ARGV[7])
redis.call('EXPIRE', vigente, ARGV[8])
redis.call('ZADD', celdaNueva, ARGV[9], ARGV[10])
if geohashViejo and geohashViejo ~= ARGV[6] then
  redis.call('ZREM', 'ubicacion:celda:' .. geohashViejo, ARGV[10])
end
return 1
`;

function claveVigente(conductorUsuarioId) {
  return `${PREFIJO_VIGENTE}${conductorUsuarioId}`;
}

function claveCelda(geohash) {
  return `${PREFIJO_CELDA}${geohash}`;
}

function segundosDeTtl(ttlMs) {
  return Math.ceil(ttlMs / 1000);
}

/**
 * Redis devuelve todos los campos como strings; acá se reconstruye la entidad del dominio.
 * Los campos anulables se guardan como cadena vacía y se recuperan como `null`.
 */
function mapear(fila, conductorUsuarioId) {
  return new Posicion({
    conductorUsuarioId,
    latitud: Number(fila.latitud),
    longitud: Number(fila.longitud),
    exactitudM: fila.exactitudM === '' ? null : Number(fila.exactitudM),
    rumbo: fila.rumbo === '' ? null : Number(fila.rumbo),
    geohash: fila.geohash,
    registradaEn: new Date(Number(fila.registradaEn)),
    recibidaEn: new Date(Number(fila.recibidaEn)),
  });
}

export function crearRepositorioUbicacionesRedis({
  clienteRedis, historial, ttlMs, logger,
}) {
  const segundos = segundosDeTtl(ttlMs);

  async function actualizar(posicion) {
    // El `EVAL` de node-redis exige argumentos string|Buffer: todo número viaja como texto
    // y el script Lua lo convierte con `tonumber` donde lo compara.
    const resultado = await clienteRedis.eval(GUION_ACTUALIZAR, {
      keys: [claveVigente(posicion.conductorUsuarioId), claveCelda(posicion.geohash)],
      arguments: [
        String(posicion.registradaEn.getTime()),
        String(posicion.latitud),
        String(posicion.longitud),
        posicion.exactitudM === null ? '' : String(posicion.exactitudM),
        posicion.rumbo === null ? '' : String(posicion.rumbo),
        posicion.geohash,
        String(posicion.recibidaEn.getTime()),
        String(segundos),
        String(posicion.recibidaEn.getTime() + ttlMs),
        posicion.conductorUsuarioId,
      ],
    });
    return Number(resultado) === 1;
  }

  function registrarDescarte(posicion) {
    logger?.debug('posición descartada por antigüedad', {
      conductorUsuarioId: posicion.conductorUsuarioId,
    });
  }

  return {
    async guardarPosicion(posicion) {
      const actualizada = await actualizar(posicion);
      if (!actualizada) {
        registrarDescarte(posicion);
        return null;
      }
      await historial.guardarPosicion(posicion);
      return posicion;
    },

    async guardarPosiciones(posiciones) {
      if (posiciones.length === 0) {
        return [];
      }

      // Ganador por conductor dentro del lote: la marca más nueva; ante empate, la primera
      // aparición. Igual que la variante PostgreSQL, sólo el ganador puede actualizar la
      // vigencia y pasar al historial.
      const ganadores = new Map();
      posiciones.forEach((posicion, indice) => {
        const actual = ganadores.get(posicion.conductorUsuarioId);
        if (actual === undefined || posicion.registradaEn > posiciones[actual].registradaEn) {
          ganadores.set(posicion.conductorUsuarioId, indice);
        }
      });

      const resultados = new Array(posiciones.length).fill(null);
      const aceptadas = [];
      for (const [indice, posicion] of posiciones.entries()) {
        if (ganadores.get(posicion.conductorUsuarioId) !== indice) {
          continue;
        }
        // El orden del lote define al ganador por conductor.
        if (await actualizar(posicion)) {
          resultados[indice] = posicion;
          aceptadas.push(posicion);
        } else {
          registrarDescarte(posicion);
        }
      }
      await historial.guardarPosiciones(aceptadas);
      return resultados;
    },

    async obtenerVigente(usuarioId) {
      const fila = await clienteRedis.hGetAll(claveVigente(usuarioId));
      if (Object.keys(fila).length === 0) {
        return null;
      }
      return mapear(fila, usuarioId);
    },

    async buscarVigentesEnCeldas({ geohashes, desde }) {
      if (geohashes.length === 0) {
        return [];
      }
      const conductores = new Set();
      for (const geohash of geohashes) {
        const miembros = await clienteRedis.zRangeByScore(
          claveCelda(geohash), desde.getTime(), '+inf',
        );
        for (const miembro of miembros) {
          conductores.add(miembro);
        }
      }

      const posiciones = [];
      for (const conductorUsuarioId of conductores) {
        // Los miembros cuya clave vigente ya expiró no se devuelven; la limpieza periódica
        // se encarga de podarlos de la celda.
        const fila = await clienteRedis.hGetAll(claveVigente(conductorUsuarioId));
        if (Object.keys(fila).length === 0) {
          continue;
        }
        posiciones.push(mapear(fila, conductorUsuarioId));
      }
      return posiciones;
    },

    async limpiarExpiradas({ hasta }) {
      let total = 0;
      // En node-redis el iterador entrega un lote de claves por vuelta de SCAN.
      for await (const claves of clienteRedis.scanIterator({ MATCH: `${PREFIJO_CELDA}*` })) {
        for (const clave of claves) {
          total += await clienteRedis.zRemRangeByScore(
            clave, '-inf', String(hasta.getTime()),
          );
        }
      }
      return total;
    },

    async podarHistorial({ hasta }) {
      return historial.podarHistorial({ hasta });
    },
  };
}
