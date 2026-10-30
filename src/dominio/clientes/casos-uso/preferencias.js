import { PreferenciasCliente } from '../PreferenciasCliente.js';
import {
  validarCanalComunicacion,
  validarDetalleAccesibilidad,
  validarRequiereAccesibilidad,
  validarTipoVehiculo,
} from '../valores.js';
import { obtenerPerfilRequerido } from './comun.js';

export function crearObtenerPreferencias({ repositorioClientes, repositorioPreferencias }) {
  return async function obtenerPreferencias({ actor }) {
    const perfil = await obtenerPerfilRequerido({
      repositorioClientes,
      usuarioId: actor.id,
    });

    const preferencias =
      (await repositorioPreferencias.buscarPorCliente(perfil.id)) ??
      PreferenciasCliente.predeterminadas(perfil.id);

    return { preferencias: preferencias.aPublico() };
  };
}

export function crearActualizarPreferencias({
  repositorioClientes,
  repositorioPreferencias,
  reloj,
}) {
  return async function actualizarPreferencias({ actor, datos }) {
    const perfil = await obtenerPerfilRequerido({
      repositorioClientes,
      usuarioId: actor.id,
    });

    const existentes = await repositorioPreferencias.buscarPorCliente(perfil.id);
    const base = existentes ?? PreferenciasCliente.predeterminadas(perfil.id);

    const tipoVehiculo =
      datos.tipoVehiculo === undefined
        ? base.tipoVehiculo
        : validarTipoVehiculo(datos.tipoVehiculo);
    const canalComunicacion =
      datos.canalComunicacion === undefined
        ? base.canalComunicacion
        : validarCanalComunicacion(datos.canalComunicacion);
    const requiereAccesibilidad =
      datos.requiereAccesibilidad === undefined
        ? base.requiereAccesibilidad
        : validarRequiereAccesibilidad(datos.requiereAccesibilidad);
    let detalleAccesibilidad = null;
    if (requiereAccesibilidad) {
      detalleAccesibilidad =
        datos.detalleAccesibilidad === undefined
          ? base.detalleAccesibilidad
          : validarDetalleAccesibilidad(datos.detalleAccesibilidad);
    }

    const preferencias = new PreferenciasCliente({
      clienteId: perfil.id,
      tipoVehiculo,
      canalComunicacion,
      requiereAccesibilidad,
      detalleAccesibilidad,
      actualizadoEn: reloj.ahora(),
    });

    await repositorioPreferencias.guardar(preferencias);

    return { preferencias: preferencias.aPublico() };
  };
}
