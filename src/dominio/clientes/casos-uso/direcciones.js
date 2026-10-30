import { randomUUID } from 'node:crypto';
import { ErrorDeConflicto, ErrorNoEncontrado } from '../../errores.js';
import { DireccionFrecuente } from '../DireccionFrecuente.js';
import {
  MAXIMO_DIRECCIONES,
  validarCoordenadas,
  validarDireccion,
  validarEtiqueta,
  validarFavorita,
  validarTipoDireccion,
} from '../valores.js';
import { obtenerPerfilRequerido } from './comun.js';

async function obtenerDireccionDelCliente({
  repositorioClientes,
  repositorioDirecciones,
  usuarioId,
  direccionId,
}) {
  const perfil = await obtenerPerfilRequerido({ repositorioClientes, usuarioId });
  const direccion = await repositorioDirecciones.buscarPorId(direccionId);

  if (!direccion || direccion.clienteId !== perfil.id) {
    throw new ErrorNoEncontrado('DIRECCION_NO_ENCONTRADA', 'La dirección no existe.');
  }

  return { perfil, direccion };
}

export function crearListarDirecciones({ repositorioClientes, repositorioDirecciones }) {
  return async function listarDirecciones({ actor }) {
    const perfil = await obtenerPerfilRequerido({
      repositorioClientes,
      usuarioId: actor.id,
    });
    const direcciones = await repositorioDirecciones.listarPorCliente(perfil.id);

    return { direcciones: direcciones.map((direccion) => direccion.aPublico()) };
  };
}

export function crearDireccion({
  repositorioClientes,
  repositorioDirecciones,
  reloj,
}) {
  return async function crearDireccion({ actor, datos }) {
    const perfil = await obtenerPerfilRequerido({
      repositorioClientes,
      usuarioId: actor.id,
    });

    const cantidad = await repositorioDirecciones.contarPorCliente(perfil.id);
    if (cantidad >= MAXIMO_DIRECCIONES) {
      throw new ErrorDeConflicto(
        'DIRECCION_LIMITE_ALCANZADO',
        `Un cliente no puede tener más de ${MAXIMO_DIRECCIONES} direcciones frecuentes.`,
      );
    }

    const etiqueta = validarEtiqueta(datos.etiqueta);
    const existente = await repositorioDirecciones.buscarPorEtiqueta(perfil.id, etiqueta);
    if (existente) {
      throw new ErrorDeConflicto(
        'DIRECCION_ETIQUETA_DUPLICADA',
        'Ya existe una dirección con esa etiqueta.',
      );
    }

    const direccion = validarDireccion(datos.direccion);
    const tipo = validarTipoDireccion(datos.tipo);
    const coordenadas = validarCoordenadas(datos.latitud, datos.longitud);
    const favorita = validarFavorita(datos.favorita);
    const ahora = reloj.ahora();

    const nueva = new DireccionFrecuente({
      id: randomUUID(),
      clienteId: perfil.id,
      etiqueta,
      direccion,
      tipo,
      ...coordenadas,
      favorita,
      ultimoUsoEn: null,
      creadoEn: ahora,
      actualizadoEn: ahora,
    });

    await repositorioDirecciones.guardar(nueva);

    return { direccion: nueva.aPublico() };
  };
}

export function crearActualizarDireccion({
  repositorioClientes,
  repositorioDirecciones,
  reloj,
}) {
  return async function actualizarDireccion({ actor, direccionId, datos }) {
    const { perfil, direccion: actual } = await obtenerDireccionDelCliente({
      repositorioClientes,
      repositorioDirecciones,
      usuarioId: actor.id,
      direccionId,
    });

    const etiqueta =
      datos.etiqueta === undefined ? actual.etiqueta : validarEtiqueta(datos.etiqueta);

    if (etiqueta.toLowerCase() !== actual.etiqueta.toLowerCase()) {
      const existente = await repositorioDirecciones.buscarPorEtiqueta(perfil.id, etiqueta);
      if (existente && existente.id !== actual.id) {
        throw new ErrorDeConflicto(
          'DIRECCION_ETIQUETA_DUPLICADA',
          'Ya existe una dirección con esa etiqueta.',
        );
      }
    }

    const direccion =
      datos.direccion === undefined ? actual.direccion : validarDireccion(datos.direccion);
    const tipo = datos.tipo === undefined ? actual.tipo : validarTipoDireccion(datos.tipo);
    const latitud = datos.latitud === undefined ? actual.latitud : datos.latitud;
    const longitud = datos.longitud === undefined ? actual.longitud : datos.longitud;
    const coordenadas = validarCoordenadas(latitud, longitud);
    const favorita =
      datos.favorita === undefined ? actual.favorita : validarFavorita(datos.favorita);

    const actualizada = new DireccionFrecuente({
      id: actual.id,
      clienteId: actual.clienteId,
      etiqueta,
      direccion,
      tipo,
      ...coordenadas,
      favorita,
      ultimoUsoEn: actual.ultimoUsoEn,
      creadoEn: actual.creadoEn,
      actualizadoEn: reloj.ahora(),
    });

    await repositorioDirecciones.actualizar(actualizada);

    return { direccion: actualizada.aPublico() };
  };
}

export function crearEliminarDireccion({ repositorioClientes, repositorioDirecciones }) {
  return async function eliminarDireccion({ actor, direccionId }) {
    await obtenerDireccionDelCliente({
      repositorioClientes,
      repositorioDirecciones,
      usuarioId: actor.id,
      direccionId,
    });

    const eliminada = await repositorioDirecciones.eliminar(direccionId);
    if (!eliminada) {
      throw new ErrorNoEncontrado('DIRECCION_NO_ENCONTRADA', 'La dirección no existe.');
    }
  };
}
