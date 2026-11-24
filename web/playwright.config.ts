import { defineConfig, devices } from '@playwright/test';

const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? 'http://127.0.0.1:5173';
const useContenedores = Boolean(process.env.PLAYWRIGHT_BASE_URL);
const reutilizarServidores = Boolean(process.env.PLAYWRIGHT_REUTILIZAR_SERVIDORES);

// El backend limita los inicios de sesión por IP a `RATE_LIMIT_LOGIN_MAX`, que el
// `.env` local fija en 5 por minuto. La suite entra muchas más veces que eso desde
// 127.0.0.1, así que se sube sólo ese límite para el servidor de pruebas. Playwright
// superpone `env` a `process.env`, de modo que el resto del entorno —y el `.env` que
// carga `scripts/arrancar-memoria.mjs`— sigue intacto.
const entornoBackend: Record<string, string> = {
  RATE_LIMIT_LOGIN_MAX: '100'
};

export default defineConfig({
  testDir: './e2e',
  timeout: 120_000,
  expect: { timeout: 20_000 },
  outputDir: 'test-results',
  fullyParallel: false,
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    viewport: { width: 1280, height: 900 }
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: useContenedores
    ? []
    : [
        {
          command: 'npm run dev:memoria',
          cwd: '..',
          url: 'http://127.0.0.1:3000/health',
          reuseExistingServer: reutilizarServidores,
          timeout: 120_000,
          env: entornoBackend
        },
        {
          command: 'npm run dev',
          url: baseURL,
          reuseExistingServer: reutilizarServidores,
          timeout: 120_000
        }
      ]
});
