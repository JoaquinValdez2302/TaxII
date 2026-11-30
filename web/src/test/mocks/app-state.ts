/** Stub de `$app/state` para tests unitarios. */
export const page = {
  url: new URL('http://localhost/login'),
  params: {} as Record<string, string>,
  route: { id: '/login' },
  status: 200,
  error: null,
  data: {},
  state: {}
};

/**
 * Restablece la página al estado inicial. Lo llama el `afterEach` global.
 *
 * Esto es estado de módulo y, con `isolate: false`, los módulos se evalúan una vez por worker y
 * no una vez por archivo: sin este restablecimiento, la ruta que deja un archivo la hereda el
 * siguiente que corra en el mismo worker, y un test que depende de la ruta por omisión falla
 * según el orden en que se ejecutó. Esa clase de falla es intermitente y carísima de encontrar.
 */
export function restablecerEstadoDePrueba(): void {
  page.url = new URL('http://localhost/login');
  page.params = {};
  page.route = { id: '/login' };
  page.status = 200;
  page.error = null;
  page.data = {};
  page.state = {};
}

/** Cambia la URL antes de renderizar un componente en tests. */
export function establecerUrlDePrueba(url: string): void {
  page.url = new URL(url, 'http://localhost');
}

export function establecerParamsDePrueba(params: Record<string, string>): void {
  page.params = params;
}

export function establecerRutaDePrueba(id: string): void {
  page.route = { id };
}

export const navigating = null;
export const updated = { current: false, check: async () => false };
