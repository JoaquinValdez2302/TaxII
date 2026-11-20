import { QueryClient } from '@tanstack/svelte-query';
import { render, screen, waitFor } from '@testing-library/svelte';
import { within } from '@testing-library/dom';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DOCUMENTO_CEDULA,
  DOCUMENTO_LICENCIA_VENCIDA,
  DOCUMENTO_LICENCIA_VIGENTE,
  DOCUMENTO_SEGURO,
  PERFIL_DISPONIBLE,
  PERFIL_HABILITADO,
  PERFIL_PENDIENTE,
  REVISION_PENDIENTE,
  VEHICULO_HABILITADO,
  VEHICULO_PENDIENTE,
  respuestaPerfil
} from './fixtures/conductores.js';
import { servidor } from './servidor.js';
import ChoferDocumentosHarness from './ChoferDocumentosHarness.svelte';
import ChoferLandingHarness from './ChoferLandingHarness.svelte';
import ChoferPerfilHarness from './ChoferPerfilHarness.svelte';
import ChoferVehiculosHarness from './ChoferVehiculosHarness.svelte';

function crearCliente(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0 },
      mutations: { retry: false }
    }
  });
}

function renderPerfil(): void {
  render(ChoferPerfilHarness, { props: { cliente: crearCliente() } });
}

function renderVehiculos(): void {
  render(ChoferVehiculosHarness, { props: { cliente: crearCliente() } });
}

function renderDocumentos(): void {
  render(ChoferDocumentosHarness, { props: { cliente: crearCliente() } });
}

function renderLanding(): void {
  render(ChoferLandingHarness, { props: { cliente: crearCliente() } });
}

function respuesta404() {
  return HttpResponse.json(
    {
      error: {
        codigo: 'CONDUCTOR_NO_ENCONTRADO',
        mensaje: 'El perfil de conductor no existe.',
        requestId: 'req-conductor'
      }
    },
    { status: 404 }
  );
}

describe('perfil del chofer', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('muestra el formulario de creación ante un perfil 404', async () => {
    servidor.use(
      http.get('*/api/conductores/me', () => respuesta404()),
      http.get('*/api/conductores/me/revisiones', () => respuesta404())
    );

    let claveRecibida: string | null = null;
    let cuerpoRecibido: unknown = null;
    servidor.use(
      http.put('*/api/conductores/me', async ({ request }) => {
        claveRecibida = request.headers.get('Idempotency-Key');
        cuerpoRecibido = await request.json();
        return HttpResponse.json(respuestaPerfil(PERFIL_PENDIENTE));
      })
    );

    const usuario = userEvent.setup();
    renderPerfil();

    expect(
      await screen.findByRole('heading', { name: 'Crear perfil de conductor' })
    ).toBeInTheDocument();
    await usuario.type(screen.getByLabelText('Teléfono'), '+54 11 4444-0000');
    await usuario.type(screen.getByLabelText('Biografía'), 'Experiencia previa.');
    await usuario.click(screen.getByRole('button', { name: 'Crear perfil' }));

    expect(await screen.findByText('Perfil guardado correctamente.')).toBeInTheDocument();
    expect(cuerpoRecibido).toEqual({
      telefono: '+54 11 4444-0000',
      biografia: 'Experiencia previa.'
    });
    expect(claveRecibida).toMatch(/^[A-Za-z0-9._:-]{1,128}$/);
  });

  it('actualiza el perfil, muestra revisiones y errores de campo', async () => {
    servidor.use(
      http.get('*/api/conductores/me', () => HttpResponse.json(respuestaPerfil(PERFIL_PENDIENTE))),
      http.get('*/api/conductores/me/revisiones', () =>
        HttpResponse.json({ revisiones: [REVISION_PENDIENTE] })
      )
    );

    let intentos = 0;
    servidor.use(
      http.put('*/api/conductores/me', async ({ request }) => {
        intentos += 1;
        if (intentos === 1) {
          return HttpResponse.json(
            {
              error: {
                codigo: 'DATO_CONDUCTOR_INVALIDO',
                mensaje: 'Los datos no son válidos.',
                detalles: [{ campo: 'telefono', mensaje: 'El teléfono no es válido.' }],
                requestId: 'req-telefono'
              }
            },
            { status: 400 }
          );
        }
        const cuerpo = (await request.json()) as { biografia?: string | null };
        return HttpResponse.json(
          respuestaPerfil({
            ...PERFIL_PENDIENTE,
            biografia: cuerpo.biografia ?? null,
            actualizadoEn: '2026-01-04T00:00:00.000Z'
          })
        );
      })
    );

    const usuario = userEvent.setup();
    renderPerfil();

    const telefono = await screen.findByLabelText('Teléfono');
    await waitFor(() => expect(telefono).toHaveValue(PERFIL_PENDIENTE.telefono));
    expect(await screen.findByText('Documentación en revisión.')).toBeInTheDocument();

    await usuario.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    expect(await screen.findByText('El teléfono no es válido.')).toBeInTheDocument();

    const biografia = screen.getByLabelText('Biografía');
    await usuario.clear(biografia);
    await usuario.type(biografia, 'Biografía actualizada.');
    await usuario.click(screen.getByRole('button', { name: 'Guardar cambios' }));

    expect(await screen.findByText('Perfil guardado correctamente.')).toBeInTheDocument();
    expect(biografia).toHaveValue('Biografía actualizada.');
  });
});

