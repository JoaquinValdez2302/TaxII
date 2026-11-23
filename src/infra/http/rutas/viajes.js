import { Router } from 'express';
import { context, trace } from '@opentelemetry/api';
import { autorizar } from '../middlewares/autorizar.js';
import { validar } from '../middlewares/validar.js';
import { marcarErrorEnSpan } from '../../observabilidad/spanErrores.js';
import { registrarSseConexion, registrarSseEvento } from '../../observabilidad/metricas.js';
import {
  consultaTransiciones, esquemaCancelacionViaje, esquemaCrearViaje, esquemaFinalizacion,
  esquemaIncorporacion, esquemaInicio, parametroViaje,
} from './esquemasViajes.js';

const LATIDO_MS = 15_000;

export function crearRutasViajes({ casos, autenticar, ejecutarIdempotente }) {
  const router = Router();
  const cliente = [autenticar, autorizar('pasajero')];
  const conductor = [autenticar, autorizar('chofer')];
  const personal = [autenticar, autorizar('operador', 'administrador')];
  const participante = [autenticar, autorizar('pasajero', 'chofer', 'operador', 'administrador')];

  function mutar(alcance, estadoHttp, ejecutar) {
    return async (req, res) => {
      await ejecutarIdempotente(req, res, {
        alcance: `${alcance}:${req.usuario.id}:${req.params.viajeId ?? ''}`,
        operacion: async () => ({ estadoHttp, cuerpo: await ejecutar(req) }),
      });
    };
  }

  router.post('/', [autenticar, autorizar('chofer', 'operador', 'administrador')],
    validar({ body: esquemaCrearViaje }),
    async (req, res) => {
      await ejecutarIdempotente(req, res, {
        alcance: `viajes.crear:${req.usuario.id}:${req.validado.body.solicitudId}`,
        operacion: async () => ({
          estadoHttp: 201,
          cuerpo: await casos.crearViaje({ actor: req.usuario, datos: req.validado.body }),
        }),
      });
    });

  router.get('/me/activo', participante, async (req, res) => {
    res.json(await casos.obtenerViajeActivo({ actor: req.usuario }));
  });

  router.post('/:viajeId/codigo-verificacion', ...cliente,
    validar({ params: parametroViaje }),
    mutar('viajes.codigo', 201, (req) => casos.emitirCodigoVerificacion({
      actor: req.usuario, viajeId: req.validado.params.viajeId,
    })));

  router.post('/:viajeId/arribo', ...conductor,
    validar({ params: parametroViaje }),
    mutar('viajes.arribo', 200, (req) => casos.declararArribo({
      actor: req.usuario, viajeId: req.validado.params.viajeId,
    })));

  router.post('/:viajeId/inicio', ...conductor,
    validar({ params: parametroViaje, body: esquemaInicio }),
    mutar('viajes.inicio', 200, (req) => casos.iniciarViaje({
      actor: req.usuario, viajeId: req.validado.params.viajeId, datos: req.validado.body,
    })));

  router.post('/:viajeId/finalizacion', ...conductor,
    validar({ params: parametroViaje, body: esquemaFinalizacion }),
    mutar('viajes.finalizacion', 200, (req) => casos.finalizarViaje({
      actor: req.usuario, viajeId: req.validado.params.viajeId, datos: req.validado.body,
    })));

  router.post('/:viajeId/cancelacion-cliente', ...cliente,
    validar({ params: parametroViaje, body: esquemaCancelacionViaje }),
    mutar('viajes.cancelacion.cliente', 200, (req) => casos.cancelarPorCliente({
      actor: req.usuario, viajeId: req.validado.params.viajeId, datos: req.validado.body,
    })));

  router.post('/:viajeId/cancelacion-conductor', ...conductor,
    validar({ params: parametroViaje, body: esquemaCancelacionViaje }),
    mutar('viajes.cancelacion.conductor', 200, (req) => casos.cancelarPorConductor({
      actor: req.usuario, viajeId: req.validado.params.viajeId, datos: req.validado.body,
    })));

  router.post('/:viajeId/cancelacion-operador', ...personal,
    validar({ params: parametroViaje, body: esquemaCancelacionViaje }),
    mutar('viajes.cancelacion.operador', 200, (req) => casos.cancelarPorOperador({
      actor: req.usuario, viajeId: req.validado.params.viajeId, datos: req.validado.body,
    })));

  /**
   * Variante C (ADR 9): cotización sin efectos, incorporación idempotente y listado de
   * pasajeros. La cotización no exige `Idempotency-Key` porque no crea recursos.
   */
  router.post('/:viajeId/pasajeros/cotizacion', ...cliente,
    validar({ params: parametroViaje, body: esquemaIncorporacion }),
    async (req, res) => {
      res.json(await casos.cotizarIncorporacion({
        actor: req.usuario,
        viajeId: req.validado.params.viajeId,
        datos: req.validado.body,
      }));
    });

  router.post('/:viajeId/pasajeros', ...cliente,
    validar({ params: parametroViaje, body: esquemaIncorporacion }),
    mutar('viajes.pasajeros', 201, (req) => casos.incorporarPasajero({
      actor: req.usuario, viajeId: req.validado.params.viajeId, datos: req.validado.body,
    })));

  router.get('/:viajeId/pasajeros', participante,
    validar({ params: parametroViaje }),
    async (req, res) => {
      res.json(await casos.listarPasajeros({
        actor: req.usuario, viajeId: req.validado.params.viajeId,
      }));
    });

  router.get('/:viajeId/transiciones', participante,
    validar({ params: parametroViaje, query: consultaTransiciones }),
    async (req, res) => {
      res.json(await casos.listarTransiciones({
        actor: req.usuario,
        viajeId: req.validado.params.viajeId,
        desdeSecuencia: req.validado.query.desdeSecuencia,
      }));
    });

  /**
   * SSE (ADR 8, decisión 5). Secuencia: snapshot del estado actual —incluida la posición
   * vigente del conductor—, luego las transiciones que el cliente se perdió según
   * `Last-Event-ID`, y después el flujo vivo. La recuperación se lee del historial en la
   * base, así que no se pierden transiciones ante un reinicio del proceso.
   *
   * Los eventos `conductor_posicion` llegan sin `id`: no son transiciones, no se persisten y
   * no se reproducen. Una posición vieja no sirve, y el cliente que reconecta recibe la
   * actual en el snapshot.
   *
   * Exige el mismo `Authorization: Bearer` que el resto de la API. `EventSource` del
   * navegador no puede enviar encabezados, así que el cliente de TP3 usará `fetch` con
   * streaming; no se admite el token por query string.
   */
  router.get('/:viajeId/eventos', participante,
    validar({ params: parametroViaje }),
    async (req, res, next) => {
      const { viajeId } = req.validado.params;
      const ultimoVisto = Number.parseInt(req.get('last-event-id') ?? '', 10);
      const tracer = trace.getTracer('taxii');
      const span = tracer.startSpan('taxii.sse.subscribe', {
        attributes: { 'taxii.viaje.id': viajeId },
      });

      let suscripcion;
      try {
        suscripcion = await context.with(
          trace.setSpan(context.active(), span),
          () => casos.suscribirse({
            actor: req.usuario,
            viajeId,
            desdeSecuencia: Number.isInteger(ultimoVisto) ? ultimoVisto : undefined,
            escucha: (evento) => enviar(evento.tipo, evento.datos, evento.id),
          }),
        );
        span.setAttribute('taxii.sse.replayed', suscripcion.perdidos.length);
      } catch (error) {
        marcarErrorEnSpan(span, error, { esperado: Boolean(error?.esErrorDeDominio) });
        return next(error);
      } finally {
        span.setAttribute('taxii.result', suscripcion ? 'ok' : 'error');
        span.end();
      }

      res.writeHead(200, {
        'content-type': 'text/event-stream; charset=utf-8',
        'cache-control': 'no-store',
        connection: 'keep-alive',
        'x-accel-buffering': 'no',
      });
      registrarSseConexion(1);

      function enviar(tipo, datos, id) {
        if (res.writableEnded) {
          return;
        }
        if (id !== undefined) {
          res.write(`id: ${id}\n`);
        }
        res.write(`event: ${tipo}\n`);
        res.write(`data: ${JSON.stringify(datos)}\n\n`);
        registrarSseEvento(tipo);
      }

      // El snapshot lleva la posición actual del conductor junto al estado: es el único
      // punto donde la posición se recupera, porque los eventos `conductor_posicion` no se
      // reproducen al reconectar (ADR 8, decisión 5).
      enviar('snapshot', {
        ...suscripcion.viaje,
        posicionConductor: suscripcion.posicionConductor ?? null,
      });
      for (const evento of suscripcion.perdidos) {
        enviar(evento.tipo, evento.datos, evento.id);
      }

      // Comentario SSE periódico: mantiene viva la conexión a través de proxies.
      const latido = setInterval(() => {
        if (!res.writableEnded) {
          res.write(': latido\n\n');
        }
      }, LATIDO_MS);
      latido.unref?.();

      let cerrada = false;
      const cerrar = () => {
        if (cerrada) {
          return;
        }
        cerrada = true;
        clearInterval(latido);
        suscripcion.cancelar();
        registrarSseConexion(-1);
      };
      req.on('close', cerrar);
      res.on('close', cerrar);
      return undefined;
    });

  router.get('/:viajeId', participante,
    validar({ params: parametroViaje }),
    async (req, res) => {
      res.json(await casos.obtenerViaje({
        actor: req.usuario, viajeId: req.validado.params.viajeId,
      }));
    });

  return router;
}
