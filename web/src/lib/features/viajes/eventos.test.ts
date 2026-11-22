import { describe, expect, it } from 'vitest';
import {
  aplicarTransicionAlViaje,
  esEstadoTerminal,
  parsearPosicionConductor,
  parsearTransicionViaje,
  posicionConductorDeSnapshot
} from './eventos.js';
import type { Viaje } from './tipos.js';

const VIAJE: Viaje = {
  id: '00000000-0000-4000-8000-000000000501',
  solicitudId: '00000000-0000-4000-8000-000000000401',
  clienteUsuarioId: '00000000-0000-4000-8000-000000000001',
  conductorUsuarioId: '00000000-0000-4000-8000-000000000002',
  vehiculoId: '00000000-0000-4000-8000-000000000010',
  origen: { latitud: -34.6037, longitud: -58.3816, direccion: 'Av. Casa 100' },
  destino: { latitud: -34.6158, longitud: -58.4333, direccion: 'Av. Trabajo 200' },
  estado: 'asignado',
  estimacion: { distanciaMetros: 2100, duracionSegundos: 420 },
  recorrido: null,
  capacidadPasajeros: 4,
  codigoEmitido: false,
  inicioBloqueado: false,
  arribadoEn: null,
  iniciadoEn: null,
  finalizadoEn: null,
  canceladoEn: null,
  canceladoPor: null,
  motivoCancelacion: null,
  cargoCancelacion: null,
  creadoEn: '2026-01-01T10:00:00.000Z',
  actualizadoEn: '2026-01-01T10:00:00.000Z'
};

const POSICION = {
  conductorUsuarioId: '00000000-0000-4000-8000-000000000002',
  latitud: -34.6021,
  longitud: -58.3799,
  exactitudMetros: 5,
  rumbo: 45,
  registradaEn: '2026-01-01T10:01:00.000Z',
  recibidaEn: '2026-01-01T10:01:00.000Z'
};

function eventoTransicion(datos: Record<string, unknown>) {
  return {
    evento: typeof datos.tipo === 'string' ? datos.tipo : 'evento',
    datos
  };
}