describe('vehículos del chofer', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('lista, edita y crea vehículos con idempotencia', async () => {
    const vehiculos = [VEHICULO_PENDIENTE];
    servidor.use(
      http.get('*/api/conductores/me', () => HttpResponse.json(respuestaPerfil(PERFIL_HABILITADO))),
      http.get('*/api/conductores/me/vehiculos', () => HttpResponse.json({ vehiculos })),
      http.patch('*/api/conductores/me/vehiculos/:vehiculoId', async ({ request, params }) => {
        const clave = request.headers.get('Idempotency-Key');
        expect(clave).toMatch(/^[A-Za-z0-9._:-]{1,128}$/);
        const cuerpo = (await request.json()) as { marca?: string };
        const actualizado = {
          ...VEHICULO_PENDIENTE,
          id: String(params.vehiculoId),
          marca: cuerpo.marca ?? VEHICULO_PENDIENTE.marca,
          actualizadoEn: '2026-01-05T00:00:00.000Z'
        };
        vehiculos[0] = actualizado;
        return HttpResponse.json({ vehiculo: actualizado });
      }),
      http.post('*/api/conductores/me/vehiculos', async ({ request }) => {
        const clave = request.headers.get('Idempotency-Key');
        expect(clave).toMatch(/^[A-Za-z0-9._:-]{1,128}$/);
        const cuerpo = (await request.json()) as {
          patente: string;
          marca: string;
          modelo: string;
          anio: number;
          capacidadPasajeros: number;
          tipo: 'auto' | 'moto';
          accesible: boolean;
        };
        const nuevo = {
          ...VEHICULO_PENDIENTE,
          id: '00000000-0000-4000-8000-000000000312',
          patente: cuerpo.patente,
          marca: cuerpo.marca,
          modelo: cuerpo.modelo,
          anio: cuerpo.anio,
          capacidadPasajeros: cuerpo.capacidadPasajeros,
          tipo: cuerpo.tipo,
          accesible: cuerpo.accesible,
          actualizadoEn: '2026-01-06T00:00:00.000Z'
        };
        vehiculos.push(nuevo);
        return HttpResponse.json({ vehiculo: nuevo }, { status: 201 });
      })
    );

    const usuario = userEvent.setup();
    renderVehiculos();

    expect(await screen.findByText('AB123CD')).toBeInTheDocument();
    await usuario.click(screen.getByRole('button', { name: 'Editar' }));
    const formEditar = screen.getByRole('form', { name: 'Editar vehículo' });
    const marca = within(formEditar).getByLabelText('Marca');
    await waitFor(() => expect(marca).toHaveValue('Toyota'));
    await usuario.clear(marca);
    await usuario.type(marca, 'Honda');
    await usuario.click(within(formEditar).getByRole('button', { name: 'Guardar cambios' }));

    expect(await screen.findByText(/Honda Corolla/)).toBeInTheDocument();

    await usuario.click(screen.getByRole('button', { name: 'Agregar vehículo' }));
    const formNuevo = screen.getByRole('form', { name: 'Nuevo vehículo' });
    await usuario.type(within(formNuevo).getByLabelText('Patente'), 'ZZ999ZZ');
    await usuario.type(within(formNuevo).getByLabelText('Marca'), 'Fiat');
    await usuario.type(within(formNuevo).getByLabelText('Modelo'), 'Cronos');
    await usuario.type(within(formNuevo).getByLabelText('Año'), '2022');
    await usuario.selectOptions(within(formNuevo).getByLabelText('Capacidad de pasajeros'), '4');
    await usuario.click(within(formNuevo).getByRole('button', { name: 'Registrar vehículo' }));

    expect(await screen.findByText('ZZ999ZZ')).toBeInTheDocument();
    expect(await screen.findByText(/Fiat Cronos/)).toBeInTheDocument();
  });
});

