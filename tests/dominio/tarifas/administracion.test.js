import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { crearServicioTarifas } from '../../../src/dominio/tarifas/servicio.js';
import { OrdenCobro } from '../../../src/dominio/tarifas/modelos.js';
import { crearRepositorioTarifasMemoria } from '../../../src/infra/memoria/tarifas/repositorioTarifasMemoria.js';
import { crearRepositorioOrdenesMemoria } from '../../../src/infra/memoria/tarifas/repositorioOrdenesMemoria.js';

const PASAJERO = { id: randomUUID(), rol: 'pasajero' };
const OTRO_PASAJERO = { id: randomUUID(), rol: 'pasajero' };
const CHOFER = { id: randomUUID(), rol: 'chofer' };
const OPERADOR = { id: randomUUID(), rol: 'operador' };
const ADMINISTRADOR = { id: randomUUID(), rol: 'administrador' };
const USUARIO_UNO = randomUUID();
const USUARIO_DOS = randomUUID();
const VIAJE_UNO = randomUUID();
const VIAJE_DOS = randomUUID();

function orden({
  usuarioId, viajeId, tipo, estado, creadoEn,
}) {
  return new OrdenCobro({
    id: randomUUID(),
    usuarioId,
    conductorUsuarioId: tipo === 'cancelacion' ? null : CHOFER.id,
    viajeId,
    reservaId: null,
    cotizacionId: null,
    tipo,
    estado,
    importeCentavos: 100_000,
    moneda: 'ARS',
    comisionCentavos: estado === 'pendiente' ? null : 20_000,
    netoCentavos: estado === 'pendiente' ? null : 80_000,
    reintegradoCentavos: 0,
    metodoPagoId: null,
    reglaReparto: 'partes_iguales',
    detalle: { versionParametros: 1 },
    motivoEstado: estado === 'pendiente' ? 'SIN_METODO_PAGO' : null,
    creadoEn: new Date(creadoEn),
    actualizadoEn: new Date(creadoEn),
    capturadoEn: estado === 'pendiente' ? null : new Date(creadoEn),
  });
}

async function armar() {
  const repositorioOrdenes = crearRepositorioOrdenesMemoria();
  const servicio = crearServicioTarifas({
    repositorio: crearRepositorioTarifasMemoria(),
    repositorioOrdenes,
    reloj: { ahora: () => new Date('2026-11-22T00:00:00.000Z') },
    cotizacionTtlMs: 600_000,
  });

  const vieja = await repositorioOrdenes.crearSiFalta(orden({
    usuarioId: USUARIO_UNO,
    viajeId: VIAJE_UNO,
    tipo: 'viaje',
    estado: 'capturada',
    creadoEn: '2026-11-20T10:00:00.000Z',
  }));
  const cancelacion = await repositorioOrdenes.crearSiFalta(orden({
    usuarioId: USUARIO_UNO,
    viajeId: VIAJE_DOS,
    tipo: 'cancelacion',
    estado: 'capturada',
    creadoEn: '2026-11-21T10:00:00.000Z',
  }));
  const pendiente = await repositorioOrdenes.crearSiFalta(orden({
    usuarioId: USUARIO_DOS,
    viajeId: VIAJE_UNO,
    tipo: 'viaje',
    estado: 'pendiente',
    creadoEn: '2026-11-21T23:30:00.000Z',
  }));

  return { servicio, vieja, cancelacion, pendiente };
}

function ids(resultado) {
  return resultado.ordenes.map((item) => item.id);
}

