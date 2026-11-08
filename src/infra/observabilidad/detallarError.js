/**
 * Arma un texto legible para un error que va a imprimirse en consola.
 *
 * Existe porque `error.message` solo no alcanza en los casos que más importan. Al conectar a
 * `localhost`, Node resuelve `::1` y `127.0.0.1` y prueba ambas: si las dos fallan, agrupa los
 * fallos en un `AggregateError` cuyo `message` es la cadena vacía y cuyas causas reales viven
 * en `errors`. El resultado era que los scripts de preparación imprimían "Error durante la
 * preparación:" y nada más, justo cuando la base no estaba levantada, que es el error más
 * frecuente de todos.
 *
 * Los errores de `pg` tampoco traen el motivo en el mensaje: el `ECONNREFUSED` o el
 * `28P01` de contraseña incorrecta están en `code`.
 *
 * Recorre `errors` y `cause` en profundidad, con un tope de anidamiento por si un `cause`
 * apunta a un ancestro.
 */
export function detallarError(error, profundidad = 0) {
  if (error === null || error === undefined || profundidad > 4) {
    return '';
  }

  if (typeof error !== 'object') {
    return String(error);
  }

  const partes = [];

  const mensaje = typeof error.message === 'string' ? error.message.trim() : '';
  if (mensaje) {
    partes.push(mensaje);
  }

  if (error.code) {
    partes.push(`código ${error.code}`);
  }

  // `AggregateError.errors`, y cualquier error que agrupe otros con la misma convención.
  if (Array.isArray(error.errors)) {
    for (const interno of error.errors) {
      const detalle = detallarError(interno, profundidad + 1);
      if (detalle) {
        partes.push(detalle);
      }
    }
  }

  if (error.cause) {
    const detalle = detallarError(error.cause, profundidad + 1);
    if (detalle) {
      partes.push(`causa: ${detalle}`);
    }
  }

  if (partes.length === 0) {
    // Último recurso: el nombre de la clase dice más que una línea vacía.
    return error.name ? `${error.name} sin detalle` : 'error sin detalle';
  }

  return partes.join(' · ');
}
