import { expect, type Page } from '@playwright/test';

export const PASSWORD = 'Password123!';
export const ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL ?? 'admin@taxii.test';
export const ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD ?? 'Admin123!';
export const OPERADOR_EMAIL = process.env.E2E_OPERADOR_EMAIL ?? 'operator@taxii.test';
export const OPERADOR_PASSWORD = process.env.E2E_OPERADOR_PASSWORD ?? 'Operator123!';
export const PASAJERO_EMAIL = process.env.E2E_PASAJERO_EMAIL ?? 'passenger1@taxii.test';
export const PASAJERO_PASSWORD = process.env.E2E_PASAJERO_PASSWORD ?? 'Passenger123!';

export const ORIGEN = {
  latitud: -34.6037,
  longitud: -58.3816,
  direccion: 'Av. de Mayo 1370, CABA'
};
export const DESTINO = {
  latitud: -34.5889,
  longitud: -58.393,
  direccion: 'Av. Córdoba 1200, CABA'
};

const API_URL = (process.env.TAXII_API_BASE_URL ?? 'http://127.0.0.1:3000').replace(/\/$/, '');

type Metodo = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

interface OpcionesLlamada {
  method?: Metodo;
  token?: string;
  body?: unknown;
  esperado?: number;
  clave?: string;
}

interface Respuesta<T> {
  estado: number;
  cuerpo: T;
}

interface SesionApi {
  token: string;
  usuario: { id: string; rol: string };
}

interface CuerpoLogin {
  usuario: { id: string; rol: string };
  tokens: { acceso: string };
}

interface CuerpoRegistro {
  usuario: { id: string };
}

interface CuerpoVehiculo {
  vehiculo: { id: string };
}

export interface UsuarioPreparado extends SesionApi {
  email: string;
}

export interface ConductorPreparado extends UsuarioPreparado {
  vehiculoId: string;
}

export async function prepararPasajero(): Promise<UsuarioPreparado> {
  const sello = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
  const email = `e2e-pasajero-${sello}@taxii.test`;
  await llamarApi('/auth/registro', {
    method: 'POST',
    esperado: 201,
    body: { email, nombre: 'Pasajero E2E', contrasena: PASSWORD, rol: 'pasajero' }
  });
  const sesion = await loginApi(email, PASSWORD);
  await llamarApi('/clientes/me', {
    method: 'PUT',
    token: sesion.token,
    body: {},
    clave: `e2e-cliente-${sello}`
  });
  return { email, ...sesion };
}

export async function llamarApi<T>(
  ruta: string,
  opciones: OpcionesLlamada = {}
): Promise<Respuesta<T>> {
  const { method = 'GET', token, body, esperado = 200, clave } = opciones;
  const headers: Record<string, string> = {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (token) headers.authorization = `Bearer ${token}`;
  if (clave) headers['idempotency-key'] = clave;

  const respuesta = await fetch(`${API_URL}${ruta}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const texto = await respuesta.text();
  const cuerpo = texto ? (JSON.parse(texto) as T) : (undefined as T);

  if (respuesta.status !== esperado) {
    throw new Error(
      `${method} ${ruta} devolvió ${respuesta.status}, se esperaba ${esperado}: ${JSON.stringify(cuerpo)}`
    );
  }

  return { estado: respuesta.status, cuerpo };
}

export async function loginApi(email: string, contrasena: string): Promise<SesionApi> {
  const respuesta = await llamarApi<CuerpoLogin>('/auth/login', {
    method: 'POST',
    body: { email, contrasena }
  });
  return {
    token: respuesta.cuerpo.tokens.acceso,
    usuario: respuesta.cuerpo.usuario
  };
}

export async function getApi<T>(ruta: string, token: string): Promise<T> {
  const respuesta = await llamarApi<T>(ruta, { token });
  return respuesta.cuerpo;
}

export async function iniciarSesion(
  page: Page,
  email: string,
  contrasena: string = PASSWORD
): Promise<void> {
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Contraseña', { exact: true }).fill(contrasena);
  await page.getByRole('button', { name: 'Ingresar' }).click();
  await expect(page).not.toHaveURL(/\/login(?:\?|$)/, { timeout: 20_000 });
}

export async function prepararConductor(): Promise<ConductorPreparado> {
  const admin = await loginApi(ADMIN_EMAIL, ADMIN_PASSWORD);
  const sello = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
  const email = `e2e-chofer-${sello}@taxii.test`;

  const registro = await llamarApi<CuerpoRegistro>('/auth/registro', {
    method: 'POST',
    esperado: 201,
    body: { email, nombre: 'Chofer E2E', contrasena: PASSWORD, rol: 'chofer' }
  });
  const chofer = await loginApi(email, PASSWORD);

  await llamarApi('/conductores/me', {
    method: 'PUT',
    token: chofer.token,
    body: { telefono: '+54 11 5555-0000' }
  });

  const vehiculo = await llamarApi<CuerpoVehiculo>('/conductores/me/vehiculos', {
    method: 'POST',
    token: chofer.token,
    esperado: 201,
    body: {
      tipo: 'auto',
      patente: `E2E${sello.slice(-4).toUpperCase()}`,
      marca: 'Fiat',
      modelo: 'Cronos',
      anio: 2021,
      capacidadPasajeros: 4,
      accesible: false
    }
  });
  const vehiculoId = vehiculo.cuerpo.vehiculo.id;
  const documento = { referencia: `e2e-${sello}`, venceEn: '2090-12-31' };

  await llamarApi('/conductores/me/documentos/licencia', {
    method: 'PUT',
    token: chofer.token,
    body: documento
  });
  for (const tipo of ['seguro', 'cedula']) {
    await llamarApi(`/conductores/me/vehiculos/${vehiculoId}/documentos/${tipo}`, {
      method: 'PUT',
      token: chofer.token,
      body: documento
    });
  }

  await llamarApi(`/conductores/${registro.cuerpo.usuario.id}/habilitacion`, {
    method: 'PATCH',
    token: admin.token,
    body: { estado: 'habilitado', motivo: 'Verificación automatizada E2E' }
  });
  await llamarApi(`/conductores/vehiculos/${vehiculoId}/habilitacion`, {
    method: 'PATCH',
    token: admin.token,
    body: { estado: 'habilitado', motivo: 'Verificación automatizada E2E' }
  });
  await llamarApi('/conductores/me/disponibilidad', {
    method: 'PUT',
    token: chofer.token,
    body: { conectado: true, disponible: true, vehiculoId }
  });
  await llamarApi('/ubicaciones/conductores/me', {
    method: 'PUT',
    token: chofer.token,
    body: { latitud: ORIGEN.latitud, longitud: ORIGEN.longitud, exactitudMetros: 5 }
  });

  return { email, ...chofer, vehiculoId };
}

export async function actualizarUbicacionConductor(token: string): Promise<void> {
  await llamarApi('/ubicaciones/conductores/me', {
    method: 'PUT',
    token,
    body: { latitud: ORIGEN.latitud, longitud: ORIGEN.longitud, exactitudMetros: 5 }
  });
}

export async function leerCodigo(page: Page): Promise<string> {
  const seccion = page.locator('section[aria-labelledby="codigo-verificacion"]');
  await expect(seccion.getByRole('status')).toBeVisible();
  const codigo = (await seccion.locator('code').textContent())?.trim() ?? '';
  expect(codigo).toMatch(/^\d{6}$/);
  return codigo;
}