describe('documentos del chofer', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('lista documentos, muestra vencimientos y guarda licencia y seguro con idempotencia', async () => {
    const documentos = [DOCUMENTO_LICENCIA_VENCIDA, DOCUMENTO_SEGURO, DOCUMENTO_CEDULA];
    servidor.use(
      http.get('*/api/conductores/me/documentos', () => HttpResponse.json({ documentos })),
      http.get('*/api/conductores/me/vehiculos', () =>
        HttpResponse.json({ vehiculos: [VEHICULO_HABILITADO] })
      ),
      http.put('*/api/conductores/me/documentos/licencia', async ({ request }) => {
        const clave = request.headers.get('Idempotency-Key');
        expect(clave).toMatch(/^[A-Za-z0-9._:-]{1,128}$/);
        const cuerpo = (await request.json()) as { referencia: string; venceEn: string };
        const actualizado = {
          ...DOCUMENTO_LICENCIA_VIGENTE,
          referencia: cuerpo.referencia,
          venceEn: cuerpo.venceEn
        };
        documentos[0] = actualizado;
        return HttpResponse.json({ documento: actualizado });
      }),
      http.put(
        '*/api/conductores/me/vehiculos/:vehiculoId/documentos/:tipo',
        async ({ request, params }) => {
          const clave = request.headers.get('Idempotency-Key');
          expect(clave).toMatch(/^[A-Za-z0-9._:-]{1,128}$/);
          const cuerpo = (await request.json()) as { referencia: string; venceEn: string };
          const actualizado = {
            ...DOCUMENTO_SEGURO,
            id: String(params.tipo) === 'seguro' ? DOCUMENTO_SEGURO.id : DOCUMENTO_CEDULA.id,
            tipo: String(params.tipo) as 'seguro' | 'cedula',
            referencia: cuerpo.referencia,
            venceEn: cuerpo.venceEn
          };
          const indice = documentos.findIndex(
            (documento) =>
              documento.tipo === actualizado.tipo && documento.vehiculoId === actualizado.vehiculoId
          );
          if (indice >= 0) {
            documentos[indice] = actualizado;
          }
          return HttpResponse.json({ documento: actualizado });
        }
      )
    );

    const usuario = userEvent.setup();
    renderDocumentos();

    const formLicencia = await screen.findByRole('form', { name: /Licencia de conducir/ });
    expect(within(formLicencia).getByText('Vencido')).toBeInTheDocument();

    const referenciaLicencia = within(formLicencia).getByLabelText('Referencia');
    const venceLicencia = within(formLicencia).getByLabelText('Vence el');
    await waitFor(() => expect(referenciaLicencia).toHaveValue('LIC-001'));
    await usuario.clear(venceLicencia);
    await usuario.type(venceLicencia, '2028-06-30');
    await usuario.click(within(formLicencia).getByRole('button', { name: 'Guardar documento' }));

    await waitFor(() => expect(within(formLicencia).getByText('Vigente')).toBeInTheDocument());

    const formSeguro = screen.getByRole('form', { name: /Seguro del vehículo/ });
    expect(within(formSeguro).getByText('Vigente')).toBeInTheDocument();
    const referenciaSeguro = within(formSeguro).getByLabelText('Referencia');
    await usuario.clear(referenciaSeguro);
    await usuario.type(referenciaSeguro, 'SEG-002');
    await usuario.click(within(formSeguro).getByRole('button', { name: 'Guardar documento' }));

    await waitFor(() => expect(referenciaSeguro).toHaveValue('SEG-002'));
  });
});

