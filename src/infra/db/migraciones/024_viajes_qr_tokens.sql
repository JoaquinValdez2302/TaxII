-- Tokens QR opacos de un solo uso para iniciar el viaje (RF-8.3, ADR 13, decisión 2).
-- M6 NO reutiliza el código de 6 dígitos para el QR: su entropía (10^6) lo haría adivinable
-- en bruto. El token tiene entropía alta (256 bits), expira y se consume al primer uso.
-- Igual que el código, sólo se guarda su hash SHA-256; el token en claro viaja una única vez.
-- `creado_por` es el usuario pasajero que emitió el token; no lleva FK a `identidad` porque
-- el proyecto evita las FK entre esquemas (igual que `viajes.viajes.cliente_usuario_id`).
CREATE TABLE IF NOT EXISTS viajes.qr_tokens (
  id uuid PRIMARY KEY,
  viaje_id uuid NOT NULL REFERENCES viajes.viajes(id) ON DELETE CASCADE,
  token_hash text NOT NULL,
  emitido_en timestamptz NOT NULL,
  expira_en timestamptz NOT NULL,
  consumido_en timestamptz,
  creado_por uuid NOT NULL,
  CHECK (expira_en > emitido_en)
);

-- Un solo token vigente por viaje. La emisión nueva invalida la anterior (`consumido_en`)
-- antes de insertar, y este índice es la última defensa de la invariante ante dos emisiones
-- simultáneas: la segunda no puede insertar un segundo token vigente.
CREATE UNIQUE INDEX qr_tokens_activo_por_viaje
  ON viajes.qr_tokens (viaje_id)
  WHERE consumido_en IS NULL;
