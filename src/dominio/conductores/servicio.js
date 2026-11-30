import { randomUUID } from 'node:crypto';
import {
  ErrorDeAutorizacion, ErrorDeConflicto, ErrorNoEncontrado,
} from '../errores.js';
import { ROLES, ESTADOS_USUARIO } from '../identidad/Usuario.js';
import { Conductor, Vehiculo, Documento, CalificacionCliente } from './modelos.js';
import { desplazamientoDeCursor, limiteDePagina } from '../paginacion.js';
import { documentoVigente, fechaISO, telefonoConductor, texto, validarPuntaje, validarVehiculo } from './valores.js';

function exigirConductor(actor) {
  if (actor.rol !== ROLES.CHOFER) {
    throw new ErrorDeAutorizacion('USUARIO_NO_ES_CONDUCTOR', 'Se requiere el rol de conductor.');
  }
}

function exigirAdministrador(actor, mensaje = 'Sólo un administrador puede habilitar recursos.') {
  if (actor.rol !== ROLES.ADMINISTRADOR) {
    throw new ErrorDeAutorizacion('ROL_INSUFICIENTE', mensaje);
  }
}

function puedeConsultar(actor, usuarioId) {
  if (actor.id !== usuarioId && ![ROLES.OPERADOR, ROLES.ADMINISTRADOR].includes(actor.rol)) {
    throw new ErrorDeAutorizacion('CONDUCTOR_AJENO', 'No tiene acceso al conductor.');
  }
}

function conflicto(codigo, mensaje) {
  throw new ErrorDeConflicto(codigo, mensaje);
}

