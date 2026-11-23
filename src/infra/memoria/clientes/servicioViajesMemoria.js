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

    /**
     * Paridad con el adaptador real para el historial del conductor: filtra por el
     * identificador de usuario del conductor, ordena por `creadoEn DESC` con `id` como
     * desempate y devuelve el total antes de recortar la página. El cursor lo resuelve M3.
     */
    async listarHistorialConductor({ conductorUsuarioId, limite = 20, desplazamiento = 0 }) {
      const porFecha = (a, b) => new Date(b.creadoEn).getTime() - new Date(a.creadoEn).getTime();
      const porIdDescendente = (a, b) => (a.id < b.id ? 1 : (a.id > b.id ? -1 : 0));
      const propios = registrados
        .filter((viaje) => viaje.conductorId === conductorUsuarioId)
        .sort((a, b) => porFecha(a, b) || porIdDescendente(a, b));

      return {
        viajes: propios.slice(desplazamiento, desplazamiento + limite)
          .map((viaje) => ({ ...viaje })),
        total: propios.length,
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

    // La emisión de tokens QR vive en el caso de dominio de M6; este doble de M2/M3 no la
    // necesita y no puede emitir: responde `null` como un viaje inexistente.
    async emitirTokenQr() {
      return null;
    },

    agregarViaje(viaje) {
      registrados.push(viaje);
    },

    limpiar() {
      registrados.length = 0;
    },
  };
}
