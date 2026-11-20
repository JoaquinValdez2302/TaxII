import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { crearListarUsuariosAdministracion } from '../../../src/dominio/identidad/casos-uso/usuarios.js';
import { crearRepositorioUsuariosMemoria } from '../../../src/infra/memoria/identidad/repositorioUsuariosMemoria.js';
import { Usuario } from '../../../src/dominio/identidad/Usuario.js';

const ADMIN = Object.freeze({ id: 'admin-de-prueba', rol: 'administrador' });
const CAMPOS_ADMINISTRACION = [
  'actualizadoEn', 'creadoEn', 'email', 'estado', 'id', 'nombre', 'rol',
];

function crearContexto() {
  const repositorioUsuarios = crearRepositorioUsuariosMemoria();
  return {
    repositorioUsuarios,
    listarUsuariosAdministracion: crearListarUsuariosAdministracion({ repositorioUsuarios }),
  };
}

async function sembrar(repositorioUsuarios, {
  id = randomUUID(),
  email,
  nombre,
  rol = 'pasajero',
  estado = 'activo',
  creadoEn = new Date('2026-01-01T10:00:00.000Z'),
  actualizadoEn = creadoEn,
}) {
  const usuario = new Usuario({
    id,
    email,
    nombre,
    rol,
    hashContrasena: 'hash-secreto',
    estado,
    creadoEn,
    actualizadoEn,
  });
  await repositorioUsuarios.guardar(usuario);
  return usuario;
}

test('el listado administrativo exige administrador y no proyecta el hash', async () => {
  const contexto = crearContexto();
  const usuario = await sembrar(contexto.repositorioUsuarios, {
    email: 'pasajero1@taxii.test',
    nombre: 'Pasajero Uno',
    creadoEn: new Date('2026-01-01T10:00:00.000Z'),
    actualizadoEn: new Date('2026-01-02T11:00:00.000Z'),
  });

  for (const rol of ['pasajero', 'chofer', 'operador']) {
    await assert.rejects(
      contexto.listarUsuariosAdministracion({ actor: { id: 'otro', rol } }),
      (error) => error.codigo === 'SOLO_ADMINISTRADOR' && error.estadoHttp === 403,
    );
  }

  const resultado = await contexto.listarUsuariosAdministracion({ actor: ADMIN });
  assert.equal(resultado.total, 1);
  assert.equal(resultado.siguienteCursor, null);
  assert.equal(resultado.usuarios.length, 1);

  const [publico] = resultado.usuarios;
  assert.deepEqual(Object.keys(publico).sort(), CAMPOS_ADMINISTRACION);
  assert.equal(publico.id, usuario.id);
  assert.equal(publico.email, 'pasajero1@taxii.test');
  assert.equal(publico.nombre, 'Pasajero Uno');
  assert.equal(publico.rol, 'pasajero');
  assert.equal(publico.estado, 'activo');
  assert.deepEqual(publico.creadoEn, new Date('2026-01-01T10:00:00.000Z'));
  assert.deepEqual(publico.actualizadoEn, new Date('2026-01-02T11:00:00.000Z'));

  const serializado = JSON.stringify(resultado);
  assert.equal(serializado.includes('hashContrasena'), false);
  assert.equal(serializado.includes('hash-secreto'), false);

  // La vista pública existente se conserva sin `actualizadoEn`.
  assert.equal(usuario.aPublico().actualizadoEn, undefined);
});

test('filtros por rol y estado, búsqueda sin distinguir mayúsculas y comodines literales', async () => {
  const contexto = crearContexto();
  await sembrar(contexto.repositorioUsuarios, {
    email: 'pasajero1@taxii.test', nombre: 'Pasajero Uno',
  });
  await sembrar(contexto.repositorioUsuarios, {
    email: 'chofer1@taxii.test', nombre: 'Chofer Uno', rol: 'chofer',
  });
  await sembrar(contexto.repositorioUsuarios, {
    email: 'operador1@taxii.test', nombre: 'Operador Uno', rol: 'operador', estado: 'bloqueado',
  });
  await sembrar(contexto.repositorioUsuarios, {
    email: 'porcentaje%literal@taxii.test', nombre: 'Cien%Real',
  });
  await sembrar(contexto.repositorioUsuarios, {
    email: 'guion_bajo@taxii.test', nombre: 'Guion_Bajo',
  });
  await sembrar(contexto.repositorioUsuarios, {
    email: 'barra\\literal@taxii.test', nombre: 'Barra\\Literal',
  });

  const pasajeros = await contexto.listarUsuariosAdministracion({
    actor: ADMIN, rol: 'pasajero',
  });
  assert.equal(pasajeros.total, 4);

  const bloqueados = await contexto.listarUsuariosAdministracion({
    actor: ADMIN, estado: 'bloqueado',
  });
  assert.equal(bloqueados.total, 1);
  assert.equal(bloqueados.usuarios[0].rol, 'operador');

  const combinados = await contexto.listarUsuariosAdministracion({
    actor: ADMIN, rol: 'chofer', estado: 'activo',
  });
  assert.equal(combinados.total, 1);
  assert.equal(combinados.usuarios[0].email, 'chofer1@taxii.test');

  const porEmailSinMayusculas = await contexto.listarUsuariosAdministracion({
    actor: ADMIN, buscar: 'PASAJERO1@TAXII.TEST',
  });
  assert.equal(porEmailSinMayusculas.total, 1);
  assert.equal(porEmailSinMayusculas.usuarios[0].nombre, 'Pasajero Uno');

  const porNombreSinMayusculas = await contexto.listarUsuariosAdministracion({
    actor: ADMIN, buscar: 'gUiOn_bAjO',
  });
  assert.equal(porNombreSinMayusculas.total, 1);
  assert.equal(porNombreSinMayusculas.usuarios[0].email, 'guion_bajo@taxii.test');

  // `%` es literal: no debe comportarse como "todo".
  const porcentaje = await contexto.listarUsuariosAdministracion({
    actor: ADMIN, buscar: '%',
  });
  assert.equal(porcentaje.total, 1);
  assert.equal(porcentaje.usuarios[0].nombre, 'Cien%Real');

  // `_` es literal y no reemplaza a un carácter arbitrario.
  const guionBajo = await contexto.listarUsuariosAdministracion({
    actor: ADMIN, buscar: '_',
  });
  assert.equal(guionBajo.total, 1);
  assert.equal(guionBajo.usuarios[0].nombre, 'Guion_Bajo');

  // La barra invertida también se busca literalmente, no como escape del usuario.
  const barra = await contexto.listarUsuariosAdministracion({
    actor: ADMIN, buscar: '\\',
  });
  assert.equal(barra.total, 1);
  assert.equal(barra.usuarios[0].nombre, 'Barra\\Literal');

  const vacia = await contexto.listarUsuariosAdministracion({
    actor: ADMIN, buscar: '   ',
  });
  assert.equal(vacia.total, 6);

  const inexistente = await contexto.listarUsuariosAdministracion({
    actor: ADMIN, buscar: 'no-existe-en-ninguna-cuenta',
  });
  assert.equal(inexistente.total, 0);
  assert.deepEqual(inexistente.usuarios, []);
  assert.equal(inexistente.siguienteCursor, null);
});

