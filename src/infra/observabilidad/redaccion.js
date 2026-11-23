const CLAVES_SENSIBLES = new Set([
  'authorization',
  'cookie',
  'setcookie',
  'idempotencykey',
  'password',
  'contrasena',
  'contrasenaactual',
  'contrasenanueva',
  'token',
  'accesstoken',
  'refreshtoken',
  'codigoverificacion',
  'codigo',
  'qrtoken',
  'tokenqr',
  'qr',
  'secret',
  'jwt',
  'apikey',
  'otel exporter otlp headers',
  'otelexporterotlpheaders',
  'email',
  'telefono',
  'direccion',
  'latitud',
  'longitud',
  'body',
  'cuerpo',
  'query',
  'headers',
  'respuesta',
  'response',
]);

const PATRONES = [
  [/Authorization=Basic\s+[A-Za-z0-9+/=._-]+/gi, 'Authorization=Basic [REDACTED]'],
  [/Authorization=Bearer\s+[A-Za-z0-9+/=._-]+/gi, 'Authorization=Bearer [REDACTED]'],
  [/Bearer\s+[A-Za-z0-9+/=._-]{12,}/gi, 'Bearer [REDACTED]'],
  [/glc_[A-Za-z0-9+/=._-]{12,}/g, '[REDACTED]'],
  [/((?:password|contrasena|token|accessToken|refreshToken|codigoVerificacion)\s*[=:]\s*)("[^"]*"|'[^']*'|[^\s,;]+)/gi, '$1[REDACTED]'],
];

function normalizarClave(clave) {
  return String(clave)
    .toLowerCase()
    .replace(/[-_\s]/g, '')
    .replace(/[áàäâ]/g, 'a')
    .replace(/[éèëê]/g, 'e')
    .replace(/[íìïî]/g, 'i')
    .replace(/[óòöô]/g, 'o')
    .replace(/[úùüû]/g, 'u');
}

function esClaveSensible(clave) {
  const normalizada = normalizarClave(clave);
  return CLAVES_SENSIBLES.has(normalizada) || normalizada.includes('authorization');
}

export function redactarTexto(valor) {
  if (valor === null || valor === undefined) {
    return valor;
  }

  let texto = String(valor);
  for (const [patron, reemplazo] of PATRONES) {
    texto = texto.replace(patron, reemplazo);
  }
  return texto;
}

export function redactarCampos(campos, profundidad = 0, vistos = new WeakSet()) {
  if (campos === null || campos === undefined) {
    return campos;
  }

  if (typeof campos === 'string') {
    return redactarTexto(campos);
  }

  if (typeof campos !== 'object') {
    return campos;
  }

  if (profundidad > 4) {
    return '[REDACTADO]';
  }

  if (vistos.has(campos)) {
    return '[CIRCULAR]';
  }
  vistos.add(campos);

  if (campos instanceof Error) {
    return {
      nombre: campos.name,
      mensaje: redactarTexto(campos.message),
    };
  }

  if (Array.isArray(campos)) {
    return campos.map((valor) => redactarCampos(valor, profundidad + 1, vistos));
  }

  const resultado = {};
  for (const [clave, valor] of Object.entries(campos)) {
    resultado[clave] = esClaveSensible(clave)
      ? '[REDACTADO]'
      : redactarCampos(valor, profundidad + 1, vistos);
  }
  return resultado;
}

export function redactarError(error) {
  return {
    nombre: error?.name ?? 'Error',
    mensaje: redactarTexto(error?.message ?? 'Error sin mensaje'),
  };
}
