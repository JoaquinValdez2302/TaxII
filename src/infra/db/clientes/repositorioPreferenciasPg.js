import { PreferenciasCliente } from '../../../dominio/clientes/PreferenciasCliente.js';

function mapear(fila) {
  if (!fila) {
    return null;
  }

  return new PreferenciasCliente({
    clienteId: fila.cliente_id,
    tipoVehiculo: fila.tipo_vehiculo,
    canalComunicacion: fila.canal_comunicacion,
    requiereAccesibilidad: fila.requiere_accesibilidad,
    detalleAccesibilidad: fila.detalle_accesibilidad,
    actualizadoEn: fila.actualizado_en,
  });
}

const CAMPOS = `cliente_id, tipo_vehiculo, canal_comunicacion,
  requiere_accesibilidad, detalle_accesibilidad, actualizado_en`;

export function crearRepositorioPreferenciasPg(pool) {
  return {
    async buscarPorCliente(clienteId) {
      const { rows } = await pool.query(
        `SELECT ${CAMPOS}
           FROM clientes.preferencias
          WHERE cliente_id = $1`,
        [clienteId],
      );
      return mapear(rows[0]);
    },

    async guardar(preferencias) {
      await pool.query(
        `INSERT INTO clientes.preferencias
           (cliente_id, tipo_vehiculo, canal_comunicacion, requiere_accesibilidad,
            detalle_accesibilidad, actualizado_en)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (cliente_id) DO UPDATE
           SET tipo_vehiculo = EXCLUDED.tipo_vehiculo,
               canal_comunicacion = EXCLUDED.canal_comunicacion,
               requiere_accesibilidad = EXCLUDED.requiere_accesibilidad,
               detalle_accesibilidad = EXCLUDED.detalle_accesibilidad,
               actualizado_en = EXCLUDED.actualizado_en`,
        [
          preferencias.clienteId,
          preferencias.tipoVehiculo,
          preferencias.canalComunicacion,
          preferencias.requiereAccesibilidad,
          preferencias.detalleAccesibilidad,
          preferencias.actualizadoEn,
        ],
      );
    },
  };
}
