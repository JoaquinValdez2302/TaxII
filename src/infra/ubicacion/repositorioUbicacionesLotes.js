export function crearRepositorioUbicacionesLotes(
  repositorio,
  { maximo = 200, esperaMs = 100 } = {},
) {
  let pendientes = new Map();
  let temporizador = null;
  let ejecutando = null;
  let cerrado = false;

  function programar() {
    if (cerrado || temporizador || pendientes.size === 0) {
      return;
    }
    temporizador = setTimeout(() => {
      temporizador = null;
      void vaciar();
    }, esperaMs);
  }

  function cancelarTemporizador() {
    if (temporizador !== null) {
      clearTimeout(temporizador);
      temporizador = null;
    }
  }

  async function vaciar() {
    if (ejecutando) {
      return ejecutando;
    }
    if (pendientes.size === 0) {
      return;
    }
    cancelarTemporizador();

    const lote = [...pendientes.values()];
    pendientes = new Map();

    ejecutando = (async () => {
      try {
        const resultados = await repositorio.guardarPosiciones(
          lote.map((entrada) => entrada.posicion),
        );
        lote.forEach((entrada, indice) => {
          entrada.resolver(resultados[indice] ?? null);
        });
      } catch (error) {
        lote.forEach((entrada) => entrada.rechazar(error));
      } finally {
        ejecutando = null;
        programar();
      }
    })();

    return ejecutando;
  }

  async function conVaciadoPrevio(metodo, ...argumentos) {
    await vaciar();
    return repositorio[metodo](...argumentos);
  }

  function guardarPosicion(posicion) {
    if (cerrado) {
      return Promise.reject(new Error('El repositorio de ubicaciones está cerrado'));
    }

    return new Promise((resolver, rechazar) => {
      const clave = posicion.conductorUsuarioId;
      const anterior = pendientes.get(clave);
      if (anterior) {
        anterior.resolver(null);
      }
      pendientes.set(clave, { posicion, resolver, rechazar });

      if (pendientes.size >= maximo) {
        cancelarTemporizador();
        void vaciar();
      } else {
        programar();
      }
    });
  }

  const repositorioAgrupado = {
    guardarPosicion,

    guardarPosiciones(posiciones) {
      return Promise.all(posiciones.map(guardarPosicion));
    },

    obtenerVigente(usuarioId) {
      return conVaciadoPrevio('obtenerVigente', usuarioId);
    },

    buscarVigentesEnCeldas(datos) {
      return conVaciadoPrevio('buscarVigentesEnCeldas', datos);
    },

    limpiarExpiradas(datos) {
      return conVaciadoPrevio('limpiarExpiradas', datos);
    },

    podarHistorial(datos) {
      return conVaciadoPrevio('podarHistorial', datos);
    },
  };

  async function cerrar() {
    cerrado = true;
    cancelarTemporizador();
    while (pendientes.size > 0 || ejecutando) {
      await vaciar();
    }
  }

  return { repositorio: repositorioAgrupado, cerrar };
}
