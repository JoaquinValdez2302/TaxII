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

    /**
     * No lanza 503 a propósito. El seguimiento en vivo es un añadido sobre el reporte de
     * posición, que es el dato operativo que alimenta al despacho: si M6 no está cableado no
     * hay a quién avisarle, y eso no convierte el reporte en un error.
     */
    async publicarPosicionDeConductor() {
      return { publicado: false };
    },
  };
}
