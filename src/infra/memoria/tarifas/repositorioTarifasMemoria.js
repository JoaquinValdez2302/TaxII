import { ErrorDeConflicto } from '../../../dominio/errores.js';
import { Cotizacion, ParametrosTarifa } from '../../../dominio/tarifas/modelos.js';
import { crearParametrosIniciales } from '../../../dominio/tarifas/valores.js';

/**
 * Adaptador en memoria de M7. Arranca con una versión 1 equivalente a la que siembra la
 * migración 018; `parametrosIniciales` permite inyectar los valores de entorno o de una
 * prueba. Las operaciones que cierran e insertan no tienen `await` intermedio, así que en
 * Node son atómicas igual que la transacción del adaptador PostgreSQL.
 */
export function crearRepositorioTarifasMemoria({
  parametrosIniciales = {},
  ahora = () => new Date(),
} = {}) {
  const parametros = new Map();
  const cotizaciones = new Map();

  const clonarParametros = (valor) => valor && new ParametrosTarifa(structuredClone(valor));
  const clonarCotizacion = (valor) => valor && new Cotizacion(structuredClone(valor));

  const inicial = new ParametrosTarifa(crearParametrosIniciales({
    ahora: ahora(),
    ...parametrosIniciales,
  }));
  parametros.set(inicial.id, inicial);

  return {
    async obtenerVigentes() {
      const activo = [...parametros.values()].find(
        (candidato) => candidato.vigenteHasta === null,
      );
      return activo ? clonarParametros(activo) : null;
    },

    async crearParametros(nuevos) {
      // Sección crítica sin `await`: no puede intercalarse otro reemplazo.
      if ([...parametros.values()].some((existente) => existente.version === nuevos.version)) {
        throw new ErrorDeConflicto(
          'PARAMETROS_TARIFA_EN_CONFLICTO',
          'Ya existe una versión de parámetros con ese número.',
        );
      }

      const activo = [...parametros.values()].find(
        (candidato) => candidato.vigenteHasta === null,
      );
      if (activo) {
        parametros.set(activo.id, new ParametrosTarifa({
          ...activo,
          vigenteHasta: nuevos.vigenteDesde,
        }));
      }

      const guardado = clonarParametros(nuevos);
      parametros.set(guardado.id, guardado);
      return clonarParametros(guardado);
    },

    async guardarCotizacion(cotizacion) {
      const guardada = clonarCotizacion(cotizacion);
      cotizaciones.set(guardada.id, guardada);
      return clonarCotizacion(guardada);
    },

    async buscarCotizacion(id) {
      return clonarCotizacion(cotizaciones.get(id)) ?? null;
    },
  };
}
