import { randomUUID } from 'node:crypto';
import {
  ErrorDeAutorizacion,
  ErrorDeConflicto,
  ErrorDeValidacion,
  ErrorNoEncontrado,
} from '../../errores.js';
import { ROLES } from '../../identidad/Usuario.js';
import { CalificacionConductor } from '../CalificacionConductor.js';
import { validarComentario, validarPuntaje } from '../valores.js';
import { obtenerPerfilRequerido } from './comun.js';

export function crearCalificarConductor({
  repositorioClientes,
  repositorioCalificaciones,
  servicioViajes,
  reloj,
}) {
  return async function calificarConductor({ actor, datos }) {
    if (actor.rol !== ROLES.PASAJERO) {
      throw new ErrorDeAutorizacion(
        'USUARIO_NO_ES_CLIENTE',
        'Sólo un pasajero puede calificar a un conductor.',
      );
    }

    const perfil = await obtenerPerfilRequerido({
      repositorioClientes,
      usuarioId: actor.id,
    });

    const viaje = await servicioViajes.obtenerViajeParaCalificar({
      viajeId: datos.viajeId,
    });

    if (!viaje) {
      throw new ErrorNoEncontrado('VIAJE_NO_ENCONTRADO', 'El viaje no existe.');
    }

    // El pasajero principal viene en `usuarioId`; los acompañantes de la variante C sólo
    // aparecen en la lista de participantes (ADR 9, VC-7).
    if (viaje.usuarioId !== actor.id) {
      const participantes = await servicioViajes.obtenerParticipantesViaje({
        viajeId: datos.viajeId,
      });
      if (!participantes?.clienteUsuarioIds?.includes(actor.id)) {
        throw new ErrorDeAutorizacion(
          'VIAJE_NO_PERTENECE_AL_CLIENTE',
          'El viaje no pertenece al cliente autenticado.',
        );
      }
    }

    if (viaje.estado !== 'finalizado') {
      throw new ErrorDeConflicto(
        'VIAJE_NO_FINALIZADO',
        'Sólo es posible calificar viajes finalizados.',
      );
    }

    const existente = await repositorioCalificaciones.buscarPorClienteYViaje(
      perfil.id,
      datos.viajeId,
    );
    if (existente) {
      throw new ErrorDeConflicto(
        'CALIFICACION_DUPLICADA',
        'El viaje ya fue calificado por este cliente.',
      );
    }

    const calificacion = new CalificacionConductor({
      id: randomUUID(),
      clienteId: perfil.id,
      viajeId: datos.viajeId,
      conductorId: viaje.conductorId,
      puntaje: validarPuntaje(datos.puntaje),
      comentario: validarComentario(datos.comentario),
      creadoEn: reloj.ahora(),
    });

    await repositorioCalificaciones.guardar(calificacion);

    return { calificacion: calificacion.aPublico() };
  };
}

export function crearListarCalificaciones({
  repositorioClientes,
  repositorioCalificaciones,
}) {
  return async function listarCalificaciones({ actor, limite = 50 }) {
    const perfil = await obtenerPerfilRequerido({
      repositorioClientes,
      usuarioId: actor.id,
    });

    const limiteNumerico = Number(limite);
    if (!Number.isInteger(limiteNumerico) || limiteNumerico < 1 || limiteNumerico > 100) {
      throw new ErrorDeValidacion(
        'LIMITE_INVALIDO',
        'El límite no es válido.',
        [{ campo: 'limite', mensaje: 'Debe ser un entero entre 1 y 100.' }],
      );
    }

    const calificaciones = await repositorioCalificaciones.listarPorCliente(
      perfil.id,
      limiteNumerico,
    );

    return { calificaciones: calificaciones.map((calificacion) => calificacion.aPublico()) };
  };
}
