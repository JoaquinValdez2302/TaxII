# TaxII · Cliente web

SPA en SvelteKit 2 + Svelte 5 (runes) + TypeScript para la API de TaxII. El frontend consume
`/api`, que Vite proxya a `http://localhost:3000` en desarrollo y Nginx proxya al backend en
producción.

## Requisitos

- Node.js 22.15+ (el mismo rango del backend).
- Backend de TaxII corriendo en `http://localhost:3000` para usar la app.
- El backend debe permitir el origen `http://localhost:5173` (y `http://127.0.0.1:5173`) en
  `CORS_ORIGENES`. `npm run dev:memoria` los agrega automáticamente.
- No hace falta PostgreSQL ni Docker para correr los tests del frontend.

## Comandos

```bash
npm install          # instala dependencias y sincroniza SvelteKit
npm run dev          # servidor de desarrollo en http://localhost:5173
npm run build        # build estático en build/ (fallback index.html)
npm run preview      # sirve el build
npm run check        # svelte-check + TypeScript estricto
npm run lint         # ESLint flat config
npm run format       # Prettier
npm run test         # Vitest + Testing Library + MSW (jsdom)
npm run test:watch   # Vitest en modo watch
npm run test:e2e     # Playwright: levanta API en memoria y Vite, o usa PLAYWRIGHT_BASE_URL
npm run test:e2e:install # instala Chromium y sus dependencias de sistema
npm run api:types    # regenera src/lib/api/tipos.generated.ts desde ../openapi.yaml
```

Para apuntar el proxy a otra URL del backend:

```bash
TAXII_API_URL=http://localhost:4000 npm run dev
```

## Estructura

```
src/
├── app.css                  Tailwind 4 + tokens shadcn-svelte
├── app.html                 shell de la SPA
├── routes/
│   ├── +layout.ts           ssr = false, prerender = false
│   ├── +layout.svelte       QueryClientProvider + restauración de sesión
│   ├── +page.svelte         inicio protegido y logout
│   └── login/               formulario de login
├── lib/
│   ├── api/                 cliente HTTP, errores, idempotencia, SSE y tipos OpenAPI
│   ├── auth/                tokens, refresco single-flight, sesión y guardias
│   ├── components/ui/       Button, Input, Card y Label
│   ├── utils.ts             helper `cn`
│   └── test/                 MSW y setup de Vitest
└── static/                  assets públicos
```

## Decisiones de F0

- **SPA con fallback**: `@sveltejs/adapter-static` con `fallback: 'index.html'`; toda la app corre
  en el navegador (`ssr = false`). El contrato de la API manda: los tipos se generan desde
  `../openapi.yaml` y no se mantienen a mano.
- **Tokens**: el acceso se guarda sólo en memoria; el refresco en `sessionStorage`. Ante un 401 se
  hace una única renovación compartida (single-flight) y se reintenta una vez.
- **SSE**: se usa `fetch` con streaming porque el backend exige `Authorization: Bearer`. El cliente
  soporta `Last-Event-ID`, backoff exponencial y abort; el snapshot llega antes que los eventos
  vivos.
- **UI**: Tailwind 4 con tokens tipo shadcn-svelte y primitivas de Bits UI. No se usó el CLI de
  shadcn porque es interactivo; los componentes se versionan como fuente en `src/lib/components/ui`.
- **Autorización**: las guardias de rol son sólo UX. La autorización real siempre la valida el
  backend.

## Tests

Vitest corre en jsdom con Testing Library, `jest-dom` y MSW. La suite de F0 cubre:

- almacenamiento de tokens (acceso en memoria, refresco en `sessionStorage`);
- normalización de errores del contrato;
- parser incremental de marcos SSE;
- render, validación y submit exitoso de la página de login.

