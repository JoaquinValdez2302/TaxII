import { afterEach, describe, expect, it, vi } from 'vitest';
import { crearReportePeriodico } from './reportador.js';

describe('crearReportePeriodico', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('envía en cada intervalo y deja de enviar al detenerse', async () => {
    vi.useFakeTimers();
    const enviar = vi.fn();
    const reporte = crearReportePeriodico({ intervaloMs: 5000, enviar });

    reporte.iniciar();
    expect(reporte.activo).toBe(true);

    await vi.advanceTimersByTimeAsync(5000);
    expect(enviar).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(10_000);
    expect(enviar).toHaveBeenCalledTimes(3);

    reporte.detener();
    expect(reporte.activo).toBe(false);

    await vi.advanceTimersByTimeAsync(20_000);
    expect(enviar).toHaveBeenCalledTimes(3);
  });

  it('no superpone envíos mientras el anterior sigue en curso', async () => {
    vi.useFakeTimers();
    const pendiente: { resolver: (() => void) | null } = { resolver: null };
    const enviar = vi.fn(
      () =>
        new Promise<void>((resolverPromesa) => {
          pendiente.resolver = resolverPromesa;
        })
    );
    const reporte = crearReportePeriodico({ intervaloMs: 5000, enviar });

    reporte.iniciar();
    await vi.advanceTimersByTimeAsync(15_000);
    expect(enviar).toHaveBeenCalledTimes(1);

    pendiente.resolver?.();
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(5000);
    expect(enviar).toHaveBeenCalledTimes(2);

    reporte.detener();
  });

  it('rechaza un intervalo inválido', () => {
    expect(() => crearReportePeriodico({ intervaloMs: 0, enviar: vi.fn() })).toThrow(/intervalo/);
  });
});
