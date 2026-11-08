import { z } from 'zod';
import { DECISIONES_OFERTA } from '../../../dominio/despacho/modelos.js';
import { TIPOS_VEHICULO } from '../../../dominio/conductores/modelos.js';

const esquemaPunto = z.strictObject({
  latitud: z.number().min(-90).max(90),
  longitud: z.number().min(-180).max(180),
  direccion: z.string().trim().max(200).nullable().optional(),
});

export const esquemaEstimacion = z.strictObject({
  origen: esquemaPunto,
  destino: esquemaPunto,
});

export const esquemaSolicitud = z.strictObject({
  origen: esquemaPunto,
  destino: esquemaPunto,
  tipoVehiculo: z.enum(TIPOS_VEHICULO).nullable().optional(),
  plazas: z.number().int().min(1).max(6).optional(),
  accesible: z.boolean().optional(),
});

export const esquemaSolicitudDesdeReserva = esquemaSolicitud.extend({
  reservaId: z.uuid(),
  clienteUsuarioId: z.uuid(),
});

export const esquemaRespuestaOferta = z.strictObject({
  decision: z.enum(DECISIONES_OFERTA),
});

export const esquemaCancelacion = z.strictObject({
  motivo: z.string().trim().min(5).max(300),
});

export const parametroSolicitud = z.strictObject({
  solicitudId: z.uuid('Identificador de solicitud inválido'),
});

export const parametroOferta = z.strictObject({
  ofertaId: z.uuid('Identificador de oferta inválido'),
});

export const parametroCliente = z.strictObject({
  usuarioId: z.uuid('Identificador de cliente inválido'),
});
