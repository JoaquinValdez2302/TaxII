import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { servidor } from '../../../test/servidor.js';
import {
  calificarConductor,
  crearDireccionFrecuente,
  guardarPerfilCliente,
  listarCalificacionesCliente
} from './api.js';
import type {
  CalificacionConductor,
  DireccionFrecuente,
  PerfilCliente,
  RespuestaPerfilCliente
} from './tipos.js';

const USUARIO = {
  id: '00000000-0000-4000-8000-000000000001',
  email: 'pasajero@ejemplo.com',
  nombre: 'Pasajero de Prueba',
  rol: 'pasajero' as const,
  estado: 'activo' as const,
  creadoEn: '2026-01-01T00:00:00.000Z'
};

const PERFIL: PerfilCliente = {
  id: '00000000-0000-4000-8000-000000000100',
  usuarioId: USUARIO.id,
  telefono: '+54 11 5555-1234',
  fechaNacimiento: '1990-01-02',
  creadoEn: '2026-01-01T00:00:00.000Z',
  actualizadoEn: '2026-01-01T00:00:00.000Z'
};

const DIRECCION: DireccionFrecuente = {
  id: '00000000-0000-4000-8000-000000000200',
  clienteId: PERFIL.id,
  etiqueta: 'Casa',
  direccion: 'Av. Siempre Viva 742',
  tipo: 'ambos',
  latitud: null,
  longitud: null,
  favorita: false,
  ultimoUsoEn: null,
  creadoEn: '2026-01-01T00:00:00.000Z',
  actualizadoEn: '2026-01-01T00:00:00.000Z'
};

describe('API de clientes e idempotencia', () => {
  it('envía Idempotency-Key al crear o actualizar el perfil', async () => {
    const respuesta: RespuestaPerfilCliente = { usuario: USUARIO, perfil: PERFIL };
    let claveRecibida: string | null = null;

    servidor.use(
      http.put('*/api/clientes/me', ({ request }) => {
        claveRecibida = request.headers.get('Idempotency-Key');
        return HttpResponse.json(respuesta);
      })
    );

    const resultado = await guardarPerfilCliente(
      { telefono: '+54 11 5555-1234', fechaNacimiento: null },
      'clave-perfil-1'
    );

    expect(claveRecibida).toBe('clave-perfil-1');
    expect(resultado).toEqual(respuesta);
  });

  it('envía Idempotency-Key al crear una dirección', async () => {
    let claveRecibida: string | null = null;

    servidor.use(
      http.post('*/api/clientes/me/direcciones', ({ request }) => {
        claveRecibida = request.headers.get('Idempotency-Key');
        return HttpResponse.json({ direccion: DIRECCION }, { status: 201 });
      })
    );

    const direccion = await crearDireccionFrecuente(
      { etiqueta: 'Casa', direccion: 'Av. Siempre Viva 742' },
      'clave-direccion-1'
    );

    expect(claveRecibida).toBe('clave-direccion-1');
    expect(direccion).toEqual(DIRECCION);
  });

  it('lista las calificaciones del cliente', async () => {
    servidor.use(
      http.get('*/api/clientes/me/calificaciones', () => HttpResponse.json({ calificaciones: [] }))
    );

    await expect(listarCalificacionesCliente()).resolves.toEqual([]);
  });

  it('envía Idempotency-Key al calificar a un conductor', async () => {
    let claveRecibida: string | null = null;
    const calificacion: CalificacionConductor = {
      id: '00000000-0000-4000-8000-000000000300',
      clienteId: PERFIL.id,
      viajeId: '00000000-0000-4000-8000-000000000201',
      conductorId: '00000000-0000-4000-8000-000000000002',
      puntaje: 5,
      comentario: 'Excelente',
      creadoEn: '2026-01-01T12:00:00.000Z'
    };

    servidor.use(
      http.post('*/api/clientes/me/calificaciones', ({ request }) => {
        claveRecibida = request.headers.get('Idempotency-Key');
        return HttpResponse.json({ calificacion }, { status: 201 });
      })
    );

    const resultado = await calificarConductor(
      { viajeId: calificacion.viajeId, puntaje: 5, comentario: 'Excelente' },
      'clave-calificacion-1'
    );

    expect(claveRecibida).toBe('clave-calificacion-1');
    expect(resultado).toEqual(calificacion);
  });
});
