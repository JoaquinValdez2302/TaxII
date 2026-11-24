import { fireEvent, render, screen } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import CompartirViaje from '$lib/features/viajes/componentes/CompartirViaje.svelte';

const VIAJE_ID = '0f8fad5b-d9cb-469f-a165-70867728950e';
const ENLACE = `${window.location.origin}/pasajero/compartidos?viaje=${encodeURIComponent(
  VIAJE_ID
)}`;

function instalarPortapapeles(writeText: (() => Promise<void>) | undefined): void {
  Object.defineProperty(window.navigator, 'clipboard', {
    value: writeText ? { writeText } : undefined,
    configurable: true
  });
}

describe('compartir viaje', () => {
  beforeEach(() => {
    instalarPortapapeles(vi.fn().mockResolvedValue(undefined));
  });

  afterEach(() => {
    vi.useRealTimers();
    Reflect.deleteProperty(window.navigator, 'clipboard');
  });

  it('muestra el enlace completo, el identificador y el botón para copiar', () => {
    render(CompartirViaje, { props: { viajeId: VIAJE_ID } });

    expect(screen.getByText(ENLACE)).toBeInTheDocument();
    expect(screen.getByText(VIAJE_ID)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Copiar enlace' })).toBeInTheDocument();
  });

  it('copia el enlace y lo confirma con un aviso de estado', async () => {
    const escribir = vi.fn().mockResolvedValue(undefined);
    instalarPortapapeles(escribir);
    render(CompartirViaje, { props: { viajeId: VIAJE_ID } });

    await fireEvent.click(screen.getByRole('button', { name: 'Copiar enlace' }));

    expect(await screen.findByText('Enlace copiado')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Enlace copiado');
    expect(escribir).toHaveBeenCalledWith(ENLACE);
  });

  it('pide copiar a mano cuando el portapapeles no está disponible', async () => {
    instalarPortapapeles(undefined);
    render(CompartirViaje, { props: { viajeId: VIAJE_ID } });

    await fireEvent.click(screen.getByRole('button', { name: 'Copiar enlace' }));

    expect(await screen.findByText('Copiá el enlace manualmente')).toBeInTheDocument();
    expect(screen.getByText(ENLACE)).toBeInTheDocument();
    expect(screen.queryByText('Enlace copiado')).not.toBeInTheDocument();
  });

  it('pide copiar a mano cuando el portapapeles rechaza el permiso', async () => {
    instalarPortapapeles(vi.fn().mockRejectedValue(new Error('Permiso denegado')));
    render(CompartirViaje, { props: { viajeId: VIAJE_ID } });

    await fireEvent.click(screen.getByRole('button', { name: 'Copiar enlace' }));

    expect(await screen.findByText('Copiá el enlace manualmente')).toBeInTheDocument();
    expect(screen.queryByText('Enlace copiado')).not.toBeInTheDocument();
  });

  it('limpia la confirmación después de unos segundos', async () => {
    vi.useFakeTimers();
    render(CompartirViaje, { props: { viajeId: VIAJE_ID } });

    fireEvent.click(screen.getByRole('button', { name: 'Copiar enlace' }));
    await vi.advanceTimersByTimeAsync(0);
    expect(screen.getByText('Enlace copiado')).toBeInTheDocument();

    await vi.advanceTimersByTimeAsync(5_000);
    expect(screen.queryByText('Enlace copiado')).not.toBeInTheDocument();
  });
});
