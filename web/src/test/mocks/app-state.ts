/** Stub de `$app/state` para tests unitarios. */
export const page = {
  url: new URL('http://localhost/login'),
  params: {},
  route: { id: '/login' },
  status: 200,
  error: null,
  data: {},
  state: {}
};

/** Cambia la URL antes de renderizar un componente en tests. */
export function establecerUrlDePrueba(url: string): void {
  page.url = new URL(url, 'http://localhost');
}

export const navigating = null;
export const updated = { current: false, check: async () => false };
