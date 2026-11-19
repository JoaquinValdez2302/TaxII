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

export const navigating = null;
export const updated = { current: false, check: async () => false };
