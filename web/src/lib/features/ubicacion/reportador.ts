/**
 * Reporte periódico de posición.
 *
 * Se separa de Svelte para poder probar con temporizadores falsos que el envío
 * se repite y que `detener()` corta el intervalo (desconexión o desmontaje).
 * Nunca superpone envíos: si el anterior sigue en curso, el tick se descarta.
 */
export interface OpcionesReportePeriodico {
  intervaloMs: number;
  enviar: () => unknown;
}

export interface ReportePeriodico {
  iniciar: () => void;
  detener: () => void;
  readonly activo: boolean;
}

export function crearReportePeriodico({
  intervaloMs,
  enviar
}: OpcionesReportePeriodico): ReportePeriodico {
  if (!Number.isFinite(intervaloMs) || intervaloMs <= 0) {
    throw new Error('El intervalo del reporte debe ser un número positivo.');
  }

  let temporizador: ReturnType<typeof setInterval> | null = null;
  let enCurso = false;

  return {
    iniciar() {
      if (temporizador !== null) {
        return;
      }
      temporizador = setInterval(() => {
        if (enCurso) {
          return;
        }
        enCurso = true;
        try {
          void Promise.resolve(enviar()).finally(() => {
            enCurso = false;
          });
        } catch {
          enCurso = false;
        }
      }, intervaloMs);
    },
    detener() {
      if (temporizador !== null) {
        clearInterval(temporizador);
        temporizador = null;
      }
    },
    get activo() {
      return temporizador !== null;
    }
  };
}
