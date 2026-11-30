import { Router } from 'express';
import { autorizar } from '../middlewares/autorizar.js';
import { validar } from '../middlewares/validar.js';
import {
  esquemaCercanos, esquemaConteoCercanos, esquemaEta, esquemaGeocodificacion,
  esquemaRegistroPosicion, parametroConductor,
} from './esquemasUbicacion.js';

export function crearRutasUbicacion({ casos, autenticar }) {
  const router = Router();
  const chofer = [autenticar, autorizar('chofer')];
  const personal = [autenticar, autorizar('operador', 'administrador')];
  const pasajeroOPersonal = [autenticar, autorizar('pasajero', 'operador', 'administrador')];

  router.put('/conductores/me', ...chofer, validar({ body: esquemaRegistroPosicion }),
    async (req, res) => {
      res.json(await casos.registrarPosicion({
        actor: req.usuario,
        datos: req.validado.body,
      }));
    });

  router.get('/conductores/me', ...chofer, async (req, res) => {
    res.json(await casos.obtenerPosicionVigente({
      actor: req.usuario,
      usuarioId: req.usuario.id,
    }));
  });

  router.get('/conductores/:usuarioId', ...personal, validar({ params: parametroConductor }),
    async (req, res) => {
      res.json(await casos.obtenerPosicionVigente({
        actor: req.usuario,
        usuarioId: req.validado.params.usuarioId,
      }));
    });

  router.get('/cercanos', ...personal, validar({ query: esquemaCercanos }),
    async (req, res) => {
      res.json(await casos.buscarCercanos({
        origen: { latitud: req.validado.query.latitud, longitud: req.validado.query.longitud },
        radio: req.validado.query.radio,
        tipoVehiculo: req.validado.query.tipoVehiculo,
        plazas: req.validado.query.plazas,
        accesible: req.validado.query.accesible,
      }));
    });

  /**
   * Cuántos conductores hay cerca de un punto, para mostrárselo al pasajero mientras elige el
   * origen. Es la única parte de la búsqueda que no exige ser personal, y por eso devuelve un
   * número y nada más: `/cercanos` sigue siendo de operación porque expone una fila por
   * conductor, y `/conductores/{usuarioId}` sigue siendo de operación porque expone una
   * posición concreta.
   */
  router.get('/cercanos/conteo', ...pasajeroOPersonal, validar({ query: esquemaConteoCercanos }),
    async (req, res) => {
      res.json(await casos.contarCercanos({
        origen: { latitud: req.validado.query.latitud, longitud: req.validado.query.longitud },
        tipoVehiculo: req.validado.query.tipoVehiculo,
        plazas: req.validado.query.plazas,
        accesible: req.validado.query.accesible,
      }));
    });

  router.get('/eta', autenticar, validar({ query: esquemaEta }),
    async (req, res) => {
      res.json(await casos.estimarEta({
        origen: {
          latitud: req.validado.query.origenLatitud,
          longitud: req.validado.query.origenLongitud,
        },
        destino: {
          latitud: req.validado.query.destinoLatitud,
          longitud: req.validado.query.destinoLongitud,
        },
      }));
    });

  router.post('/geocodificar', autenticar, validar({ body: esquemaGeocodificacion }),
    async (req, res) => {
      res.json(await casos.geocodificar({ direccion: req.validado.body.direccion }));
    });

  return router;
}
