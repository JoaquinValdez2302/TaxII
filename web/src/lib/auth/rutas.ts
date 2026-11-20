import type { Rol } from '$lib/api/tipos.js';

const INICIO_POR_ROL: Record<Rol, string> = {
  pasajero: '/pasajero',
  chofer: '/chofer',
  operador: '/operador',
  administrador: '/admin'
};

/** Ruta de inicio propia de cada rol. */
export function rutaInicioPorRol(rol: Rol): string {
  return INICIO_POR_ROL[rol];
}

/**
 * Devuelve el rol dueño de una ruta de la aplicación, o `null` si la ruta no
 * pertenece a un área de rol (por ejemplo, `/login` o `/`).
 */
export function rolDeRuta(ruta: string): Rol | null {
  const camino = ruta.split(/[?#]/, 1)[0] ?? '/';

  for (const [rol, inicio] of Object.entries(INICIO_POR_ROL) as [Rol, string][]) {
    if (camino === inicio || camino.startsWith(`${inicio}/`)) {
      return rol;
    }
  }

  return null;
}

export function puedeAccederARuta(rol: Rol, ruta: string): boolean {
  const rolRequerido = rolDeRuta(ruta);
  return rolRequerido === null || rolRequerido === rol;
}

/** Sólo acepta rutas internas; evita `//dominio` y esquemas absolutos. */
export function rutaInternaSegura(valor: string | null | undefined): string | null {
  if (!valor || !valor.startsWith('/') || valor.startsWith('//')) {
    return null;
  }
  return valor;
}

/**
 * Destino posterior al login: conserva un `redirigir` sólo si pertenece al
 * área del rol; en cualquier otro caso vuelve a su inicio.
 */
export function destinoPostLogin(rol: Rol, redirigir: string | null | undefined): string {
  const inicio = rutaInicioPorRol(rol);
  const destino = rutaInternaSegura(redirigir);

  if (!destino) {
    return inicio;
  }

  return rolDeRuta(destino) === rol ? destino : inicio;
}
