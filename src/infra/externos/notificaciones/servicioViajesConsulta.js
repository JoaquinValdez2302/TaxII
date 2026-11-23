import { ErrorDeAutorizacion } from '../../../dominio/errores.js';

/**
 * Adaptador del puerto `ServicioViajesConsulta` de M8 sobre el puerto `ServicioViajes` que ya
 * implementa M6 (`src/infra/viajes/servicioViajes.js`). M8 no consulta el esquema `viajes`:
 * pide participantes y vista a través del puerto del módulo dueño.
 *
 * `aVistaDeViaje` verifica la pertenencia contra el pasajero principal del viaje (la misma
 * regla que M6 aplica a la emisión del QR): un solicitante que no es el pasajero principal
 * recibe `VIAJE_AJENO`, que el caso de uso de M8 traduce a su propio error de dominio.
 */
export function crearServicioViajesConsulta({ servicioViajes }) {
  return {
    async obtenerParticipantes({ viajeId }) {
      const participantes = await servicioViajes.obtenerParticipantesViaje({ viajeId });
      if (!participantes) {
        return null;
      }
      const clienteUsuarioIds = participantes.clienteUsuarioIds ?? [];
      return {
        viajeId,
        // El primer elemento es el pasajero principal; los acompañantes lo siguen (VC-7).
        clienteUsuarioId: clienteUsuarioIds[0] ?? null,
        conductorUsuarioId: participantes.conductorId ?? null,
        clienteUsuarioIds,
        estado: participantes.estado ?? null,
      };
    },

    async aVistaDeViaje({ viajeId, solicitanteUsuarioId }) {
      const vista = await servicioViajes.obtenerViajeParaCalificar({ viajeId });
      if (!vista) {
        return null;
      }
      if (vista.usuarioId !== solicitanteUsuarioId) {
        throw new ErrorDeAutorizacion('VIAJE_AJENO', 'No tiene acceso a este viaje.');
      }
      return vista;
    },
  };
}
