import bcrypt from 'bcryptjs';

export function crearHasherBcrypt(costo) {
  return {
    hashear: (contrasena) => bcrypt.hash(contrasena, costo),
    verificar: (contrasena, hash) => bcrypt.compare(contrasena, hash),
  };
}