export function crearCasosConductores({ repositorio, servicioIdentidad, servicioViajes, reloj }) {
  const ahora = () => reloj.ahora();

  async function perfilRequerido(usuarioId) {
    const perfil = await repositorio.buscarPerfilPorUsuario(usuarioId);
    if (!perfil) throw new ErrorNoEncontrado('CONDUCTOR_NO_ENCONTRADO', 'El perfil de conductor no existe.');
    return perfil;
  }

  async function vehiculoPropio(usuarioId, vehiculoId) {
    const perfil = await perfilRequerido(usuarioId);
    const vehiculo = await repositorio.buscarVehiculo(vehiculoId);
    if (!vehiculo || vehiculo.conductorId !== perfil.id) {
      throw new ErrorNoEncontrado('VEHICULO_NO_ENCONTRADO', 'El vehículo no pertenece al conductor.');
    }
    return { perfil, vehiculo };
  }

  async function documentosVigentes(conductorId, vehiculoId) {
    const documentos = await repositorio.listarDocumentos(conductorId);
    const vigente = (tipo, id) => documentos.some(
      (documento) => documento.tipo === tipo && documento.vehiculoId === id && documentoVigente(documento, ahora()),
    );
    return vigente('licencia', null) && vigente('seguro', vehiculoId) && vigente('cedula', vehiculoId);
  }

  async function elegibilidad(usuarioId, { tipo, plazas = 1, accesible = false } = {}) {
    const usuario = await servicioIdentidad.obtenerUsuario(usuarioId);
    if (!usuario || usuario.rol !== ROLES.CHOFER || usuario.estado !== ESTADOS_USUARIO.ACTIVO) {
      return { elegible: false, motivo: 'IDENTIDAD_NO_HABILITADA' };
    }
    const perfil = await repositorio.buscarPerfilPorUsuario(usuarioId);
    if (!perfil || perfil.estadoHabilitacion !== 'habilitado') {
      return { elegible: false, motivo: 'CONDUCTOR_NO_HABILITADO' };
    }
    if (perfil.estadoOperativo !== 'disponible' || !perfil.vehiculoActivoId) {
      return { elegible: false, motivo: 'CONDUCTOR_NO_DISPONIBLE' };
    }
    const vehiculo = await repositorio.buscarVehiculo(perfil.vehiculoActivoId);
    if (!vehiculo || vehiculo.conductorId !== perfil.id || vehiculo.estadoHabilitacion !== 'habilitado' ||
      (tipo && vehiculo.tipo !== tipo) || vehiculo.capacidadPasajeros < plazas ||
      (accesible && !vehiculo.accesible)) {
      return { elegible: false, motivo: 'VEHICULO_NO_APTO' };
    }
    if (!(await documentosVigentes(perfil.id, vehiculo.id))) {
      return { elegible: false, motivo: 'DOCUMENTACION_NO_VIGENTE' };
    }
    return {
      elegible: true, conductorId: perfil.id, usuarioId,
      vehiculoId: vehiculo.id, tipo: vehiculo.tipo,
      plazas: vehiculo.capacidadPasajeros, accesible: vehiculo.accesible,
    };
  }

  return {
    async crearOActualizarPerfil({ actor, datos }) {
      exigirConductor(actor);
      const usuario = await servicioIdentidad.obtenerUsuario(actor.id);
      if (!usuario || usuario.estado !== ESTADOS_USUARIO.ACTIVO) {
        conflicto('IDENTIDAD_NO_HABILITADA', 'La identidad no está activa.');
      }
      const existente = await repositorio.buscarPerfilPorUsuario(actor.id);
      const perfil = new Conductor({
        id: existente?.id ?? randomUUID(), usuarioId: actor.id,
        telefono: telefonoConductor(datos.telefono),
        biografia: texto(datos.biografia, 'biografia', 300),
        estadoHabilitacion: existente?.estadoHabilitacion ?? 'pendiente',
        motivoHabilitacion: existente?.motivoHabilitacion ?? null,
        estadoOperativo: existente?.estadoOperativo ?? 'desconectado',
        vehiculoActivoId: existente?.vehiculoActivoId ?? null,
        creadoEn: existente?.creadoEn ?? ahora(), actualizadoEn: ahora(),
      });
      return { usuario, perfil: (await repositorio.guardarPerfil(perfil)).aPublico() };
    },

    async obtenerPerfil({ actor, usuarioId = actor.id }) {
      puedeConsultar(actor, usuarioId);
      const usuario = await servicioIdentidad.obtenerUsuario(usuarioId);
      if (!usuario || usuario.rol !== ROLES.CHOFER) {
        throw new ErrorNoEncontrado('CONDUCTOR_NO_ENCONTRADO', 'El conductor no existe.');
      }
      return { usuario, perfil: (await perfilRequerido(usuarioId)).aPublico() };
    },

    async crearVehiculo({ actor, datos }) {
      exigirConductor(actor);
      const perfil = await perfilRequerido(actor.id);
      const vehiculo = new Vehiculo({
        id: randomUUID(), conductorId: perfil.id,
        ...validarVehiculo(datos, ahora()),
        estadoHabilitacion: 'pendiente', motivoHabilitacion: null,
        creadoEn: ahora(), actualizadoEn: ahora(),
      });
      return { vehiculo: (await repositorio.guardarVehiculo(vehiculo)).aPublico() };
    },

    async actualizarVehiculo({ actor, vehiculoId, datos }) {
      exigirConductor(actor);
      const { perfil, vehiculo } = await vehiculoPropio(actor.id, vehiculoId);
      if (perfil.vehiculoActivoId === vehiculo.id && ['reservado', 'ocupado'].includes(perfil.estadoOperativo)) {
        conflicto('VEHICULO_EN_VIAJE', 'No puede modificar el vehículo mientras tiene una reserva o viaje activo.');
      }
      const actualizado = new Vehiculo({
        ...vehiculo, ...validarVehiculo({ ...vehiculo, ...datos }, ahora()),
        estadoHabilitacion: 'pendiente', motivoHabilitacion: null, actualizadoEn: ahora(),
      });
      return { vehiculo: (await repositorio.guardarVehiculo(actualizado)).aPublico() };
    },

    async listarVehiculos({ actor, usuarioId = actor.id }) {
      puedeConsultar(actor, usuarioId);
      const perfil = await perfilRequerido(usuarioId);
      return { vehiculos: (await repositorio.listarVehiculos(perfil.id)).map((v) => v.aPublico()) };
    },

    async actualizarDocumento({ actor, vehiculoId = null, tipo, datos }) {
      exigirConductor(actor);
      const perfil = await perfilRequerido(actor.id);
      if ((vehiculoId === null) !== (tipo === 'licencia')) {
        conflicto('TIPO_DOCUMENTO_INCORRECTO', 'La licencia pertenece al conductor; seguro y cédula al vehículo.');
      }
      if (vehiculoId) {
        await vehiculoPropio(actor.id, vehiculoId);
      }
      if (perfil.vehiculoActivoId === vehiculoId && ['reservado', 'ocupado'].includes(perfil.estadoOperativo)) {
        conflicto('VEHICULO_EN_VIAJE', 'No puede cambiar documentos del vehículo en un viaje activo.');
      }
      if (tipo === 'licencia' && ['reservado', 'ocupado'].includes(perfil.estadoOperativo)) {
        conflicto('CONDUCTOR_EN_VIAJE', 'No puede cambiar la licencia durante un viaje activo.');
      }
      const existente = (await repositorio.listarDocumentos(perfil.id)).find(
        (d) => d.tipo === tipo && d.vehiculoId === vehiculoId,
      );
      const documento = new Documento({
        id: existente?.id ?? randomUUID(), conductorId: perfil.id,
        vehiculoId, tipo,
        referencia: texto(datos.referencia, 'referencia', 120, { obligatorio: true }),
        venceEn: fechaISO(datos.venceEn), actualizadoEn: ahora(),
      });
      return { documento: (await repositorio.guardarDocumento(documento)).aPublico() };
    },

    async listarDocumentos({ actor, usuarioId = actor.id }) {
      puedeConsultar(actor, usuarioId);
      const perfil = await perfilRequerido(usuarioId);
      return { documentos: (await repositorio.listarDocumentos(perfil.id)).map((d) => d.aPublico()) };
    },

    async revisarConductor({ actor, usuarioId, estado, motivo }) {
      exigirAdministrador(actor);
      const perfil = await perfilRequerido(usuarioId);
      if (estado === 'habilitado' && !(await repositorio.listarDocumentos(perfil.id)).some(
        (d) => d.tipo === 'licencia' && d.vehiculoId === null && documentoVigente(d, ahora()),
      )) {
        conflicto('LICENCIA_NO_VIGENTE', 'Es necesaria una licencia vigente.');
      }
      const revisado = await repositorio.revisarConductor({
        usuarioId, estado, motivo, actorId: actor.id, ahora: ahora(),
      });
      return { perfil: revisado.aPublico() };
    },

    async revisarVehiculo({ actor, vehiculoId, estado, motivo }) {
      exigirAdministrador(actor);
      const vehiculo = await repositorio.buscarVehiculo(vehiculoId);
      if (!vehiculo) throw new ErrorNoEncontrado('VEHICULO_NO_ENCONTRADO', 'El vehículo no existe.');
      if (estado === 'habilitado' && !(await documentosVigentes(vehiculo.conductorId, vehiculo.id))) {
        conflicto('DOCUMENTACION_NO_VIGENTE', 'La licencia, el seguro y la cédula deben estar vigentes.');
      }
      const revisado = await repositorio.revisarVehiculo({
        vehiculoId, estado, motivo, actorId: actor.id, ahora: ahora(),
      });
      return { vehiculo: revisado.aPublico() };
    },

    async listarRevisiones({ actor, usuarioId = actor.id }) {
      puedeConsultar(actor, usuarioId);
      const perfil = await perfilRequerido(usuarioId);
      return { revisiones: await repositorio.listarRevisiones(perfil.id) };
    },

    /**
     * Cola de habilitación para administración. M3 pagina y cuenta sus propios perfiles;
     * nombre, email y estado de la cuenta se piden a M1 por el puerto, sin JOIN entre
     * esquemas. El orden es `creadoEn ASC` (con `id` como desempate estable) y el cursor es
     * un desplazamiento en texto, no una clave opaca.
     */
    async listarConductoresAdministracion({
      actor, estadoHabilitacion, estadoOperativo, limite, cursor,
    }) {
      exigirAdministrador(actor, 'Sólo un administrador puede consultar la cola de habilitación.');
      const limiteNumerico = limiteDePagina(limite);
      const desplazamiento = desplazamientoDeCursor(cursor);
      const { filas, total } = await repositorio.listarAdministracion({
        estadoHabilitacion: estadoHabilitacion ?? null,
        estadoOperativo: estadoOperativo ?? null,
        limite: limiteNumerico,
        desplazamiento,
        ahora: ahora(),
      });
      const usuarios = await servicioIdentidad.obtenerUsuarios(
        filas.map((fila) => fila.perfil.usuarioId),
      );
      const usuariosPorId = new Map(usuarios.map((usuario) => [usuario.id, usuario]));

      return {
        conductores: filas.map((fila) => {
          const usuario = usuariosPorId.get(fila.perfil.usuarioId) ?? null;
          return {
            usuarioId: fila.perfil.usuarioId,
            nombre: usuario?.nombre ?? null,
            email: usuario?.email ?? null,
            telefono: fila.perfil.telefono,
            estadoUsuario: usuario?.estado ?? null,
            estadoHabilitacion: fila.perfil.estadoHabilitacion,
            motivoHabilitacion: fila.perfil.motivoHabilitacion,
            estadoOperativo: fila.perfil.estadoOperativo,
            licenciaVigente: fila.licenciaVigente,
            vehiculos: fila.vehiculos,
            vehiculosPendientes: fila.vehiculosPendientes,
            creadoEn: fila.perfil.creadoEn,
            actualizadoEn: fila.perfil.actualizadoEn,
          };
        }),
        siguienteCursor:
          desplazamiento + limiteNumerico < total
            ? String(desplazamiento + limiteNumerico)
            : null,
        total,
      };
    },

    /**
     * Cola de habilitación de vehículos para administración. M3 pagina y cuenta sus
     * vehículos y calcula la vigencia de licencia, seguro y cédula con sus propios
     * documentos; el nombre del conductor se pide a M1 por el puerto, sin JOIN entre
     * esquemas. El orden es `creadoEn ASC` (con `id` como desempate estable) y el cursor
     * es un desplazamiento en texto, igual que en la cola de conductores.
     */
    async listarVehiculosAdministracion({
      actor, estadoHabilitacion, conductorUsuarioId, limite, cursor,
    }) {
      exigirAdministrador(actor, 'Sólo un administrador puede consultar la cola de vehículos.');
      const limiteNumerico = limiteDePagina(limite);
      const desplazamiento = desplazamientoDeCursor(cursor);
      const { filas, total } = await repositorio.listarVehiculosAdministracion({
        estadoHabilitacion: estadoHabilitacion ?? null,
        conductorUsuarioId: conductorUsuarioId ?? null,
        limite: limiteNumerico,
        desplazamiento,
        ahora: ahora(),
      });
      const usuarios = await servicioIdentidad.obtenerUsuarios(
        filas.map((fila) => fila.conductorUsuarioId),
      );
      const usuariosPorId = new Map(usuarios.map((usuario) => [usuario.id, usuario]));

      return {
        vehiculos: filas.map((fila) => ({
          id: fila.vehiculo.id,
          conductorUsuarioId: fila.conductorUsuarioId,
          conductorNombre: usuariosPorId.get(fila.conductorUsuarioId)?.nombre ?? null,
          tipo: fila.vehiculo.tipo,
          patente: fila.vehiculo.patente,
          marca: fila.vehiculo.marca,
          modelo: fila.vehiculo.modelo,
          anio: fila.vehiculo.anio,
          capacidadPasajeros: fila.vehiculo.capacidadPasajeros,
          accesible: fila.vehiculo.accesible,
          estadoHabilitacion: fila.vehiculo.estadoHabilitacion,
          motivoHabilitacion: fila.vehiculo.motivoHabilitacion,
          licenciaVigente: fila.licenciaVigente,
          seguroVigente: fila.seguroVigente,
          cedulaVigente: fila.cedulaVigente,
          documentacionCompleta:
            fila.licenciaVigente && fila.seguroVigente && fila.cedulaVigente,
          creadoEn: fila.vehiculo.creadoEn,
          actualizadoEn: fila.vehiculo.actualizadoEn,
        })),
        siguienteCursor:
          desplazamiento + limiteNumerico < total
            ? String(desplazamiento + limiteNumerico)
            : null,
        total,
      };
    },

    async establecerDisponibilidad({ actor, datos }) {
      exigirConductor(actor);
      const perfil = await perfilRequerido(actor.id);
      if (!datos.conectado && datos.disponible) {
        conflicto('DISPONIBILIDAD_INCONSISTENTE', 'No puede estar disponible y desconectado.');
      }
      const estado = !datos.conectado ? 'desconectado' : (datos.disponible ? 'disponible' : 'no_disponible');
      const vehiculoId = datos.vehiculoId ?? perfil.vehiculoActivoId;
      if (estado === 'disponible') {
        const usuario = await servicioIdentidad.obtenerUsuario(actor.id);
        if (usuario?.estado !== ESTADOS_USUARIO.ACTIVO || perfil.estadoHabilitacion !== 'habilitado') {
          conflicto('CONDUCTOR_NO_HABILITADO', 'El conductor no está habilitado.');
        }
        const vehiculo = await repositorio.buscarVehiculo(vehiculoId);
        if (!vehiculo || vehiculo.conductorId !== perfil.id || vehiculo.estadoHabilitacion !== 'habilitado' ||
          !(await documentosVigentes(perfil.id, vehiculo.id))) {
          conflicto('VEHICULO_NO_APTO', 'Se requiere un vehículo aprobado y documentación vigente.');
        }
      } else if (vehiculoId) {
        await vehiculoPropio(actor.id, vehiculoId);
      }
      const resultado = await repositorio.establecerDisponibilidad({
        usuarioId: actor.id, vehiculoId: vehiculoId ?? null, estado, ahora: ahora(),
      });
      if (!resultado) conflicto('TRANSICION_OPERATIVA_INVALIDA', 'Estado cambiado concurrentemente o conductor ocupado.');
      return { perfil: resultado.aPublico() };
    },

    async calificarCliente({ actor, datos }) {
      exigirConductor(actor);
      const perfil = await perfilRequerido(actor.id);
      const viaje = await servicioViajes.obtenerParticipantesViaje({ viajeId: datos.viajeId });
      if (!viaje) throw new ErrorNoEncontrado('VIAJE_NO_ENCONTRADO', 'El viaje no existe.');
      if (viaje.conductorId !== actor.id || !viaje.clienteUsuarioIds?.includes(datos.clienteUsuarioId)) {
        throw new ErrorDeAutorizacion('VIAJE_AJENO', 'El conductor y el cliente deben participar en el viaje.');
      }
      if (viaje.estado !== 'finalizado') conflicto('VIAJE_NO_FINALIZADO', 'Sólo se califican viajes finalizados.');
      if (await repositorio.buscarCalificacion(perfil.id, datos.viajeId, datos.clienteUsuarioId)) {
        conflicto('CALIFICACION_DUPLICADA', 'Ya calificó a este cliente en el viaje.');
      }
      const calificacion = new CalificacionCliente({
        id: randomUUID(), conductorId: perfil.id, viajeId: datos.viajeId,
        clienteUsuarioId: datos.clienteUsuarioId, puntaje: validarPuntaje(datos.puntaje),
        comentario: texto(datos.comentario, 'comentario', 500), creadoEn: ahora(),
      });
      return { calificacion: (await repositorio.guardarCalificacion(calificacion)).aPublico() };
    },

    async listarCalificaciones({ actor }) {
      exigirConductor(actor);
      const perfil = await perfilRequerido(actor.id);
      return { calificaciones: (await repositorio.listarCalificaciones(perfil.id)).map((c) => c.aPublico()) };
    },

    /**
     * Historial propio del conductor (`GET /conductores/me/viajes`). M3 no consulta
     * `viajes.*`: pide la página y el total al puerto `ServicioViajes` de M6 y aplica las
     * reglas comunes de paginación. La respuesta no incluye `total`: el contrato del
     * historial sólo expone `viajes` y `siguienteCursor`, y cada ítem es la vista de viaje
     * compartida con `GET /clientes/me/viajes`, sin datos personales del pasajero.
     */
    async listarHistorialViajes({ actor, limite, cursor }) {
      exigirConductor(actor);
      await perfilRequerido(actor.id);
      const limiteNumerico = limiteDePagina(limite);
      const desplazamiento = desplazamientoDeCursor(cursor);
      const { viajes, total } = await servicioViajes.listarHistorialConductor({
        conductorUsuarioId: actor.id,
        limite: limiteNumerico,
        desplazamiento,
      });

      return {
        viajes,
        siguienteCursor:
          desplazamiento + limiteNumerico < total
            ? String(desplazamiento + limiteNumerico)
            : null,
      };
    },

    evaluarCandidato: async ({ usuarioId, tipo, plazas = 1, accesible = false }) =>
      elegibilidad(usuarioId, { tipo, plazas, accesible }),

    async reservar({ usuarioId, tipo, plazas = 1, accesible = false }) {
      const candidato = await elegibilidad(usuarioId, { tipo, plazas, accesible });
      if (!candidato.elegible) return false;
      return repositorio.reservar({ ...candidato, ahora: ahora() });
    },

    async ocupar({ usuarioId }) {
      return repositorio.ocupar({ usuarioId, ahora: ahora() });
    },

    async consultarEstadoOperativo({ usuarioId }) {
      const perfil = await repositorio.buscarPerfilPorUsuario(usuarioId);
      if (!perfil) return null;
      return {
        usuarioId,
        estadoOperativo: perfil.estadoOperativo,
        vehiculoActivoId: perfil.vehiculoActivoId,
      };
    },

    /** M6 congela este valor al abrir el viaje (ADR 9, decisión 2). */
    async obtenerCapacidadVehiculo({ usuarioId, vehiculoId }) {
      const perfil = await repositorio.buscarPerfilPorUsuario(usuarioId);
      if (!perfil) return null;
      const id = vehiculoId ?? perfil.vehiculoActivoId;
      if (!id) return null;
      const vehiculo = await repositorio.buscarVehiculo(id);
      if (!vehiculo || vehiculo.conductorId !== perfil.id) return null;
      return vehiculo.capacidadPasajeros;
    },

    /**
     * Cierra el ciclo de un viaje —finalizado o cancelado— y devuelve al conductor a
     * `disponible`.
     *
     * Antes lo dejaba en `no_disponible`, con el argumento de que anunciarse es una decisión
     * del chofer. En la práctica el chofer no había decidido nada: terminaba un viaje y el
     * sistema lo sacaba de servicio, de modo que para tomar el siguiente tenía que volver a
     * la pantalla de disponibilidad y anunciarse otra vez. Salir de servicio sigue siendo una
     * decisión suya, y para eso está `PUT /conductores/me/disponibilidad`.
     *
     * El costo es que un chofer que cierra la aplicación justo al terminar queda `disponible`
     * y puede recibir una oferta que nadie va a contestar. Eso ya está acotado por dos
     * caminos que no dependen de él: la oferta vence por `DESPACHO_OFERTA_TTL_MS` y pasa al
     * siguiente candidato, y su posición caduca por el TTL de ubicación, con lo que deja de
     * aparecer entre los cercanos.
     */
    async liberar({ usuarioId }) {
      return repositorio.liberar({ usuarioId, ahora: ahora() });
    },

    /**
     * Deshace una reserva que no llegó a convertirse en viaje y devuelve al conductor a
     * `disponible`. Es la compensación del paso 1 del ADR 4: perder una carrera de
     * asignación no debe sacar de servicio al conductor. Hace lo mismo que `liberar`, pero
     * sólo desde `reservado`, para no tocar a un conductor que ya está en viaje.
     */
    async liberarReserva({ usuarioId }) {
      return repositorio.liberarReserva({ usuarioId, ahora: ahora() });
    },
  };
}
