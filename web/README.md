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

## Notas para la siguiente fase

`src/lib/api/http.ts` y `src/lib/api/sse.ts` ya exponen las piezas que usarán las features.
`sesion.svelte.ts` mantiene el usuario reactivo y `guardas.ts` ofrece helpers para futuros grupos
de rutas (`/pasajero`, `/chofer`, etc.). Las consultas de cada feature deberán definir sus claves de
TanStack Query e invalidar después de las mutaciones.

### F1-D1 · Pedido de viaje

`/pasajero/pedir` permite elegir direcciones guardadas, marcar puntos en el mapa o ingresar
coordenadas manuales, estimar distancia y duración, y crear una solicitud de despacho. La espera de
asignación consulta el estado cada 2,5 s y se detiene en estados terminales.

### F1-E · Mapa de origen y destino

El selector de mapa usa Leaflet con tiles de OpenStreetMap (© OpenStreetMap contributors). Se carga
de forma dinámica dentro de `onMount` (`import('leaflet')`), por lo que Leaflet queda en un chunk
aparte y no forma parte del bundle inicial. Los puntos se dibujan con `circleMarker`, evitando los
assets de iconos por defecto de Leaflet.

El selector permite editar origen o destino, tocando el mapa, usar direcciones guardadas o completar
latitud/longitud a mano. “Usar mi ubicación” sólo consulta `navigator.geolocation` cuando el usuario
lo pide y muestra un mensaje claro si el permiso se rechaza. Si la carga del mapa falla, el formulario
mantiene intactos los campos manuales y muestra un aviso de fallback.
