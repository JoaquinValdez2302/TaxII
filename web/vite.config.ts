import tailwindcss from '@tailwindcss/vite';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig, type ProxyOptions } from 'vite';

const API_OBJETIVO = process.env.TAXII_API_URL ?? 'http://localhost:3000';

const PROXY_API: Record<string, ProxyOptions> = {
  '/api': {
    target: API_OBJETIVO,
    changeOrigin: true,
    rewrite: (ruta) => ruta.replace(/^\/api/, ''),
    // SSE: no debe haber buffering ni compresión. El backend ya envía
    // `x-accel-buffering: no`; nos aseguramos de propagarlo por el proxy.
    configure: (proxy) => {
      proxy.on('proxyRes', (respuesta) => {
        const tipo = respuesta.headers['content-type'] ?? '';
        if (tipo.includes('text/event-stream')) {
          respuesta.headers['x-accel-buffering'] = 'no';
          respuesta.headers['cache-control'] = 'no-store';
          delete respuesta.headers['content-length'];
          delete respuesta.headers['content-encoding'];
        }
      });
    }
  }
};

export default defineConfig({
  plugins: [tailwindcss(), sveltekit()],
  server: {
    port: 5173,
    strictPort: true,
    proxy: PROXY_API
  },
  preview: {
    port: 4173,
    strictPort: true,
    proxy: PROXY_API
  }
});
