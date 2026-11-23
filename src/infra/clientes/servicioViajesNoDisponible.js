import { ErrorDeDominio } from '../../dominio/errores.js';

function noDisponible() {
  throw new ErrorDeDominio({
    codigo: 'DEPENDENCIA_NO_DISPONIBLE',
    mensaje: 'El servicio de viajes no está disponible.',
    estadoHttp: 503,
  });
}

export function crearServicioViajesNoDisponible() {
  return {
    async listarHistorialCliente() {
      noDisponible();
    },
    async listarHistorialConductor() {
      noDisponible();
    },

    async obtenerViajeParaCalificar() {
      noDisponible();
    },
    async obtenerParticipantesViaje() {
      noDisponible();
    },
    async emitirTokenQr() {
      noDisponible();
    },
  };
}
