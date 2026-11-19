import adapter from '@sveltejs/adapter-static';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';

/** @type {import('@sveltejs/kit').Config} */
const config = {
  preprocess: vitePreprocess(),
  kit: {
    // SPA: una sola página estática con fallback. El backend sirve /api por proxy.
    adapter: adapter({ fallback: 'index.html' }),
    alias: {
      $lib: 'src/lib'
    }
  }
};

export default config;