Playwright cubre el login por rol, los paneles de administrador/operador (UI y API), el guardián de
rutas y un viaje completo desde la interfaz, incluida la calificación final. Sin variables levanta
API en memoria (`http://127.0.0.1:3000`) y Vite (`http://127.0.0.1:5173`).

Antes del run local, bajá los contenedores (`docker compose down`) y comprobá que el puerto 5173
esté libre: Vite usa `strictPort`, por lo que un proceso ajeno en ese puerto hace que falle el
arranque y Playwright espere hasta el timeout. Los servidores del `webServer` **no se reutilizan**
por defecto: así un `taxii-api` levantado con `PERSISTENCIA=postgres` no se cuela en el run de
memoria. Si necesitás reutilizarlos, activalo explícitamente con
`PLAYWRIGHT_REUTILIZAR_SERVIDORES=true`.

Para apuntar a contenedores:

```bash
PLAYWRIGHT_BASE_URL=http://127.0.0.1:4173 TAXII_API_BASE_URL=http://127.0.0.1:3000 npm run test:e2e
```

## Auditoría de dependencias

`npm audit` reporta un advisory alto en `@sveltejs/kit` 2.x limitado a las _remote functions_
del servidor (parseo de formularios). Esta app es una SPA estática (`ssr = false`, adapter-static)
y no usa remote functions, por lo que la superficie no está expuesta. La actualización a
SvelteKit 3 requiere migrar la configuración al plugin de Vite y subir TypeScript a 6, y se
evaluará en una fase posterior. El CI del frontend audita sólo vulnerabilidades críticas.

## Historial de implementación

