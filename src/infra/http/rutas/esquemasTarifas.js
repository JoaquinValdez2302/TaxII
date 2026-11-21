import { z } from 'zod';
import { TIPOS_VEHICULO } from '../../../dominio/conductores/modelos.js';
import {
  ESTADOS_LIQUIDACION, ESTADOS_ORDEN, TIPOS_ORDEN,
} from '../../../dominio/tarifas/modelos.js';

/**
 * M7 — Tarifas. Estos esquemas replican en el borde HTTP las reglas que el dominio vuelve a
 * validar (`DATO_TARIFA_INVALIDO`): así un cuerpo mal formado responde `400 DATOS_INVALIDOS`
 * sin estimar una ruta ni escribir en `tarifas.cotizaciones`. Las reglas que dependen de más
 * de un campo, como la cantidad de plazas de una moto, quedan en `valores.js`.
 *
 * `strictObject` rechaza campos desconocidos, incluidas claves de contaminación de prototipo
 * que no son propiedades propias del esquema.
 */
const puntoTarifa = z.strictObject({
  latitud: z.number().min(-90).max(90),
  longitud: z.number().min(-180).max(180),
  direccion: z.string().trim().max(200).nullable().optional(),
});

export const esquemaCotizacionCrear = z.strictObject({
  origen: puntoTarifa,
  destino: puntoTarifa,
  tipoVehiculo: z.enum(TIPOS_VEHICULO, 'Tipo de vehículo inválido').nullable().optional(),
  plazas: z.number().int().min(1).max(6).optional(),
  accesible: z.boolean().optional(),
});

export const parametroCotizacion = z.strictObject({
  cotizacionId: z.uuid('Identificador de cotización inválido'),
});

/**
 * Medios de pago simulados (RF-7.2). El token es opaco y se valida por forma; si no existe
 * en el tokenizador simulado, el dominio responde `400 METODO_PAGO_INVALIDO`. No se acepta
 * ningún campo de PAN, CVV, vencimiento ni titular: `strictObject` rechaza los desconocidos.
 */
const TOKEN_METODO_PAGO = /^tok_[a-z0-9_]{4,64}$/;

export const esquemaMetodoPagoCrear = z.strictObject({
  token: z
    .string()
    .regex(TOKEN_METODO_PAGO, 'El token de pago no es válido.'),
  alias: z.string().trim().min(1).max(50).optional(),
});

export const esquemaMetodoPagoActualizar = z
  .strictObject({
    alias: z.string().trim().min(1).max(50).optional(),
    predeterminado: z.boolean().optional(),
  })
  .superRefine((valor, ctx) => {
    if (valor.alias === undefined && valor.predeterminado === undefined) {
      ctx.addIssue({
        code: 'custom',
        path: [],
        message: 'Debe indicar el alias o si es el método predeterminado.',
      });
    }
  });

export const parametroMetodoPago = z.strictObject({
  metodoId: z.uuid('Identificador de método de pago inválido'),
});

/**
 * Órdenes de cobro (corte 3b). El identificador de la orden o del viaje llega por la URL y se
 * valida como UUID: cualquier forma con inyección SQL o de prototipo responde
 * `400 DATOS_INVALIDOS` antes de llegar al dominio.
 */
export const parametroOrdenCobro = z.strictObject({
  ordenId: z.uuid('Identificador de orden de cobro inválido'),
});

export const parametroViajeTarifas = z.strictObject({
  viajeId: z.uuid('Identificador de viaje inválido'),
});

/**
 * Pago de una orden pendiente. `metodoPagoId` es opcional: si se omite se usa el método
 * predeterminado activo del pasajero y, si no existe, el dominio responde
 * `409 SIN_METODO_PAGO`. No se acepta `usuarioId`, PAN, CVV ni token: el dueño de la orden y
 * del método se validan contra el actor autenticado.
 */
export const esquemaPagoOrden = z.strictObject({
  metodoPagoId: z.uuid('Identificador de método de pago inválido').optional(),
});

/**
 * Historial de pagos del pasajero. El rango 1..100 del límite y el formato del cursor se
 * resuelven en el dominio (`LIMITE_INVALIDO` y `CURSOR_INVALIDO`), igual que en los demás
 * listados; Zod sólo rechaza valores no numéricos o campos desconocidos.
 */
