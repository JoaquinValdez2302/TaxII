import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import { ErrorDeAutorizacion } from '../../dominio/errores.js';
import { manejarErrores, respuestaError } from './middlewares/errores.js';
import { requestId } from './middlewares/requestId.js';
import { crearRutasClientes } from './rutas/clientes.js';
import { crearRutasConductores } from './rutas/conductores.js';
import { crearRutasAdministracion } from './rutas/admin.js';
import { crearRutasAdministracionTarifas } from './rutas/adminTarifas.js';
import { crearRutasDespacho } from './rutas/despacho.js';
import { crearRutasDocumentos } from './rutas/documentos.js';
import { crearRutasIdentidad } from './rutas/identidad.js';
import { crearRutasNotificaciones } from './rutas/notificaciones.js';
import { crearRutasOperador } from './rutas/operador.js';
import { crearRutasSalud } from './rutas/salud.js';
import { crearRutasTarifas } from './rutas/tarifas.js';
import { crearRutasTickets } from './rutas/tickets.js';
import { crearRutasUbicacion } from './rutas/ubicacion.js';
import { crearRutasViajes } from './rutas/viajes.js';

export function crearApp({
  entorno,
  casos,
  casosClientes,
  casosConductores,
  casosUbicacion,
  casosDespacho,
  casosViajes,
  casosTarifas,
  casosNotificaciones,
  autenticar,
  limitadorLogin,
  ejecutarIdempotente,
  verificarListo,
}) {
  const app = express();

  app.disable('x-powered-by');
  if (entorno.CONFIAR_EN_PROXY) {
    app.set('trust proxy', 1);
  }

  app.use(requestId);
  app.use(helmet());
  app.use(crearControlDeOrigenes(entorno.CORS_ORIGENES));
  app.use(
    cors({
      origin: (origen, callback) => {
        if (!origen || entorno.CORS_ORIGENES.includes(origen)) {
          return callback(null, true);
        }
        return callback(null, false);
      },
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: [
        'Authorization',
        'Content-Type',
        'Idempotency-Key',
        'X-Request-Id',
      ],
      exposedHeaders: [
        'x-request-id',
        'idempotent-replayed',
        'retry-after',
        'x-ratelimit-limit',
        'x-ratelimit-remaining',
        'x-ratelimit-reset',
      ],
      optionsSuccessStatus: 204,
    }),
  );
  app.use(express.json({ limit: '100kb', strict: true }));
  app.use('/auth', (_req, res, next) => {
    res.setHeader('cache-control', 'no-store');
    next();
  });

  app.use(
    crearRutasSalud({
      verificarListo,
      autenticar,
    }),
  );

  app.use(
    '/auth',
    crearRutasIdentidad({
      casos,
      autenticar,
      limitadorLogin,
      ejecutarIdempotente,
    }),
  );

  app.use(
    '/clientes',
    crearRutasClientes({
      casos: casosClientes,
      autenticar,
      ejecutarIdempotente,
    }),
  );

  app.use(
    '/conductores',
    crearRutasConductores({
      casos: casosConductores,
      autenticar,
      ejecutarIdempotente,
    }),
  );

  app.use(
    '/admin',
    crearRutasAdministracion({
      casosIdentidad: casos,
      casosConductores,
      autenticar,
      ejecutarIdempotente,
    }),
  );

  app.use(
    '/admin',
    crearRutasAdministracionTarifas({
      casos: casosTarifas,
      autenticar,
      ejecutarIdempotente,
    }),
  );

  app.use(
    '/operador',
    crearRutasOperador({
      casosViajes,
      casosDespacho,
      autenticar,
    }),
  );

  app.use(
    '/ubicaciones',
    crearRutasUbicacion({
      casos: casosUbicacion,
      autenticar,
    }),
  );

  app.use(
    '/despacho',
    crearRutasDespacho({
      casos: casosDespacho,
      autenticar,
      ejecutarIdempotente,
    }),
  );

  app.use(
    '/viajes',
    crearRutasViajes({
      casos: casosViajes,
      autenticar,
      ejecutarIdempotente,
    }),
  );

  app.use(
    '/tarifas',
    crearRutasTarifas({
      casos: casosTarifas,
      autenticar,
      ejecutarIdempotente,
    }),
  );

  app.use(
    '/notificaciones',
    crearRutasNotificaciones({
      casos: casosNotificaciones,
      autenticar,
      ejecutarIdempotente,
    }),
  );

  app.use(
    '/documentos',
    crearRutasDocumentos({
      casos: casosNotificaciones,
      autenticar,
      ejecutarIdempotente,
    }),
  );

  app.use(
    '/tickets',
    crearRutasTickets({
      casos: casosNotificaciones,
      autenticar,
      ejecutarIdempotente,
    }),
  );

  app.use((req, res) => {
    return respuestaError(
      res,
      404,
      'RUTA_NO_ENCONTRADA',
      'La ruta solicitada no existe.',
    );
  });

  app.use(manejarErrores);

  return app;
}

function crearControlDeOrigenes(origenesPermitidos) {
  return (req, _res, next) => {
    const origen = req.get('origin');

    if (origen && !origenesPermitidos.includes(origen)) {
      return next(
        new ErrorDeAutorizacion(
          'ORIGEN_NO_PERMITIDO',
          'El origen de la petición no está permitido.',
        ),
      );
    }

    next();
  };
}
