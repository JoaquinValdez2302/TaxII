import { cargarEntorno } from './config/entorno.js';
import { crearAutenticar } from './infra/http/middlewares/autenticar.js';
import { crearLimitadorTasa } from './infra/http/middlewares/limitadorTasa.js';
import { crearApp } from './infra/http/app.js';
import { crearPool } from './infra/db/pool.js';
import { crearRepositorioUsuariosPg } from './infra/db/identidad/repositorioUsuariosPg.js';
import { crearRepositorioSesionesPg } from './infra/db/identidad/repositorioSesionesPg.js';
import { crearRepositorioRecuperacionPg } from './infra/db/identidad/repositorioRecuperacionPg.js';
import { crearRepositorioIdempotenciaPg } from './infra/db/idempotencia/repositorioIdempotenciaPg.js';
import { crearRepositorioUsuariosMemoria } from './infra/memoria/identidad/repositorioUsuariosMemoria.js';
import { crearRepositorioSesionesMemoria } from './infra/memoria/identidad/repositorioSesionesMemoria.js';
import { crearRepositorioRecuperacionMemoria } from './infra/memoria/identidad/repositorioRecuperacionMemoria.js';
import { crearRepositorioIdempotenciaMemoria } from './infra/memoria/idempotencia/repositorioIdempotenciaMemoria.js';
import { crearNotificadorLog, crearNotificadorMemoria } from './infra/memoria/notificadorMemoria.js';
import { relojSistema } from './infra/relojSistema.js';
import { crearHasherBcrypt } from './infra/seguridad/hasherBcrypt.js';
import { crearServicioTokens } from './infra/seguridad/tokensJose.js';
import { crearServicioIdempotencia } from './dominio/idempotencia/servicio.js';
import { crearEjecutorIdempotente } from './infra/http/idempotencia.js';
import { crearRegistrarUsuario } from './dominio/identidad/casos-uso/registrarUsuario.js';
import { crearAutenticar as crearCasoAutenticar } from './dominio/identidad/casos-uso/autenticar.js';
import {
  crearCerrarSesion,
  crearRenovarSesion,
  crearRevocarSesiones,
} from './dominio/identidad/casos-uso/sesiones.js';
import {
  crearCambiarEstadoUsuario,
  crearObtenerUsuario,
} from './dominio/identidad/casos-uso/usuarios.js';
import {
  crearConfirmarRecuperacion,
  crearSolicitarRecuperacion,
} from './dominio/identidad/casos-uso/recuperacion.js';

export function crearRepositoriosMemoria() {
  return {
    usuarios: crearRepositorioUsuariosMemoria(),
    sesiones: crearRepositorioSesionesMemoria(),
    recuperacion: crearRepositorioRecuperacionMemoria(),
    idempotencia: crearRepositorioIdempotenciaMemoria(),
  };
}

export function crearRepositoriosPg(pool) {
  return {
    usuarios: crearRepositorioUsuariosPg(pool),
    sesiones: crearRepositorioSesionesPg(pool),
    recuperacion: crearRepositorioRecuperacionPg(pool),
    idempotencia: crearRepositorioIdempotenciaPg(pool),
  };
}