export const esquemaListarPagos = z.strictObject({
  limite: z.coerce.number().int().optional(),
  cursor: z.string().optional(),
});

/**
 * Historial administrativo de órdenes (corte 4b). `strictObject` rechaza campos desconocidos;
 * el rango del límite y el formato del cursor se resuelven en el dominio, igual que en los
 * demás listados. `desde` y `hasta` son días ISO y la ventana es inclusiva en UTC. Los
 * identificadores se validan como UUID antes de llegar al adaptador.
 */
export const esquemaListarOrdenesAdministracion = z.strictObject({
  estado: z.enum(ESTADOS_ORDEN, 'Estado de orden inválido').optional(),
  tipo: z.enum(TIPOS_ORDEN, 'Tipo de orden inválido').optional(),
  usuarioId: z.uuid('Identificador de usuario inválido').optional(),
  viajeId: z.uuid('Identificador de viaje inválido').optional(),
  desde: z.iso.date().optional(),
  hasta: z.iso.date().optional(),
  limite: z.coerce.number().int().optional(),
  cursor: z.string().optional(),
});

/**
 * Reintegro total o parcial de una orden capturada (RF-7.5). El importe llega en unidades
 * monetarias positivas y se convierte a centavos en el dominio; el motivo va de 5 a 300
 * caracteres. No se acepta `actorUsuarioId`, `ordenId` ni ningún identificador en el cuerpo:
 * la orden sale de la URL y el actor del token.
 */
export const esquemaReintegroOrden = z.strictObject({
  importe: z.number().positive(),
  motivo: z.string().trim().min(5).max(300),
});

const importeNoNegativo = z.number().nonnegative();
const importePositivo = z.number().positive();

/**
 * Reemplazo administrativo de parámetros. Los importes llegan en unidades monetarias con
 * decimales, igual que en la respuesta pública; `parametrosDesdeDatos` los convierte a
 * centavos enteros. `cargoCancelacion.maximo` debe ser mayor que cero porque es un tope.
 */
export const esquemaParametrosTarifarios = z.strictObject({
  moneda: z
    .string()
    .trim()
    .regex(/^[A-Z]{3}$/, 'Debe ser un código ISO de tres letras mayúsculas.'),
  viaje: z.strictObject({
    base: importeNoNegativo,
    porKm: importeNoNegativo,
    porMinuto: importeNoNegativo,
  }),
  cargoCancelacion: z.strictObject({
    base: importeNoNegativo,
    porKm: importeNoNegativo,
    maximo: importePositivo,
  }),
  comisionPct: z.number().min(0).max(100).optional(),
});

/**
 * Liquidaciones al conductor (corte 5b, RF-7.8). El período de alta es un rango de días
 * `AAAA-MM-DD` inclusivo en UTC; el rango invertido, la fecha inexistente y el tope de 366
 * días se validan otra vez en el dominio (`PERIODO_INVALIDO`, 400). El conductor y el actor
 * salen del cuerpo y del token: nunca se acepta un `creadoPor` ni un estado inicial.
 */
export const parametroLiquidacion = z.strictObject({
  liquidacionId: z.uuid('Identificador de liquidación inválido'),
});

export const esquemaCrearLiquidacion = z.strictObject({
  conductorUsuarioId: z.uuid('Identificador de conductor inválido'),
  desde: z.iso.date(),
  hasta: z.iso.date(),
});

/**
 * Historial administrativo de liquidaciones: mismos filtros y convenciones que el de órdenes.
 * `desde`/`hasta` filtran `creadoEn` como días ISO inclusivos en UTC y el rango del límite y
 * el cursor se resuelven en el dominio, igual que en los demás listados.
 */
export const esquemaListarLiquidacionesAdministracion = z.strictObject({
  conductorUsuarioId: z.uuid('Identificador de conductor inválido').optional(),
  estado: z.enum(ESTADOS_LIQUIDACION, 'Estado de liquidación inválido').optional(),
  desde: z.iso.date().optional(),
  hasta: z.iso.date().optional(),
  limite: z.coerce.number().int().optional(),
  cursor: z.string().optional(),
});

/** Liquidaciones propias del conductor autenticado; sólo paginación, sin filtros de dueño. */
export const esquemaListarLiquidacionesPropias = z.strictObject({
  limite: z.coerce.number().int().optional(),
  cursor: z.string().optional(),
});
