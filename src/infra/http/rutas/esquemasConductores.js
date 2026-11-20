import { z } from 'zod';
import {
  ESTADOS_HABILITACION, ESTADOS_OPERATIVOS, TIPOS_VEHICULO,
} from '../../../dominio/conductores/modelos.js';

export const esquemaPerfilConductor = z.strictObject({
  telefono: z.string().trim().max(25).nullable().optional(),
  biografia: z.string().trim().max(300).nullable().optional(),
});

export const esquemaVehiculo = z.strictObject({
  tipo: z.enum(TIPOS_VEHICULO),
  patente: z.string().trim().min(5).max(12),
  marca: z.string().trim().min(1).max(60),
  modelo: z.string().trim().min(1).max(60),
  anio: z.number().int().min(1980).max(2100),
  capacidadPasajeros: z.number().int().min(1).max(6),
  accesible: z.boolean().optional(),
});

export const esquemaActualizarVehiculo = esquemaVehiculo.partial();

export const esquemaDocumento = z.strictObject({
  referencia: z.string().trim().min(1).max(120),
  venceEn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

export const esquemaHabilitacion = z.strictObject({
  estado: z.enum(ESTADOS_HABILITACION),
  motivo: z.string().trim().min(5).max(300),
});

export const esquemaDisponibilidad = z.strictObject({
  conectado: z.boolean(),
  disponible: z.boolean(),
  vehiculoId: z.uuid().nullable().optional(),
});

export const esquemaCalificacionCliente = z.strictObject({
  viajeId: z.uuid(),
  clienteUsuarioId: z.uuid(),
  puntaje: z.number().int().min(1).max(5),
  comentario: z.string().trim().max(500).optional(),
});

export const parametroConductor = z.strictObject({ usuarioId: z.uuid() });
export const parametroVehiculo = z.strictObject({ vehiculoId: z.uuid() });
export const parametroDocumentoVehiculo = z.strictObject({
  vehiculoId: z.uuid(), tipo: z.enum(['seguro', 'cedula']),
});

/**
 * Las colas administrativas aceptan un cursor de texto y un límite numérico. El rango
 * 1..100 y el formato del cursor se validan además en el dominio, que es quien devuelve
 * `LIMITE_INVALIDO` y `CURSOR_INVALIDO`; Zod sólo rechaza valores que no son numéricos.
 */
export const esquemaListarConductoresAdministracion = z.strictObject({
  estadoHabilitacion: z.enum(ESTADOS_HABILITACION).optional(),
  estadoOperativo: z.enum(ESTADOS_OPERATIVOS).optional(),
  limite: z.coerce.number().int().optional(),
  cursor: z.string().optional(),
});

export const esquemaListarVehiculosAdministracion = z.strictObject({
  estadoHabilitacion: z.enum(ESTADOS_HABILITACION).optional(),
  conductorUsuarioId: z.uuid().optional(),
  limite: z.coerce.number().int().optional(),
  cursor: z.string().optional(),
});

/**
 * Historial propio del conductor. El rango 1..100 del límite y el formato del cursor se
 * validan en el dominio, que devuelve `LIMITE_INVALIDO` y `CURSOR_INVALIDO`; Zod sólo
 * rechaza campos desconocidos o valores que no son numéricos.
 */
export const esquemaListarHistorialConductor = z.strictObject({
  limite: z.coerce.number().int().optional(),
  cursor: z.string().optional(),
});
