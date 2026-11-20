import { Router } from 'express';
import { autorizar } from '../middlewares/autorizar.js';
import { validar } from '../middlewares/validar.js';
import {
  esquemaPerfilConductor, esquemaVehiculo, esquemaActualizarVehiculo,
  esquemaDocumento, esquemaHabilitacion, esquemaDisponibilidad,
  esquemaCalificacionCliente, parametroConductor, parametroVehiculo, parametroDocumentoVehiculo,
  esquemaListarHistorialConductor,
} from './esquemasConductores.js';

export function crearRutasConductores({ casos, autenticar, ejecutarIdempotente }) {
  const router = Router();
  const conductor = [autenticar, autorizar('chofer')];
  const personal = [autenticar, autorizar('chofer', 'operador', 'administrador')];
  const administrador = [autenticar, autorizar('administrador')];

  function mutar(alcance, estadoHttp, ejecutar) {
    return async (req, res) => {
      await ejecutarIdempotente(req, res, {
        alcance: `${alcance}:${req.usuario.id}:${req.params.vehiculoId ?? req.params.usuarioId ?? ''}:${req.params.tipo ?? ''}`,
        operacion: async () => ({
          estadoHttp,
          cuerpo: await ejecutar(req),
        }),
      });
    };
  }

  router.get('/me', ...conductor, async (req, res) => {
    res.json(await casos.obtenerPerfil({ actor: req.usuario }));
  });
  router.put('/me', ...conductor, validar({ body: esquemaPerfilConductor }),
    mutar('conductores.perfil', 200, (req) => casos.crearOActualizarPerfil({
      actor: req.usuario, datos: req.validado.body,
    })));

  router.get('/me/vehiculos', ...conductor, async (req, res) => {
    res.json(await casos.listarVehiculos({ actor: req.usuario }));
  });
  router.post('/me/vehiculos', ...conductor, validar({ body: esquemaVehiculo }),
    mutar('conductores.vehiculo.crear', 201, (req) => casos.crearVehiculo({
      actor: req.usuario, datos: req.validado.body,
    })));
  router.patch('/me/vehiculos/:vehiculoId', ...conductor,
    validar({ params: parametroVehiculo, body: esquemaActualizarVehiculo }),
    mutar('conductores.vehiculo.actualizar', 200, (req) => casos.actualizarVehiculo({
      actor: req.usuario, vehiculoId: req.validado.params.vehiculoId, datos: req.validado.body,
    })));

  router.get('/me/documentos', ...conductor, async (req, res) => {
    res.json(await casos.listarDocumentos({ actor: req.usuario }));
  });
  router.put('/me/documentos/licencia', ...conductor, validar({ body: esquemaDocumento }),
    mutar('conductores.documento.licencia', 200, (req) => casos.actualizarDocumento({
      actor: req.usuario, tipo: 'licencia', datos: req.validado.body,
    })));
  router.put('/me/vehiculos/:vehiculoId/documentos/:tipo', ...conductor,
    validar({ params: parametroDocumentoVehiculo, body: esquemaDocumento }),
    mutar('conductores.documento.vehiculo', 200, (req) => casos.actualizarDocumento({
      actor: req.usuario, tipo: req.validado.params.tipo,
      vehiculoId: req.validado.params.vehiculoId, datos: req.validado.body,
    })));

  router.put('/me/disponibilidad', ...conductor, validar({ body: esquemaDisponibilidad }),
    mutar('conductores.disponibilidad', 200, (req) => casos.establecerDisponibilidad({
      actor: req.usuario, datos: req.validado.body,
    })));

  router.get('/me/revisiones', ...conductor, async (req, res) => {
    res.json(await casos.listarRevisiones({ actor: req.usuario }));
  });
  // Debe declararse antes de `/:usuarioId` para que el parámetro no se trague `me`.
  // Es una lectura sin efectos externos: no exige `Idempotency-Key`.
  router.get('/me/viajes', ...conductor,
    validar({ query: esquemaListarHistorialConductor }),
    async (req, res) => {
      res.json(await casos.listarHistorialViajes({
        actor: req.usuario,
        ...req.validado.query,
      }));
    });
  router.get('/me/calificaciones', ...conductor, async (req, res) => {
    res.json(await casos.listarCalificaciones({ actor: req.usuario }));
  });
  router.post('/me/calificaciones', ...conductor,
    validar({ body: esquemaCalificacionCliente }),
    mutar('conductores.calificacion', 201, (req) => casos.calificarCliente({
      actor: req.usuario, datos: req.validado.body,
    })));

  router.patch('/vehiculos/:vehiculoId/habilitacion', ...administrador,
    validar({ params: parametroVehiculo, body: esquemaHabilitacion }),
    mutar('conductores.habilitacion.vehiculo', 200, (req) => casos.revisarVehiculo({
      actor: req.usuario, vehiculoId: req.validado.params.vehiculoId,
      estado: req.validado.body.estado, motivo: req.validado.body.motivo,
    })));
  router.patch('/:usuarioId/habilitacion', ...administrador,
    validar({ params: parametroConductor, body: esquemaHabilitacion }),
    mutar('conductores.habilitacion.perfil', 200, (req) => casos.revisarConductor({
      actor: req.usuario, usuarioId: req.validado.params.usuarioId,
      estado: req.validado.body.estado, motivo: req.validado.body.motivo,
    })));

  router.get('/:usuarioId/vehiculos', ...personal, validar({ params: parametroConductor }),
    async (req, res) => res.json(await casos.listarVehiculos({
      actor: req.usuario, usuarioId: req.validado.params.usuarioId,
    })));
  router.get('/:usuarioId/documentos', ...personal, validar({ params: parametroConductor }),
    async (req, res) => res.json(await casos.listarDocumentos({
      actor: req.usuario, usuarioId: req.validado.params.usuarioId,
    })));
  router.get('/:usuarioId/revisiones', ...personal, validar({ params: parametroConductor }),
    async (req, res) => res.json(await casos.listarRevisiones({
      actor: req.usuario, usuarioId: req.validado.params.usuarioId,
    })));
  router.get('/:usuarioId', ...personal, validar({ params: parametroConductor }),
    async (req, res) => res.json(await casos.obtenerPerfil({
      actor: req.usuario, usuarioId: req.validado.params.usuarioId,
    })));

  return router;
}