test('listarOrdenesAdministracion ordena, filtra y pagina el historial completo', async () => {
  const { servicio, vieja, cancelacion, pendiente } = await armar();

  const todas = await servicio.listarOrdenesAdministracion({ actor: OPERADOR });
  assert.equal(todas.total, 3);
  assert.deepEqual(ids(todas), [pendiente.id, cancelacion.id, vieja.id]);
  assert.equal(todas.siguienteCursor, null);
  for (const item of todas.ordenes) {
    assert.equal(item.detalle, undefined);
  }

  const porEstado = await servicio.listarOrdenesAdministracion({
    actor: ADMINISTRADOR, estado: 'capturada',
  });
  assert.deepEqual(ids(porEstado), [cancelacion.id, vieja.id]);
  assert.equal(porEstado.total, 2);

  const porTipo = await servicio.listarOrdenesAdministracion({
    actor: OPERADOR, tipo: 'cancelacion',
  });
  assert.deepEqual(ids(porTipo), [cancelacion.id]);
  assert.equal(porTipo.ordenes[0].conductorUsuarioId, null);

  const porUsuario = await servicio.listarOrdenesAdministracion({
    actor: OPERADOR, usuarioId: USUARIO_UNO,
  });
  assert.deepEqual(ids(porUsuario), [cancelacion.id, vieja.id]);

  const porViaje = await servicio.listarOrdenesAdministracion({
    actor: OPERADOR, viajeId: VIAJE_UNO,
  });
  assert.deepEqual(ids(porViaje), [pendiente.id, vieja.id]);

  // Ventana inclusiva en UTC: el 21 incluye las 10:00 y las 23:30; el 20, sólo la vieja.
  const dia21 = await servicio.listarOrdenesAdministracion({
    actor: OPERADOR, desde: '2026-11-21', hasta: '2026-11-21',
  });
  assert.deepEqual(ids(dia21), [pendiente.id, cancelacion.id]);

  const desde22 = await servicio.listarOrdenesAdministracion({
    actor: OPERADOR, desde: '2026-11-22',
  });
  assert.deepEqual(desde22, { ordenes: [], siguienteCursor: null, total: 0 });

  const primera = await servicio.listarOrdenesAdministracion({
    actor: OPERADOR, limite: 2,
  });
  assert.deepEqual(ids(primera), [pendiente.id, cancelacion.id]);
  assert.equal(primera.total, 3);
  assert.equal(primera.siguienteCursor, '2');

  const segunda = await servicio.listarOrdenesAdministracion({
    actor: OPERADOR, limite: 2, cursor: '2',
  });
  assert.deepEqual(ids(segunda), [vieja.id]);
  assert.equal(segunda.siguienteCursor, null);

  assert.deepEqual(
    await servicio.listarOrdenesAdministracion({ actor: OPERADOR, usuarioId: randomUUID() }),
    { ordenes: [], siguienteCursor: null, total: 0 },
  );
});

test('listarOrdenesAdministracion exige operador o administrador', async () => {
  const { servicio } = await armar();

  for (const actor of [PASAJERO, OTRO_PASAJERO, CHOFER]) {
    await assert.rejects(
      () => servicio.listarOrdenesAdministracion({ actor }),
      (error) => error.codigo === 'ROL_INSUFICIENTE' && error.estadoHttp === 403,
    );
  }
});

test('listarOrdenesAdministracion revalida los filtros fuera de HTTP', async () => {
  const { servicio } = await armar();

  for (const [filtros, codigo] of [
    [{ estado: 'inventado' }, 'DATOS_INVALIDOS'],
    [{ tipo: 'reserva' }, 'DATOS_INVALIDOS'],
    [{ usuarioId: 'no-es-uuid' }, 'DATOS_INVALIDOS'],
    [{ viajeId: '1' }, 'DATOS_INVALIDOS'],
    [{ desde: '2026-02-30' }, 'DATOS_INVALIDOS'],
    [{ hasta: '21-11-2026' }, 'DATOS_INVALIDOS'],
    [{ limite: 0 }, 'LIMITE_INVALIDO'],
    [{ limite: 101 }, 'LIMITE_INVALIDO'],
    [{ cursor: 'abc' }, 'CURSOR_INVALIDO'],
  ]) {
    await assert.rejects(
      () => servicio.listarOrdenesAdministracion({ actor: OPERADOR, ...filtros }),
      (error) => error.codigo === codigo,
      JSON.stringify(filtros),
    );
  }
});