describe('reducer de eventos de viaje', () => {
  it('parsea una transición válida y descarta snapshots', () => {
    const entrada = parsearTransicionViaje(
      eventoTransicion({
        viajeId: VIAJE.id,
        secuencia: 2,
        tipo: 'conductor_arribo',
        estadoAnterior: 'asignado',
        estadoNuevo: 'arribado',
        motivo: null,
        creadoEn: '2026-01-01T10:02:00.000Z'
      })
    );

    expect(entrada).toMatchObject({
      secuencia: 2,
      tipo: 'conductor_arribo',
      estadoAnterior: 'asignado',
      estadoNuevo: 'arribado'
    });
    expect(parsearTransicionViaje({ evento: 'snapshot', datos: VIAJE })).toBeNull();
  });

  it('aplica arribo, inicio y finalización', () => {
    const arribo = parsearTransicionViaje(
      eventoTransicion({
        secuencia: 2,
        tipo: 'conductor_arribo',
        estadoAnterior: 'asignado',
        estadoNuevo: 'arribado',
        creadoEn: '2026-01-01T10:02:00.000Z'
      })
    );
    expect(arribo).not.toBeNull();
    const arribado = aplicarTransicionAlViaje(VIAJE, arribo!);
    expect(arribado.estado).toBe('arribado');
    expect(arribado.arribadoEn).toBe('2026-01-01T10:02:00.000Z');

    const inicio = parsearTransicionViaje(
      eventoTransicion({
        secuencia: 3,
        tipo: 'viaje_iniciado',
        estadoAnterior: 'arribado',
        estadoNuevo: 'en_curso',
        creadoEn: '2026-01-01T10:03:00.000Z'
      })
    );
    const enCurso = aplicarTransicionAlViaje(arribado, inicio!);
    expect(enCurso.estado).toBe('en_curso');
    expect(enCurso.codigoEmitido).toBe(true);

    const fin = parsearTransicionViaje(
      eventoTransicion({
        secuencia: 4,
        tipo: 'viaje_finalizado',
        estadoAnterior: 'en_curso',
        estadoNuevo: 'finalizado',
        creadoEn: '2026-01-01T10:30:00.000Z',
        recorrido: { distanciaMetros: 2450, duracionSegundos: 600, observaciones: null }
      })
    );
    const finalizado = aplicarTransicionAlViaje(enCurso, fin!);
    expect(finalizado.estado).toBe('finalizado');
    expect(finalizado.finalizadoEn).toBe('2026-01-01T10:30:00.000Z');
    expect(finalizado.recorrido?.distanciaMetros).toBe(2450);
    expect(esEstadoTerminal(finalizado.estado)).toBe(true);
  });

  it('aplica cancelación con motivo y cargo simulado', () => {
    const entrada = parsearTransicionViaje(
      eventoTransicion({
        secuencia: 2,
        tipo: 'viaje_cancelado',
        estadoAnterior: 'asignado',
        estadoNuevo: 'cancelado',
        motivo: 'Cambié de planes',
        creadoEn: '2026-01-01T10:05:00.000Z',
        canceladoPor: 'cliente',
        cargoCancelacion: {
          aplica: true,
          motivo: 'El conductor ya había arribado.',
          importe: 605,
          moneda: 'ARS',
          origen: 'tarifas-simulado'
        }
      })
    );

    const cancelado = aplicarTransicionAlViaje(VIAJE, entrada!);

    expect(cancelado.estado).toBe('cancelado');
    expect(cancelado.motivoCancelacion).toBe('Cambié de planes');
    expect(cancelado.canceladoPor).toBe('cliente');
    expect(cancelado.cargoCancelacion?.importe).toBe(605);
  });
});

describe('posición del conductor en el flujo del viaje', () => {
  it('lee la posición de un evento conductor_posicion', () => {
    const posicion = parsearPosicionConductor({
      evento: 'conductor_posicion',
      datos: { viajeId: VIAJE.id, conductorUsuarioId: VIAJE.conductorUsuarioId, posicion: POSICION }
    });

    expect(posicion).toEqual(POSICION);
  });

  it('ignora cualquier otro evento y las posiciones mal formadas', () => {
    expect(
      parsearPosicionConductor({ evento: 'conductor_arribo', datos: { posicion: POSICION } })
    ).toBeNull();
    expect(
      parsearPosicionConductor({ evento: 'conductor_posicion', datos: { posicion: null } })
    ).toBeNull();
    expect(
      parsearPosicionConductor({
        evento: 'conductor_posicion',
        datos: { posicion: { latitud: -34.6 } }
      })
    ).toBeNull();
  });

  it('el parser de transiciones no se confunde con una posición', () => {
    // Una posición no es una transición: no tiene estadoNuevo ni secuencia. Si el reducer la
    // tomara, agregaría una entrada falsa a la línea de tiempo del viaje.
    expect(
      parsearTransicionViaje({ evento: 'conductor_posicion', datos: { posicion: POSICION } })
    ).toBeNull();
  });

  it('el snapshot es el punto de recuperación tras una reconexión', () => {
    expect(posicionConductorDeSnapshot({ ...VIAJE, posicionConductor: POSICION })).toEqual(
      POSICION
    );
  });

  it('un snapshot sin posición borra la que hubiera en pantalla', () => {
    // Devolver null y no «conservar la anterior» es deliberado: si el viaje se cerró o el
    // conductor no reportó nunca, lo que el cliente tenga en pantalla es viejo.
    expect(posicionConductorDeSnapshot({ ...VIAJE, posicionConductor: null })).toBeNull();
    expect(posicionConductorDeSnapshot(VIAJE)).toBeNull();
    expect(posicionConductorDeSnapshot(null)).toBeNull();
  });
});
