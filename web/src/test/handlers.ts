import { http, HttpResponse } from 'msw';

/**
 * Handlers base de MSW para tests que necesiten simular el backend.
 * Cada suite puede agregar los suyos con `servidor.use(...)`.
 */
export const handlers = [
  http.get('*/api/viajes/me/activo', () => HttpResponse.json({ viaje: null })),
  // Conteo de choferes cerca: por omisión ninguno. La pantalla de pedido lo consulta sola en
  // cuanto hay un origen, así que sin este handler cualquier suite que la monte ensucia la
  // salida con avisos de petición sin interceptar.
  http.get('*/api/ubicaciones/cercanos/conteo', ({ request }) => {
    const parametros = new URL(request.url).searchParams;
    return HttpResponse.json({
      origen: {
        latitud: Number(parametros.get('latitud')),
        longitud: Number(parametros.get('longitud'))
      },
      radio: 3000,
      cantidad: 0,
      topeAlcanzado: false
    });
  }),
  // Detalle de viaje: por defecto el viaje no existe. Las suites que prueban la pantalla de
  // detalle instalan su propio handler con `servidor.use(...)`.
  http.get('*/api/viajes/:viajeId', ({ params }) =>
    HttpResponse.json(
      {
        error: {
          codigo: 'VIAJE_NO_ENCONTRADO',
          mensaje: `El viaje ${String(params.viajeId)} no existe.`,
          requestId: 'prueba-404'
        }
      },
      { status: 404 }
    )
  ),
  // Participantes del viaje compartido: por defecto el viaje no es visible. El backend
  // responde 404 `VIAJE_NO_ENCONTRADO` a un identificador inexistente y 403 `VIAJE_AJENO` a
  // quien no participa; `PasajerosDelViaje` se oculta en ambos casos. Las suites que prueban
  // la tarjeta instalan su propio handler con `servidor.use(...)`.
  http.get('*/api/viajes/:viajeId/pasajeros', () =>
    HttpResponse.json(
      {
        error: {
          codigo: 'VIAJE_NO_ENCONTRADO',
          mensaje: 'El viaje no existe.',
          requestId: 'prueba-404'
        }
      },
      { status: 404 }
    )
  ),
  // Cotización e incorporación a un viaje compartido: mismas condiciones que el listado.
  http.post('*/api/viajes/:viajeId/pasajeros/cotizacion', () =>
    HttpResponse.json(
      {
        error: {
          codigo: 'VIAJE_NO_ENCONTRADO',
          mensaje: 'El viaje no existe.',
          requestId: 'prueba-404'
        }
      },
      { status: 404 }
    )
  ),
  http.post('*/api/viajes/:viajeId/pasajeros', () =>
    HttpResponse.json(
      {
        error: {
          codigo: 'VIAJE_NO_ENCONTRADO',
          mensaje: 'El viaje no existe.',
          requestId: 'prueba-404'
        }
      },
      { status: 404 }
    )
  ),
  // Cancelación de operación: mismo valor por defecto que el detalle.
  http.post('*/api/viajes/:viajeId/cancelacion-operador', () =>
    HttpResponse.json(
      {
        error: {
          codigo: 'VIAJE_NO_ENCONTRADO',
          mensaje: 'El viaje no existe.',
          requestId: 'prueba-404'
        }
      },
      { status: 404 }
    )
  ),
  // Colas de operación vacías por defecto. Cada suite las reemplaza con `servidor.use(...)`.
  http.get('*/api/operador/viajes', () =>
    HttpResponse.json({ viajes: [], siguienteCursor: null, total: 0 })
  ),
  http.get('*/api/operador/solicitudes', () =>
    HttpResponse.json({ solicitudes: [], siguienteCursor: null, total: 0 })
  ),
  // Colas de administración vacías por defecto. Cada suite las reemplaza con `servidor.use(...)`.
  http.get('*/api/admin/conductores', () =>
    HttpResponse.json({ conductores: [], siguienteCursor: null, total: 0 })
  ),
  http.get('*/api/admin/vehiculos', () =>
    HttpResponse.json({ vehiculos: [], siguienteCursor: null, total: 0 })
  ),
  http.get('*/api/admin/usuarios', () =>
    HttpResponse.json({ usuarios: [], siguienteCursor: null, total: 0 })
  ),
  // Historial y calificaciones del conductor vacíos por defecto. Cada suite los
  // reemplaza con `servidor.use(...)`.
  http.get('*/api/conductores/me/viajes', () =>
    HttpResponse.json({ viajes: [], siguienteCursor: null })
  ),
  http.get('*/api/conductores/me/calificaciones', () => HttpResponse.json({ calificaciones: [] })),
  // Registro público: por defecto crea la cuenta con el rol recibido.
  http.post('*/api/auth/registro', async ({ request }) => {
    const cuerpo = (await request.json()) as { email?: string; nombre?: string; rol?: string };

    return HttpResponse.json(
      {
        usuario: {
          id: '00000000-0000-4000-8000-000000000010',
          email: cuerpo.email ?? 'nuevo@ejemplo.com',
          nombre: cuerpo.nombre ?? 'Persona Nueva',
          rol: cuerpo.rol === 'chofer' ? 'chofer' : 'pasajero',
          estado: 'activo',
          creadoEn: '2026-01-01T00:00:00.000Z'
        }
      },
      { status: 201 }
    );
  }),
  // Medios de pago y pagos del pasajero vacíos por defecto. Cada suite los
  // reemplaza con `servidor.use(...)`.
  http.get('*/api/tarifas/me/metodos-pago', () => HttpResponse.json({ metodos: [] })),
  http.get('*/api/tarifas/me/pagos', () =>
    HttpResponse.json({ ordenes: [], siguienteCursor: null, total: 0 })
  ),
  // Liquidaciones propias del conductor vacías por defecto. Cada suite las
  // reemplaza con `servidor.use(...)`.
  http.get('*/api/tarifas/me/liquidaciones', () =>
    HttpResponse.json({ liquidaciones: [], siguienteCursor: null, total: 0 })
  ),
  // Órdenes del viaje: por defecto el viaje todavía no tiene cargos, que es un
  // 404 normal para el pagador. Las suites de pago instalan el suyo.
  http.get('*/api/tarifas/viajes/:viajeId', () =>
    HttpResponse.json(
      {
        error: {
          codigo: 'ORDEN_NO_ENCONTRADA',
          mensaje: 'El viaje no tiene órdenes de cobro.',
          requestId: 'prueba-404'
        }
      },
      { status: 404 }
    )
  ),
  // Pago de una orden: por defecto la orden no existe.
  http.post('*/api/tarifas/me/ordenes/:ordenId/pago', () =>
    HttpResponse.json(
      {
        error: {
          codigo: 'ORDEN_NO_ENCONTRADA',
          mensaje: 'La orden de cobro no existe.',
          requestId: 'prueba-404'
        }
      },
      { status: 404 }
    )
  ),
  // Parámetros tarifarios: por defecto hay una versión vigente. Cada suite los
  // reemplaza con `servidor.use(...)`.
  http.get('*/api/admin/tarifas/parametros', () =>
    HttpResponse.json({
      parametros: {
        id: '00000000-0000-4000-8000-000000000701',
        version: 1,
        vigenteDesde: '2026-11-21T12:00:00.000Z',
        vigenteHasta: null,
        moneda: 'ARS',
        comisionPct: 20,
        cargoCancelacion: { base: 500, porKm: 50, maximo: 3000 },
        viaje: { base: 800, minimo: 800, porKm: 300, porMinuto: 50 },
        creadoEn: '2026-11-21T12:00:00.000Z',
        creadoPor: null
      }
    })
  ),
  // Reemplazo de parámetros: por defecto la versión cambió en otra sesión.
  http.put('*/api/admin/tarifas/parametros', () =>
    HttpResponse.json(
      {
        error: {
          codigo: 'PARAMETROS_TARIFA_EN_CONFLICTO',
          mensaje: 'Otro administrador cambió los parámetros al mismo tiempo.',
          requestId: 'prueba-409'
        }
      },
      { status: 409 }
    )
  ),
  // Historial administrativo de órdenes vacío por defecto.
  http.get('*/api/admin/tarifas/ordenes', () =>
    HttpResponse.json({ ordenes: [], siguienteCursor: null, total: 0 })
  ),
  // Reintegro: por defecto la orden no existe.
  http.post('*/api/admin/tarifas/ordenes/:ordenId/reintegros', () =>
    HttpResponse.json(
      {
        error: {
          codigo: 'ORDEN_NO_ENCONTRADA',
          mensaje: 'La orden de cobro no existe.',
          requestId: 'prueba-404'
        }
      },
      { status: 404 }
    )
  ),
  // Historial administrativo de liquidaciones vacío por defecto.
  http.get('*/api/admin/tarifas/liquidaciones', () =>
    HttpResponse.json({ liquidaciones: [], siguienteCursor: null, total: 0 })
  ),
  // Alta de liquidación: por defecto el período no tiene órdenes liquidables.
  http.post('*/api/admin/tarifas/liquidaciones', () =>
    HttpResponse.json(
      {
        error: {
          codigo: 'SIN_ORDENES_LIQUIDABLES',
          mensaje: 'El período no tiene órdenes liquidables.',
          requestId: 'prueba-409'
        }
      },
      { status: 409 }
    )
  ),
  // Pago de una liquidación: por defecto la liquidación no existe.
  http.post('*/api/admin/tarifas/liquidaciones/:liquidacionId/pago', () =>
    HttpResponse.json(
      {
        error: {
          codigo: 'LIQUIDACION_NO_ENCONTRADA',
          mensaje: 'La liquidación no existe.',
          requestId: 'prueba-404'
        }
      },
      { status: 404 }
    )
  ),
  // Detalle de una liquidación: por defecto no existe.
  http.get('*/api/tarifas/liquidaciones/:liquidacionId', () =>
    HttpResponse.json(
      {
        error: {
          codigo: 'LIQUIDACION_NO_ENCONTRADA',
          mensaje: 'La liquidación no existe.',
          requestId: 'prueba-404'
        }
      },
      { status: 404 }
    )
  ),
  http.post('*/api/auth/login', async ({ request }) => {
    const cuerpo = (await request.json()) as { email?: string; contrasena?: string };
    if (!cuerpo.email || !cuerpo.contrasena) {
      return HttpResponse.json(
        {
          error: {
            codigo: 'DATOS_INVALIDOS',
            mensaje: 'La petición contiene datos inválidos.',
            requestId: 'prueba-400'
          }
        },
        { status: 400 }
      );
    }

    return HttpResponse.json({
      usuario: {
        id: '00000000-0000-4000-8000-000000000001',
        email: cuerpo.email,
        nombre: 'Persona de Prueba',
        rol: 'pasajero',
        estado: 'activo',
        creadoEn: '2026-01-01T00:00:00.000Z'
      },
      tokens: {
        tipo: 'Bearer',
        acceso: 'acceso-de-prueba',
        refresco: 'refresco-de-prueba',
        expiraEnAcceso: '2026-01-01T00:15:00.000Z',
        expiraEnRefresco: '2026-01-31T00:00:00.000Z'
      }
    });
  })
];
