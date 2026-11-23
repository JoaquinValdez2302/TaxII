import { createMutation, useQueryClient } from '@tanstack/svelte-query';
import type { QueryClient } from '@tanstack/svelte-query';
import {
  cambiarEstadoUsuario,
  crearUsuarioAdmin,
  revisarConductor,
  revisarVehiculo
} from './api.js';
import { CLAVE_COLA_CONDUCTORES, CLAVE_COLA_USUARIOS, CLAVE_COLA_VEHICULOS } from './queries.js';
import type {
  AltaUsuarioEntrada,
  EstadoCuentaUsuario,
  EstadoHabilitacion,
  ListaConductoresAdministracion,
  ListaUsuariosAdministracion,
  ListaVehiculosAdministracion,
  RevisionHabilitacionEntrada
} from './tipos.js';

/** Forma con la que TanStack guarda una consulta infinita en caché. */
interface PaginasConductores {
  pages: ListaConductoresAdministracion[];
  pageParams: unknown[];
}

interface PaginasVehiculos {
  pages: ListaVehiculosAdministracion[];
  pageParams: unknown[];
}

interface VariablesRevisionConductor {
  usuarioId: string;
  datos: RevisionHabilitacionEntrada;
  claveIdempotencia: string;
}

interface VariablesRevisionVehiculo {
  vehiculoId: string;
  datos: RevisionHabilitacionEntrada;
  claveIdempotencia: string;
}

interface PaginasUsuarios {
  pages: ListaUsuariosAdministracion[];
  pageParams: unknown[];
}

interface VariablesEstadoUsuario {
  usuarioId: string;
  estado: EstadoCuentaUsuario;
}

interface VariablesAltaUsuario {
  datos: AltaUsuarioEntrada;
  claveIdempotencia: string;
}

/**
 * Aplica la decisión a las páginas ya cargadas para que la tarjeta se actualice
 * antes del refetch. Si el elemento deja de cumplir el filtro, la invalidación
 * posterior lo retira de la cola.
 */
function actualizarColaConductores(
  cliente: QueryClient,
  usuarioId: string,
  estado: EstadoHabilitacion,
  motivo: string | null
): void {
  const consultas = cliente.getQueryCache().findAll({ queryKey: CLAVE_COLA_CONDUCTORES });
  for (const consulta of consultas) {
    cliente.setQueryData<PaginasConductores>(consulta.queryKey, (actuales) => {
      if (!actuales) {
        return actuales;
      }
      return {
        ...actuales,
        pages: actuales.pages.map((pagina) => ({
          ...pagina,
          conductores: pagina.conductores.map((conductor) =>
            conductor.usuarioId === usuarioId
              ? { ...conductor, estadoHabilitacion: estado, motivoHabilitacion: motivo }
              : conductor
          )
        }))
      };
    });
  }
}

function actualizarColaVehiculos(
  cliente: QueryClient,
  vehiculoId: string,
  estado: EstadoHabilitacion,
  motivo: string | null
): void {
  const consultas = cliente.getQueryCache().findAll({ queryKey: CLAVE_COLA_VEHICULOS });
  for (const consulta of consultas) {
    cliente.setQueryData<PaginasVehiculos>(consulta.queryKey, (actuales) => {
      if (!actuales) {
        return actuales;
      }
      return {
        ...actuales,
        pages: actuales.pages.map((pagina) => ({
          ...pagina,
          vehiculos: pagina.vehiculos.map((vehiculo) =>
            vehiculo.id === vehiculoId
              ? { ...vehiculo, estadoHabilitacion: estado, motivoHabilitacion: motivo }
              : vehiculo
          )
        }))
      };
    });
  }
}

export function usarMutacionRevisarConductor() {
  const cliente = useQueryClient();

  return createMutation(() => ({
    mutationFn: ({ usuarioId, datos, claveIdempotencia }: VariablesRevisionConductor) =>
      revisarConductor(usuarioId, datos, claveIdempotencia),
    onSuccess: (perfil, { usuarioId }) => {
      actualizarColaConductores(
        cliente,
        usuarioId,
        perfil.estadoHabilitacion,
        perfil.motivoHabilitacion ?? null
      );
      void cliente.invalidateQueries({ queryKey: CLAVE_COLA_CONDUCTORES });
    }
  }));
}

export function usarMutacionRevisarVehiculo() {
  const cliente = useQueryClient();

  return createMutation(() => ({
    mutationFn: ({ vehiculoId, datos, claveIdempotencia }: VariablesRevisionVehiculo) =>
      revisarVehiculo(vehiculoId, datos, claveIdempotencia),
    onSuccess: (vehiculo, { vehiculoId }) => {
      actualizarColaVehiculos(
        cliente,
        vehiculoId,
        vehiculo.estadoHabilitacion,
        vehiculo.motivoHabilitacion ?? null
      );
      void cliente.invalidateQueries({ queryKey: CLAVE_COLA_VEHICULOS });
    }
  }));
}

/**
 * Refleja el nuevo estado en las páginas ya cargadas. Si la cuenta deja de cumplir
 * el filtro activo, la invalidación posterior la retira del listado.
 */
function actualizarColaUsuarios(
  cliente: QueryClient,
  usuarioId: string,
  estado: EstadoCuentaUsuario
): void {
  const consultas = cliente.getQueryCache().findAll({ queryKey: CLAVE_COLA_USUARIOS });
  for (const consulta of consultas) {
    cliente.setQueryData<PaginasUsuarios>(consulta.queryKey, (actuales) => {
      if (!actuales) {
        return actuales;
      }
      return {
        ...actuales,
        pages: actuales.pages.map((pagina) => ({
          ...pagina,
          usuarios: pagina.usuarios.map((usuario) =>
            usuario.id === usuarioId ? { ...usuario, estado } : usuario
          )
        }))
      };
    });
  }
}

export function usarMutacionCambiarEstadoUsuario() {
  const cliente = useQueryClient();

  return createMutation(() => ({
    mutationFn: ({ usuarioId, estado }: VariablesEstadoUsuario) =>
      cambiarEstadoUsuario(usuarioId, estado),
    onSuccess: (usuario, { estado }) => {
      actualizarColaUsuarios(cliente, usuario.id, estado);
      void cliente.invalidateQueries({ queryKey: CLAVE_COLA_USUARIOS });
    }
  }));
}

export function usarMutacionCrearUsuarioAdmin() {
  const cliente = useQueryClient();

  return createMutation(() => ({
    mutationFn: ({ datos, claveIdempotencia }: VariablesAltaUsuario) =>
      crearUsuarioAdmin(datos, claveIdempotencia),
    onSuccess: () => {
      void cliente.invalidateQueries({ queryKey: CLAVE_COLA_USUARIOS });
    }
  }));
}
