/**
 * Repositorio del outbox en memoria, con la misma interfaz que el adaptador PostgreSQL
 * (`crearRepositorioOutboxPg`). La atomicidad de Node (un solo hilo) alcanza para las
 * secciones críticas, pero el reclamo además marca las filas `enVuelo`: como la publicación
 * es asíncrona, entre el reclamo y la marca (`marcarPublicada`/`registrarFallo`) otro relay
 * podría reclamar la misma fila; el conjunto `enVuelo` emula que el bloqueo se mantiene hasta
 * la marca, de modo que dos relays sobre el mismo repositorio nunca publican dos veces. La
 * garantía real del motor (`FOR UPDATE SKIP LOCKED`) se prueba en
 * `tests/integracion/outbox-pg.test.js`.
 *
 * `listar()` y `vaciar()` son ayudas para las pruebas: devuelven todas las filas en orden de
 * inserción y las eliminan, respectivamente.
 */
export function crearRepositorioOutboxMemoria() {
  const filas = [];
  const enVuelo = new Set();

  const compararPorCreacion = (a, b) => {
    const creadoA = new Date(a.creadoEn).getTime();
    const creadoB = new Date(b.creadoEn).getTime();
    if (creadoA !== creadoB) return creadoA - creadoB;
    return a.id < b.id ? -1 : (a.id > b.id ? 1 : 0);
  };

  return {
    async guardar({
      id, tipo, agregadoId, datos = {}, requestId = null, traceparent = null, creadoEn,
    }) {
      // El viaje por JSON iguala la serialización de `jsonb` del adaptador PostgreSQL: las
      // fechas quedan como cadenas ISO y los valores `undefined` desaparecen.
      filas.push({
        id,
        tipo,
        agregadoId,
        datos: JSON.parse(JSON.stringify(datos ?? {})),
        requestId,
        traceparent,
        creadoEn,
        publicadoEn: null,
        intentos: 0,
        proximoIntentoEn: creadoEn,
        error: null,
      });
    },

    async reclamarPendientes({ lote, ahora }) {
      const instante = new Date(ahora).getTime();
      const pendientes = filas
        .filter((fila) => fila.publicadoEn === null &&
          !enVuelo.has(fila.id) &&
          new Date(fila.proximoIntentoEn).getTime() <= instante)
        .sort(compararPorCreacion)
        .slice(0, lote);

      for (const fila of pendientes) {
        enVuelo.add(fila.id);
      }

      return pendientes.map((fila) => ({
        eventoId: fila.id,
        tipo: fila.tipo,
        agregadoId: fila.agregadoId,
        datos: structuredClone(fila.datos),
        requestId: fila.requestId,
        traceparent: fila.traceparent,
        creadoEn: fila.creadoEn,
        intentos: fila.intentos,
      }));
    },

    async marcarPublicada({ eventoId, publicadoEn }) {
      const fila = filas.find((candidata) => candidata.id === eventoId);
      if (fila) {
        fila.publicadoEn = publicadoEn;
      }
      enVuelo.delete(eventoId);
    },

    async registrarFallo({ eventoId, error, proximoIntentoEn }) {
      const fila = filas.find((candidata) => candidata.id === eventoId);
      if (fila) {
        fila.intentos += 1;
        fila.error = error;
        fila.proximoIntentoEn = proximoIntentoEn;
      }
      enVuelo.delete(eventoId);
    },

    listar() {
      return filas.map((fila) => structuredClone(fila));
    },

    vaciar() {
      filas.length = 0;
      enVuelo.clear();
    },
  };
}
