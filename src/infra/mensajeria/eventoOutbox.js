import { randomUUID } from 'node:crypto';
import { context, trace } from '@opentelemetry/api';
import { obtenerRequestId } from '../observabilidad/contexto.js';

const TRACE_ID_INVALIDO = '00000000000000000000000000000000';

/**
 * Construye la fila de outbox que acompaña a un hecho de negocio (ADR 12, decisión 2). El
 * `requestId` sale del contexto asíncrono del pedido y el `traceparent` del tramo activo de
 * OpenTelemetry, si lo hay; ambos quedan en `null` fuera de un pedido o sin telemetría. El
 * `id` es nuevo para cada fila: el `eventoId` del mensaje y la deduplicación de M8 viven
 * acá, no en el identificador del hecho de negocio.
 */
export function nuevoEventoOutbox({ tipo, agregadoId, datos = {}, creadoEn }) {
  const tramo = trace.getSpan(context.active());
  const contextoTramo = tramo?.spanContext?.();
  let traceparent = null;
  if (contextoTramo?.traceId &&
      contextoTramo.traceId !== TRACE_ID_INVALIDO &&
      contextoTramo.spanId) {
    const banderas = (contextoTramo.traceFlags ?? 1).toString(16).padStart(2, '0');
    traceparent = `00-${contextoTramo.traceId}-${contextoTramo.spanId}-${banderas}`;
  }

  return {
    id: randomUUID(),
    tipo,
    agregadoId,
    datos: datos ?? {},
    requestId: obtenerRequestId() ?? null,
    traceparent,
    creadoEn,
  };
}
