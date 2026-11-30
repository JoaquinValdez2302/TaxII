import { svelte } from '@sveltejs/vite-plugin-svelte';
import { svelteTesting } from '@testing-library/svelte/vite';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [svelte(), svelteTesting()],
  resolve: {
    alias: {
      $lib: fileURLToPath(new URL('./src/lib', import.meta.url)),
      '$app/navigation': fileURLToPath(
        new URL('./src/test/mocks/app-navigation.ts', import.meta.url)
      ),
      '$app/state': fileURLToPath(new URL('./src/test/mocks/app-state.ts', import.meta.url))
    }
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.{test,spec}.{ts,js}'],
    clearMocks: true,
    restoreMocks: true,
    /**
     * Hilos en lugar de procesos.
     *
     * Por omisión Vitest levanta un proceso nuevo por archivo de test. En esta máquina —el
     * repositorio vive en una carpeta sincronizada por OneDrive y el antivirus revisa cada
     * proceso nuevo— eso costaba más de 30 segundos de arranque por archivo, y con 42 archivos
     * había workers que se agotaban esperando respuesta: no fallaban, no llegaban a correr.
     * Un hilo arranca mucho más barato.
     */
    pool: 'threads',
    /**
     * El límite por omisión son 5 segundos, y en esta máquina el primer test de cada archivo
     * paga el costo de cargar sus módulos: se midieron 4,1 s en uno que pasó y 5,8 s en uno que
     * se cortó. No es lentitud del código —los tests en sí son el 3 % del tiempo de la corrida,
     * contra 52 % de compilación— así que lo que hay que ajustar es el reloj y no el código.
     */
    testTimeout: 20_000,
    hookTimeout: 20_000,
    /**
     * Sin aislamiento por archivo.
     *
     * Con el aislamiento encendido, Vitest reconstruye el grafo de módulos para cada archivo:
     * una corrida medida evaluó 5506 módulos **111.946 veces**, casi 2.900 segundos de trabajo,
     * y los workers que competían por el disco se agotaban esperando respuesta. Con
     * `isolate: false` los módulos se evalúan una vez por worker.
     *
     * No se usa `fileParallelism: false`: se probó y fue peor. Vitest le asigna entonces los 42
     * archivos a un único worker de una sola vez, y ese worker tiene que cargarlos todos antes
     * de contestar; se agota a los 60 segundos y no corre ningún test.
     *
     * Apagar el aislamiento significa que los archivos comparten el registro de módulos, así
     * que todo el estado compartido se restablece a mano en `src/test/setup.ts`: handlers de
     * MSW, caché de consultas, `sessionStorage` y el estado de `$app/state`, más el mock de
     * Leaflet, que es global para que no dependa del orden de ejecución.
     */
    isolate: false
  }
});
