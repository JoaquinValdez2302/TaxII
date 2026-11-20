import { randomUUID } from 'node:crypto';
import { ErrorDeConflicto } from '../../../dominio/errores.js';
import { Conductor, Vehiculo } from '../../../dominio/conductores/modelos.js';
import { documentoVigente } from '../../../dominio/conductores/valores.js';

export function crearRepositorioConductoresMemoria() {
  const perfiles = new Map();
  const vehiculos = new Map();
  const documentos = new Map();
  const calificaciones = new Map();
  const revisiones = [];

  function perfilPorId(id) {
    return [...perfiles.values()].find((perfil) => perfil.id === id) ?? null;
  }

  function docsValidos(perfil, vehiculoId, ahora) {
    const docs = [...documentos.values()].filter((d) => d.conductorId === perfil.id);
    return [['licencia', null], ['seguro', vehiculoId], ['cedula', vehiculoId]].every(
      ([tipo, id]) => docs.some((d) => d.tipo === tipo && d.vehiculoId === id && documentoVigente(d, ahora)),
    );
  }

  function bajarDisponibilidad(perfil, ahora) {
    if (perfil && perfil.estadoOperativo === 'disponible') {
      perfiles.set(perfil.usuarioId, new Conductor({
        ...perfil, estadoOperativo: 'no_disponible', actualizadoEn: ahora,
      }));
    }
  }

  return {
    async buscarPerfilPorUsuario(usuarioId) {
      return perfiles.get(usuarioId) ?? null;
    },
    async guardarPerfil(perfil) {
      perfiles.set(perfil.usuarioId, perfil);
      return perfil;
    },
    async buscarVehiculo(id) {
      return vehiculos.get(id) ?? null;
    },
    async listarVehiculos(conductorId) {
      return [...vehiculos.values()].filter((v) => v.conductorId === conductorId);
    },
    async listarAdministracion({
      estadoHabilitacion = null, estadoOperativo = null, limite, desplazamiento, ahora,
    }) {
      const filtrados = [...perfiles.values()]
        .filter((perfil) => (!estadoHabilitacion || perfil.estadoHabilitacion === estadoHabilitacion) &&
          (!estadoOperativo || perfil.estadoOperativo === estadoOperativo))
        .sort((a, b) => new Date(a.creadoEn).getTime() - new Date(b.creadoEn).getTime() ||
          (a.id < b.id ? -1 : (a.id > b.id ? 1 : 0)))

      const filas = filtrados.slice(desplazamiento, desplazamiento + limite).map((perfil) => {
        const propios = [...vehiculos.values()].filter((v) => v.conductorId === perfil.id);
        const licencia = [...documentos.values()].find((d) => d.conductorId === perfil.id &&
          d.tipo === 'licencia' && d.vehiculoId === null);
        return {
          perfil,
          licenciaVigente: documentoVigente(licencia, ahora),
          vehiculos: propios.length,
          vehiculosPendientes: propios.filter((v) => v.estadoHabilitacion === 'pendiente').length,
        };
      });

      return { filas, total: filtrados.length };
    },
    /**
     * Cola de habilitación de vehículos: replica el filtrado, el orden estable y la
     * vigencia documental del adaptador PostgreSQL. El nombre del conductor se compone
     * en el caso de uso a través del puerto de identidad.
     */
    async listarVehiculosAdministracion({
      estadoHabilitacion = null, conductorUsuarioId = null,
      limite, desplazamiento, ahora,
    }) {
      const filtrados = [...vehiculos.values()]
        .filter((vehiculo) => {
          if (estadoHabilitacion && vehiculo.estadoHabilitacion !== estadoHabilitacion) return false;
          if (conductorUsuarioId) {
            const perfil = perfilPorId(vehiculo.conductorId);
            if (!perfil || perfil.usuarioId !== conductorUsuarioId) return false;
          }
          return true;
        })
        .sort((a, b) => new Date(a.creadoEn).getTime() - new Date(b.creadoEn).getTime() ||
          (a.id < b.id ? -1 : (a.id > b.id ? 1 : 0)));

      const filas = filtrados.slice(desplazamiento, desplazamiento + limite).map((vehiculo) => {
        const perfil = perfilPorId(vehiculo.conductorId);
        const delConductor = [...documentos.values()]
          .filter((documento) => documento.conductorId === vehiculo.conductorId);
        const vigente = (tipo, vehiculoId) => delConductor.some(
          (documento) => documento.tipo === tipo && documento.vehiculoId === vehiculoId &&
            documentoVigente(documento, ahora),
        );
        return {
          vehiculo,
          conductorUsuarioId: perfil?.usuarioId ?? null,
          licenciaVigente: vigente('licencia', null),
          seguroVigente: vigente('seguro', vehiculo.id),
          cedulaVigente: vigente('cedula', vehiculo.id),
        };
      });

      return { filas, total: filtrados.length };
    },
    async guardarVehiculo(vehiculo) {
      if ([...vehiculos.values()].some((v) => v.id !== vehiculo.id && v.patente === vehiculo.patente)) {
        throw new ErrorDeConflicto('PATENTE_DUPLICADA', 'La patente ya está registrada.');
      }
      vehiculos.set(vehiculo.id, vehiculo);
      const perfil = perfilPorId(vehiculo.conductorId);
      if (vehiculo.estadoHabilitacion !== 'habilitado' && perfil?.vehiculoActivoId === vehiculo.id) {
        bajarDisponibilidad(perfil, vehiculo.actualizadoEn);
      }
      return vehiculo;
    },
    async listarDocumentos(conductorId) {
      return [...documentos.values()].filter((d) => d.conductorId === conductorId);
    },
    async guardarDocumento(documento) {
      const clave = `${documento.conductorId}:${documento.vehiculoId ?? 'conductor'}:${documento.tipo}`;
      documentos.set(clave, documento);
      const perfil = perfilPorId(documento.conductorId);
      if (documento.vehiculoId) {
        const vehiculo = vehiculos.get(documento.vehiculoId);
        vehiculos.set(vehiculo.id, new Vehiculo({
          ...vehiculo, estadoHabilitacion: 'pendiente', motivoHabilitacion: null,
          actualizadoEn: documento.actualizadoEn,
        }));
        if (perfil?.vehiculoActivoId === documento.vehiculoId) bajarDisponibilidad(perfil, documento.actualizadoEn);
      } else if (perfil) {
        perfiles.set(perfil.usuarioId, new Conductor({
          ...perfil, estadoHabilitacion: 'pendiente', motivoHabilitacion: null,
          actualizadoEn: documento.actualizadoEn,
        }));
        bajarDisponibilidad(perfiles.get(perfil.usuarioId), documento.actualizadoEn);
      }
      return documento;
    },
    async revisarConductor({ usuarioId, estado, motivo, actorId, ahora }) {
      const perfil = perfiles.get(usuarioId);
      if (!perfil) return null;
      if (estado === 'habilitado') {
        const licencia = [...documentos.values()].find((d) => d.conductorId === perfil.id &&
          d.tipo === 'licencia' && d.vehiculoId === null);
        if (!documentoVigente(licencia, ahora)) {
          throw new ErrorDeConflicto('LICENCIA_NO_VIGENTE', 'Es necesaria una licencia vigente.');
        }
      }
      const nuevo = new Conductor({
        ...perfil, estadoHabilitacion: estado, motivoHabilitacion: motivo,
        estadoOperativo: estado !== 'habilitado' && perfil.estadoOperativo === 'disponible'
          ? 'no_disponible' : perfil.estadoOperativo,
        actualizadoEn: ahora,
      });
      perfiles.set(usuarioId, nuevo);
      revisiones.push({ id: randomUUID(), conductorId: perfil.id, vehiculoId: null,
        actorId, estadoAnterior: perfil.estadoHabilitacion, estadoNuevo: estado, motivo, creadoEn: ahora });
      return nuevo;
    },
    async revisarVehiculo({ vehiculoId, estado, motivo, actorId, ahora }) {
      const vehiculo = vehiculos.get(vehiculoId);
      if (!vehiculo) return null;
      const perfil = perfilPorId(vehiculo.conductorId);
      if (estado === 'habilitado' && !docsValidos(perfil, vehiculoId, ahora)) {
        throw new ErrorDeConflicto('DOCUMENTACION_NO_VIGENTE', 'Faltan documentos vigentes.');
      }
      const nuevo = new Vehiculo({
        ...vehiculo, estadoHabilitacion: estado, motivoHabilitacion: motivo, actualizadoEn: ahora,
      });
      vehiculos.set(vehiculoId, nuevo);
      if (estado !== 'habilitado' && perfil?.vehiculoActivoId === vehiculoId) {
        bajarDisponibilidad(perfil, ahora);
      }
      revisiones.push({ id: randomUUID(), conductorId: vehiculo.conductorId, vehiculoId,
        actorId, estadoAnterior: vehiculo.estadoHabilitacion, estadoNuevo: estado, motivo, creadoEn: ahora });
      return nuevo;
    },
    async listarRevisiones(conductorId) {
      return revisiones.filter((r) => r.conductorId === conductorId).reverse();
    },
    async establecerDisponibilidad({ usuarioId, vehiculoId, estado, ahora }) {
      const perfil = perfiles.get(usuarioId);
      if (!perfil || ['reservado', 'ocupado'].includes(perfil.estadoOperativo)) return null;
      if (estado === 'disponible') {
        const vehiculo = vehiculos.get(vehiculoId);
        if (perfil.estadoHabilitacion !== 'habilitado' || !vehiculo ||
          vehiculo.conductorId !== perfil.id || vehiculo.estadoHabilitacion !== 'habilitado' ||
          !docsValidos(perfil, vehiculoId, ahora)) return null;
      }
      const nuevo = new Conductor({
        ...perfil, estadoOperativo: estado, vehiculoActivoId: vehiculoId, actualizadoEn: ahora,
      });
      perfiles.set(usuarioId, nuevo);
      return nuevo;
    },
    async reservar({ usuarioId, vehiculoId, tipo, plazas = 1, accesible = false, ahora }) {
      const perfil = perfiles.get(usuarioId);
      const vehiculo = vehiculos.get(vehiculoId);
      if (!perfil || perfil.estadoOperativo !== 'disponible' ||
        perfil.estadoHabilitacion !== 'habilitado' || perfil.vehiculoActivoId !== vehiculoId ||
        !vehiculo || vehiculo.estadoHabilitacion !== 'habilitado' ||
        (tipo && vehiculo.tipo !== tipo) || vehiculo.capacidadPasajeros < plazas ||
        (accesible && !vehiculo.accesible) || !docsValidos(perfil, vehiculoId, ahora)) return false;
      perfiles.set(usuarioId, new Conductor({
        ...perfil, estadoOperativo: 'reservado', actualizadoEn: ahora,
      }));
      return true;
    },
    async ocupar({ usuarioId, ahora }) {
      const perfil = perfiles.get(usuarioId);
      const vehiculo = vehiculos.get(perfil?.vehiculoActivoId);
      if (!perfil || perfil.estadoOperativo !== 'reservado' ||
        perfil.estadoHabilitacion !== 'habilitado' || vehiculo?.estadoHabilitacion !== 'habilitado' ||
        !docsValidos(perfil, vehiculo.id, ahora)) return false;
      perfiles.set(usuarioId, new Conductor({
        ...perfil, estadoOperativo: 'ocupado', actualizadoEn: ahora,
      }));
      return true;
    },
    async liberar({ usuarioId, ahora }) {
      const perfil = perfiles.get(usuarioId);
      if (!perfil || !['reservado', 'ocupado'].includes(perfil.estadoOperativo)) return false;
      perfiles.set(usuarioId, new Conductor({
        ...perfil, estadoOperativo: 'no_disponible', actualizadoEn: ahora,
      }));
      return true;
    },
    async liberarReserva({ usuarioId, ahora }) {
      const perfil = perfiles.get(usuarioId);
      if (!perfil || perfil.estadoOperativo !== 'reservado') return false;
      perfiles.set(usuarioId, new Conductor({
        ...perfil, estadoOperativo: 'disponible', actualizadoEn: ahora,
      }));
      return true;
    },
    async buscarCalificacion(conductorId, viajeId, clienteUsuarioId) {
      return calificaciones.get(`${conductorId}:${viajeId}:${clienteUsuarioId}`) ?? null;
    },
    async guardarCalificacion(calificacion) {
      const clave = `${calificacion.conductorId}:${calificacion.viajeId}:${calificacion.clienteUsuarioId}`;
      if (calificaciones.has(clave)) throw new ErrorDeConflicto('CALIFICACION_DUPLICADA', 'Ya calificó este viaje.');
      calificaciones.set(clave, calificacion);
      return calificacion;
    },
    async listarCalificaciones(conductorId) {
      return [...calificaciones.values()].filter((c) => c.conductorId === conductorId)
        .sort((a, b) => b.creadoEn - a.creadoEn);
    },
  };
}