test('ordena por creadoEn DESC con id DESC y pagina por desplazamiento', async () => {
  const contexto = crearContexto();
  const idA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const idB = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  const idC = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
  const idD = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';

  await sembrar(contexto.repositorioUsuarios, {
    id: idA, email: 'a@taxii.test', nombre: 'A',
    creadoEn: new Date('2026-01-02T10:00:00.000Z'),
  });
  await sembrar(contexto.repositorioUsuarios, {
    id: idB, email: 'b@taxii.test', nombre: 'B',
    creadoEn: new Date('2026-01-02T10:00:00.000Z'),
  });
  await sembrar(contexto.repositorioUsuarios, {
    id: idC, email: 'c@taxii.test', nombre: 'C',
    creadoEn: new Date('2026-01-03T10:00:00.000Z'),
  });
  await sembrar(contexto.repositorioUsuarios, {
    id: idD, email: 'd@taxii.test', nombre: 'D',
    creadoEn: new Date('2026-01-01T10:00:00.000Z'),
  });

  const primeraPagina = await contexto.listarUsuariosAdministracion({
    actor: ADMIN, limite: 2,
  });
  assert.equal(primeraPagina.total, 4);
  assert.deepEqual(
    primeraPagina.usuarios.map((usuario) => usuario.id),
    [idC, idB],
  );
  assert.equal(primeraPagina.siguienteCursor, '2');

  const segundaPagina = await contexto.listarUsuariosAdministracion({
    actor: ADMIN, limite: 2, cursor: primeraPagina.siguienteCursor,
  });
  assert.deepEqual(
    segundaPagina.usuarios.map((usuario) => usuario.id),
    [idA, idD],
  );
  assert.equal(segundaPagina.total, 4);
  assert.equal(segundaPagina.siguienteCursor, null);

  const fueraDeRango = await contexto.listarUsuariosAdministracion({
    actor: ADMIN, limite: 2, cursor: '20',
  });
  assert.deepEqual(fueraDeRango.usuarios, []);
  assert.equal(fueraDeRango.siguienteCursor, null);
  assert.equal(fueraDeRango.total, 4);

  const paginaCompleta = await contexto.listarUsuariosAdministracion({ actor: ADMIN });
  assert.deepEqual(
    paginaCompleta.usuarios.map((usuario) => usuario.id),
    [idC, idB, idA, idD],
  );
  assert.equal(paginaCompleta.siguienteCursor, null);
});

test('rechaza cursores, límites y filtros inválidos en el dominio', async () => {
  const contexto = crearContexto();

  for (const cursor of ['abc', '-1', '', '1.5', '99999999999999999999']) {
    await assert.rejects(
      contexto.listarUsuariosAdministracion({ actor: ADMIN, cursor }),
      (error) => error.codigo === 'CURSOR_INVALIDO' && error.estadoHttp === 400,
    );
  }

  for (const limite of [0, -1, 101]) {
    await assert.rejects(
      contexto.listarUsuariosAdministracion({ actor: ADMIN, limite }),
      (error) => error.codigo === 'LIMITE_INVALIDO' && error.estadoHttp === 400,
    );
  }

  for (const rol of ['superadmin', '', 'PASAJERO']) {
    await assert.rejects(
      contexto.listarUsuariosAdministracion({ actor: ADMIN, rol }),
      (error) => error.codigo === 'DATOS_INVALIDOS' && error.estadoHttp === 400,
    );
  }

  for (const estado of ['inactivo', '', 'ACTIVO']) {
    await assert.rejects(
      contexto.listarUsuariosAdministracion({ actor: ADMIN, estado }),
      (error) => error.codigo === 'DATOS_INVALIDOS' && error.estadoHttp === 400,
    );
  }
});
