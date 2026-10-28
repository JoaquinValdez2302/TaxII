export function validar(esquemas) {
  return (req, _res, next) => {
    try {
      const validado = {};

      if (esquemas.body) {
        validado.body = esquemas.body.parse(req.body ?? {});
      }
      if (esquemas.params) {
        validado.params = esquemas.params.parse(req.params);
      }
      if (esquemas.query) {
        validado.query = esquemas.query.parse(req.query);
      }
      if (esquemas.headers) {
        validado.headers = esquemas.headers.parse(req.headers);
      }

      req.validado = validado;
      next();
    } catch (error) {
      next(error);
    }
  };
}
