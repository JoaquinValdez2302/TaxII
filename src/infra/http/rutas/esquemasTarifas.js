import { z } from 'zod';
import { TIPOS_VEHICULO } from '../../../dominio/conductores/modelos.js';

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