export async function crearAplicacion({
  entorno = cargarEntorno(),
  dependencias = {},
} = {}) {
  let pool = dependencias.pool ?? null;

  if (!dependencias.repositorios && entorno.PERSISTENCIA === 'postgres' && !pool) {
    pool = crearPool(entorno);
  }

  const repositorios =
    dependencias.repositorios ??
    (entorno.PERSISTENCIA === 'postgres'
      ? crearRepositoriosPg(pool)
      : crearRepositoriosMemoria());

  const hasher = dependencias.hasher ?? crearHasherBcrypt(entorno.BCRYPT_COSTO);
  const servicioTokens =
    dependencias.servicioTokens ??
    crearServicioTokens({
      secreto: entorno.JWT_SECRET,
      emisor: entorno.JWT_EMISOR,
      audiencia: entorno.JWT_AUDIENCIA,
      ttlAccesoSegundos: entorno.JWT_TTL_ACCESO_SEGUNDOS,
    });

  const notificador =
    dependencias.notificador ??
    (entorno.NODE_ENV === 'test' ? crearNotificadorMemoria() : crearNotificadorLog());

  const ttlAccesoMs = entorno.JWT_TTL_ACCESO_SEGUNDOS * 1000;
  const ttlRefrescoMs = entorno.JWT_TTL_REFRESCO_SEGUNDOS * 1000;

  const servicioIdempotencia = crearServicioIdempotencia({
    repositorio: repositorios.idempotencia,
    reloj: relojSistema,
    ttlMs: entorno.IDEMPOTENCIA_TTL_MS,
  });
  const ejecutarIdempotente = crearEjecutorIdempotente({ servicioIdempotencia });

  const casos = {
    registrarUsuario: crearRegistrarUsuario({
      repositorioUsuarios: repositorios.usuarios,
      hasher,
      reloj: relojSistema,
    }),
    autenticar: crearCasoAutenticar({
      repositorioUsuarios: repositorios.usuarios,
      repositorioSesiones: repositorios.sesiones,
      hasher,
      servicioTokens,
      reloj: relojSistema,
      ttlAccesoMs,
      ttlRefrescoMs,
    }),
    renovarSesion: crearRenovarSesion({
      repositorioUsuarios: repositorios.usuarios,
      repositorioSesiones: repositorios.sesiones,
      servicioTokens,
      reloj: relojSistema,
      ttlAccesoMs,
      ttlRefrescoMs,
    }),
    cerrarSesion: crearCerrarSesion({
      repositorioSesiones: repositorios.sesiones,
      reloj: relojSistema,
    }),
    revocarSesiones: crearRevocarSesiones({
      repositorioUsuarios: repositorios.usuarios,
      repositorioSesiones: repositorios.sesiones,
      reloj: relojSistema,
    }),
    obtenerUsuario: crearObtenerUsuario({
      repositorioUsuarios: repositorios.usuarios,
    }),
    cambiarEstadoUsuario: crearCambiarEstadoUsuario({
      repositorioUsuarios: repositorios.usuarios,
      repositorioSesiones: repositorios.sesiones,
      reloj: relojSistema,
    }),
    solicitarRecuperacion: crearSolicitarRecuperacion({
      repositorioUsuarios: repositorios.usuarios,
      repositorioRecuperacion: repositorios.recuperacion,
      servicioTokens,
      notificador,
      reloj: relojSistema,
      ttlRecuperacionMs: entorno.RECUPERACION_TTL_MS,
    }),
    confirmarRecuperacion: crearConfirmarRecuperacion({
      repositorioUsuarios: repositorios.usuarios,
      repositorioRecuperacion: repositorios.recuperacion,
      repositorioSesiones: repositorios.sesiones,
      hasher,
      servicioTokens,
      reloj: relojSistema,
    }),
  };

  const autenticar = crearAutenticar({
    servicioTokens,
    repositorioSesiones: repositorios.sesiones,
    repositorioUsuarios: repositorios.usuarios,
    reloj: relojSistema,
  });

  const limitadorLogin = crearLimitadorTasa({
    maximo: entorno.RATE_LIMIT_LOGIN_MAX,
    ventanaMs: entorno.RATE_LIMIT_LOGIN_VENTANA_MS,
  });

  const verificarListo = async () => {
    if (!pool) {
      return true;
    }
    const { rows } = await pool.query(
      "SELECT to_regclass('identidad.usuarios') AS tabla",
    );
    return Boolean(rows[0]?.tabla);
  };

  const app = crearApp({
    entorno,
    casos,
    autenticar,
    limitadorLogin,
    ejecutarIdempotente,
    verificarListo,
  });

  return {
    app,
    casos,
    repositorios,
    notificador,
    servicioTokens,
    hasher,
    verificarListo,
    cerrar: async () => {
      if (pool && !dependencias.pool) {
        await pool.end();
      }
    },
  };
}
