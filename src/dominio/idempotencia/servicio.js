import { randomUUID } from 'node:crypto';
import { ErrorDeConflicto, ErrorDeValidacion } from '../../dominio/errores.js';

const REGEX_CLAVE = /^[A-Za-z0-9._:-]{1,128}$/;

export function crearServicioIdempotencia({ repositorio, reloj, ttlMs }) {
  return {
    async ejecutar({ alcance, clave, huella, operacion }) {
      if (typeof clave !== 'string' || !REGEX_CLAVE.test(clave)) {
        throw new ErrorDeValidacion(
          'CLAVE_IDEMPOTENCIA_INVALIDA',
          'El encabezado Idempotency-Key es inválido.',
          [{ campo: 'Idempotency-Key', mensaje: 'Use entre 1 y 128 caracteres alfanuméricos, punto, guion o dos puntos.' }],
        );
      }

      const ahora = reloj.ahora();
      const reserva = await repositorio.reservar({
        id: randomUUID(),
        alcance,
        clave,
        huella,
        ahora,
        expiraEn: new Date(ahora.getTime() + ttlMs),
      });

      if (reserva.tipo === 'completada') {
        return {
          estadoHttp: reserva.estadoHttp,
          cuerpo: reserva.respuesta,
          reutilizada: true,
        };
      }

      if (reserva.tipo === 'huella_distinta') {
        throw new ErrorDeConflicto(
          'CLAVE_IDEMPOTENCIA_REUTILIZADA',
          'La clave de idempotencia ya fue utilizada con datos distintos.',
        );
      }

      if (reserva.tipo === 'en_proceso') {
        throw new ErrorDeConflicto(
          'OPERACION_EN_PROCESO',
          'La operación con esa clave de idempotencia está en proceso. Reintente en unos segundos.',
        );
      }

      try {
        const resultado = await operacion();
        await repositorio.completar({
          id: reserva.id,
          estadoHttp: resultado.estadoHttp,
          respuesta: resultado.cuerpo,
          ahora: reloj.ahora(),
        });
        return { ...resultado, reutilizada: false };
      } catch (error) {
        await repositorio.liberar(reserva.id);
        throw error;
      }
    },
  };
}