Las secciones siguientes registran cómo se resolvieron las primeras fases del cliente. El estado
completo, las rutas y las limitaciones vigentes están al final, en
[Estado del cliente (F0–F4)](#estado-del-cliente-f0f4).

### F1-D1 · Pedido de viaje

`/pasajero/pedir` permite marcar origen y destino en el mapa o elegir una dirección guardada,
estimar distancia y duración, y crear una solicitud de despacho. Mientras hay un origen marcado
muestra cuántos choferes disponibles hay cerca, con los filtros de tipo de vehículo, plazas y
accesibilidad aplicados. La espera de asignación consulta el estado cada 2,5 s y se detiene en
estados terminales.

### F1-E · Mapa de origen y destino

El selector de mapa usa Leaflet con tiles de OpenStreetMap (© OpenStreetMap contributors). Se carga
de forma dinámica dentro de `onMount` (`import('leaflet')`), por lo que Leaflet queda en un chunk
aparte y no forma parte del bundle inicial. Los puntos se dibujan con `circleMarker`, evitando los
assets de iconos por defecto de Leaflet.

El selector permite editar origen o destino tocando el mapa, usar direcciones guardadas o tomar la
ubicación actual. “Usar mi ubicación” sólo consulta `navigator.geolocation` cuando el usuario lo
pide y muestra un mensaje claro si el permiso se rechaza.

El mismo componente se usa con un solo punto (`modo="origen"`) en el reporte de ubicación del
chofer y en el alta de una dirección guardada. Vive en `src/lib/mapa/` y no dentro de una feature,
porque lo comparten cuatro pantallas de tres features distintas.

**Cargar coordenadas a mano es el camino degradado, no el habitual.** Los campos de latitud y
longitud aparecen únicamente cuando el mapa no pudo cargar —sin red, servidor de tiles bloqueado,
un navegador que no lo soporta—, para que la pantalla no quede sin ninguna forma de fijar un
punto.

**Brecha declarada: la interacción con el mapa no tiene cobertura automatizada.** Leaflet funciona
en jsdom, así que en los tests de unidad el mapa se monta de verdad; pero un clic sobre él es un
evento de Leaflet y no del DOM, y su traducción a coordenadas depende del tamaño del contenedor,
que en jsdom es cero. Por eso `solicitud-page.test.ts` y `compartidos-page.test.ts` mockean
Leaflet (`vi.mock('leaflet', () => ({ default: {} }))`) para ejercer el camino degradado y fijar
los puntos por los campos de coordenadas. Lo que queda sin probar es marcar un punto tocando el
mapa: no lo cubre Vitest ni ninguno de los ocho spec de Playwright. Cerrarlo pide un e2e que
interactúe con el mapa en un navegador real.

## Estado del cliente (F0–F4)

El cliente está **funcional sobre los módulos M1–M7** del backend. Cada área vive en su propia
feature de `src/lib/features/`, las rutas sólo componen componentes y las guardias de rol son UX: la
autorización real la valida el servidor en cada pedido.

### Rutas implementadas

- **Sesión**: `/login` y `/registro`. Alta de pasajero o chofer, aviso de registro exitoso, inicio
  de sesión y restauración de sesión.
- **Pasajero**: `/pasajero`, `/pasajero/pedir`, `/pasajero/viaje/[id]`, `/pasajero/historial`,
  `/pasajero/perfil`, `/pasajero/pagos` y `/pasajero/compartidos`. Inicio y viaje activo; pedido con
  direcciones o mapa, con conteo de choferes cerca; seguimiento SSE, código de inicio y
  cancelación; historial con
  calificaciones; perfil; métodos de pago simulados e historial de cobros; cotización e
  incorporación a un viaje compartido.
- **Chofer**: `/chofer`, `/chofer/ofertas`, `/chofer/viaje/[id]`, `/chofer/ubicacion`,
  `/chofer/vehiculos`, `/chofer/documentos`, `/chofer/perfil`, `/chofer/historial`,
  `/chofer/calificaciones`, `/chofer/liquidaciones` y `/chofer/liquidaciones/[id]`. Panel y
  disponibilidad; ofertas del despacho; arribo, inicio y finalización del viaje; reporte de
  ubicación; vehículos y documentación con habilitación; perfil; historial; calificaciones
  registradas; liquidaciones propias con detalle.
- **Operador**: `/operador`, `/operador/viajes/[id]` y `/operador/tarifas`. Colas de viajes y
  solicitudes, detalle y cancelación asistida; historial de órdenes con reintegros y liquidaciones.
- **Administrador**: `/admin` y `/admin/tarifas`. Habilitación de conductores y vehículos, cuentas y
  alta de usuarios; parámetros tarifarios versionados, órdenes, reintegros y liquidaciones.

### Pruebas

```bash
npm run check        # svelte-check + TypeScript estricto
npm run lint         # ESLint
npm test             # Vitest + Testing Library + MSW (jsdom)
npm run format:check # Prettier
npm run build        # build estático con fallback index.html
npm run test:e2e     # Playwright: API en memoria + Vite, o PLAYWRIGHT_BASE_URL
```

Playwright cubre el login por rol, los paneles de administrador y operador, el registro, los métodos
de pago y su historial, las tarifas y liquidaciones según el rol, la incorporación a un viaje
compartido y un viaje completo con calificación. El CI ejecuta `check`, `lint`, `format:check`,
`test` y `build` en `web/`, además de los jobs E2E `e2e-memoria` (API en memoria) y
`e2e-contenedores` (Docker/Nginx).

### Limitaciones conocidas

- **Calificaciones del chofer**: `/chofer/calificaciones` muestra las calificaciones que el conductor
  registró sobre pasajeros al finalizar sus viajes. El backend todavía no expone un endpoint de
  calificaciones recibidas por el chofer, así que esa vista no existe.
- **Incorporación de acompañantes**: la realiza el acompañante autenticado con el enlace o el UUID
  del viaje desde `/pasajero/compartidos` (o `/pasajero/compartidos?viaje=<uuid>`). El pasajero
  principal no puede agregar a otro usuario por identificador: el contrato exige que sea la propia
  cuenta la que cotice y confirme. Sólo se admite mientras el viaje está `asignado` o `arribado`.
