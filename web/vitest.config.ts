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
    hookTimeout: 20_000
    /**
     * El aislamiento por archivo queda encendido, que es lo que Vitest hace por omisión. No
     * agregar `isolate: false` acá: se probó y rompe seis archivos de test.
     *
     * Con el aislamiento apagado los archivos comparten un único registro de módulos, y
     * `$lib/auth/sesion.svelte.js` y `$lib/api/sse.js` están mockeados por cuatro y cinco
     * archivos respectivamente. Esos `vi.mock` pasan entonces a competir entre sí: el módulo se
     * evalúa una vez y la versión que queda —la real o la falsa— la decide el orden de
     * ejecución. Se midió: 11 tests en 4 archivos leyendo una instancia distinta de la que su
     * propio archivo preparó, y `identidad/queries.test.ts` viendo dos objetos `sesion` a la
     * vez. `clearMocks` y `restoreMocks` no alcanzan, porque restablecen espías y no el
     * registro de módulos.
     *
     * Si en alguna máquina la corrida con aislamiento resulta lenta, el problema está en esa
     * máquina —en la nuestra, la carpeta sincronizada y el antivirus— y se arregla ahí. En CI,
     * con aislamiento, la suite entera tarda menos de un minuto.
     */
  }
});
