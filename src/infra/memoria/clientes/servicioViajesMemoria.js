function fechaDeViaje(viaje) {
  return new Date(viaje.finalizadoEn ?? viaje.creadoEn ?? 0).getTime();
}

export function crearServicioViajesMemoria(viajes = []) {
  const registrados = [...viajes];

  return {
    async listarHistorialCliente({ usuarioId, limite = 20, cursor }) {
      const propios = registrados
        .filter((viaje) => viaje.usuarioId === usuarioId)
        .sort((a, b) => fechaDeViaje(b) - fechaDeViaje(a));

      const inicio = Number.parseInt(cursor ?? '0', 10);
      const desplazamiento = Number.isInteger(inicio) && inicio >= 0 ? inicio : 0;
      const pagina = propios.slice(desplazamiento, desplazamiento + limite);
      const siguiente =
        desplazamiento + limite < propios.length
          ? String(desplazamiento + limite)
          : null;

      return {
        viajes: pagina.map((viaje) => ({ ...viaje })),
        siguienteCursor: siguiente,
      };
    },

    async obtenerViajeParaCalificar({ viajeId }) {
      const viaje = registrados.find((registrado) => registrado.id === viajeId);
      return viaje ? { ...viaje } : null;
    },

    async obtenerParticipantesViaje({ viajeId }) {
      const viaje = registrados.find((registrado) => registrado.id === viajeId);
      if (!viaje) return null;
      return {
        estado: viaje.estado,
        conductorId: viaje.conductorId,
        clienteUsuarioIds: viaje.clienteUsuarioIds ??
          (viaje.usuarioId ? [viaje.usuarioId] : []),
      };
    },

    agregarViaje(viaje) {
      registrados.push(viaje);
    },

    limpiar() {
      registrados.length = 0;
    },
  };
}