describe('disponibilidad del chofer', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('bloquea disponible con perfil pendiente', async () => {
    servidor.use(
      http.get('*/api/conductores/me', () => HttpResponse.json(respuestaPerfil(PERFIL_PENDIENTE))),
      http.get('*/api/conductores/me/vehiculos', () => HttpResponse.json({ vehiculos: [] })),
      http.get('*/api/conductores/me/documentos', () => HttpResponse.json({ documentos: [] }))
    );

    renderLanding();

    expect(
      await screen.findByText(
        /El perfil del conductor está pendiente\. Esperando habilitación administrativa\./
      )
    ).toBeInTheDocument();
    expect(screen.getByText(/No tenés un vehículo habilitado/)).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: /Disponible para viajes/ })).toBeDisabled();
  });

  it('guarda disponibilidad con un vehículo habilitado e Idempotency-Key', async () => {
    servidor.use(
      http.get('*/api/conductores/me', () => HttpResponse.json(respuestaPerfil(PERFIL_HABILITADO))),
      http.get('*/api/conductores/me/vehiculos', () =>
        HttpResponse.json({ vehiculos: [VEHICULO_HABILITADO] })
      ),
      http.get('*/api/conductores/me/documentos', () =>
        HttpResponse.json({
          documentos: [DOCUMENTO_LICENCIA_VIGENTE, DOCUMENTO_SEGURO, DOCUMENTO_CEDULA]
        })
      )
    );

    let claveRecibida: string | null = null;
    let cuerpoRecibido: unknown = null;
    servidor.use(
      http.put('*/api/conductores/me/disponibilidad', async ({ request }) => {
        claveRecibida = request.headers.get('Idempotency-Key');
        cuerpoRecibido = await request.json();
        return HttpResponse.json({ perfil: PERFIL_DISPONIBLE });
      })
    );

    const usuario = userEvent.setup();
    renderLanding();

    const conectado = await screen.findByRole('checkbox', { name: /Conectado/ });
    const disponible = screen.getByRole('checkbox', { name: /Disponible para viajes/ });
    expect(disponible).toBeDisabled();
    await waitFor(() => {
      expect(screen.getByLabelText('Vehículo para disponibilidad')).toHaveValue(
        VEHICULO_HABILITADO.id
      );
    });

    await usuario.click(conectado);
    await waitFor(() => expect(disponible).toBeEnabled());
    await usuario.click(disponible);
    await usuario.click(screen.getByRole('button', { name: 'Guardar disponibilidad' }));

    expect(await screen.findByText('Disponibilidad actualizada.')).toBeInTheDocument();
    expect(cuerpoRecibido).toEqual({
      conectado: true,
      disponible: true,
      vehiculoId: VEHICULO_HABILITADO.id
    });
    expect(claveRecibida).toMatch(/^[A-Za-z0-9._:-]{1,128}$/);
  });

  it('muestra el 409 del backend al intentar disponibilidad', async () => {
    servidor.use(
      http.get('*/api/conductores/me', () => HttpResponse.json(respuestaPerfil(PERFIL_HABILITADO))),
      http.get('*/api/conductores/me/vehiculos', () =>
        HttpResponse.json({ vehiculos: [VEHICULO_HABILITADO] })
      ),
      http.get('*/api/conductores/me/documentos', () =>
        HttpResponse.json({
          documentos: [DOCUMENTO_LICENCIA_VIGENTE, DOCUMENTO_SEGURO, DOCUMENTO_CEDULA]
        })
      ),
      http.put('*/api/conductores/me/disponibilidad', () =>
        HttpResponse.json(
          {
            error: {
              codigo: 'VEHICULO_NO_APTO',
              mensaje: 'Se requiere un vehículo aprobado y documentación vigente.',
              requestId: 'req-disponibilidad'
            }
          },
          { status: 409 }
        )
      )
    );

    const usuario = userEvent.setup();
    renderLanding();

    await usuario.click(await screen.findByRole('checkbox', { name: /Conectado/ }));
    const disponible = screen.getByRole('checkbox', { name: /Disponible para viajes/ });
    await waitFor(() => expect(disponible).toBeEnabled());
    await usuario.click(disponible);
    await usuario.click(screen.getByRole('button', { name: 'Guardar disponibilidad' }));

    expect(
      await screen.findByText('Se requiere un vehículo aprobado y documentación vigente.')
    ).toBeInTheDocument();
  });
});
