/**
 * Base única de la API. En el navegador se usa el origen actual para que
 * `fetch` reciba una URL absoluta (necesario en tests y útil en proxies);
 * en producción Nginx sirve `/api` en el mismo origen.
 */
function calcularBaseApi(): string {
  if (typeof window !== 'undefined' && window.location?.origin) {
    return `${window.location.origin}/api`;
  }
  return '/api';
}

export const BASE_API = calcularBaseApi();
