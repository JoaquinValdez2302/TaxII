/**
 * Puertos del módulo de identidad. El dominio sólo conoce estas operaciones; las
 * implementaciones concretas viven en src/infra.
 *
 * @typedef {Object} RepositorioUsuarios
 * @property {(emailNormalizado: string) => Promise<import('./Usuario.js').Usuario|null>} buscarPorEmailNormalizado
 * @property {(id: string) => Promise<import('./Usuario.js').Usuario|null>} buscarPorId
 * @property {(ids: string[]) => Promise<import('./Usuario.js').Usuario[]>} buscarPorIds
 *   Lectura en lote para que otros módulos compongan listados sin consultar este esquema.
 * @property {(filtros: {rol: string|null, estado: string|null, buscar: string|null, limite: number, desplazamiento: number}) => Promise<{usuarios: import('./Usuario.js').Usuario[], total: number}>} listarAdministracion
 *   Página y total del listado administrativo de cuentas. `buscar` ya llega normalizado
 *   (sin espacios sobrantes o `null`); los adaptadores tratan `%`, `_` y `\` como literales.
 * @property {(usuario: import('./Usuario.js').Usuario) => Promise<void>} guardar
 * @property {(id: string, hashContrasena: string, fecha: Date) => Promise<void>} actualizarHashContrasena
 * @property {(id: string, estado: string, fecha: Date) => Promise<void>} actualizarEstado
 *
 * @typedef {Object} Sesion
 * @property {string} id
 * @property {string} usuarioId
 * @property {string} hashRefresco
 * @property {Date} expiraEn
 * @property {Date} creadaEn
 * @property {Date|null} revocadaEn
 *
 * @typedef {Object} RepositorioSesiones
 * @property {(sesion: Sesion) => Promise<void>} crear
 * @property {(id: string, ahora: Date) => Promise<Sesion|null>} buscarActivaPorId
 * @property {(hashRefresco: string, ahora: Date) => Promise<Sesion|null>} buscarActivaPorHash
 * @property {(id: string, hashAnterior: string, hashNuevo: string, nuevaExpiracion: Date, ahora: Date) => Promise<Sesion|null>} rotar
 * @property {(id: string, fecha: Date) => Promise<void>} revocar
 * @property {(usuarioId: string, fecha: Date) => Promise<number>} revocarTodasDeUsuario
 *
 * @typedef {Object} TokenRecuperacion
 * @property {string} id
 * @property {string} usuarioId
 * @property {string} hashToken
 * @property {Date} expiraEn
 * @property {Date|null} usadoEn
 *
 * @typedef {Object} RepositorioRecuperacion
 * @property {(token: TokenRecuperacion) => Promise<void>} crear
 * @property {(hashToken: string) => Promise<TokenRecuperacion|null>} buscarPorHash
 * @property {(usuarioId: string, fecha: Date) => Promise<void>} invalidarPendientesDeUsuario
 * @property {(id: string, fecha: Date) => Promise<boolean>} consumir
 *
 * @typedef {Object} HasherContrasenas
 * @property {(contrasena: string) => Promise<string>} hashear
 * @property {(contrasena: string, hash: string) => Promise<boolean>} verificar
 *
 * @typedef {Object} ServicioTokens
 * @property {(datos: {usuarioId: string, rol: string, sesionId: string}) => Promise<string>} firmarAcceso
 * @property {(token: string) => Promise<{usuarioId: string, rol: string, sesionId: string}>} verificarAcceso
 * @property {() => string} generarTokenOpaco
 * @property {(token: string) => string} hashToken
 *
 * @typedef {Object} Reloj
 * @property {() => Date} ahora
 *
 * @typedef {Object} NotificadorRecuperacion
 * @property {(datos: {email: string, token: string}) => Promise<void>} enviar
 */

export {};
