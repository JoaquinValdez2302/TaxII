import js from '@eslint/js';
import globals from 'globals';

export default [
  {
    // `web/` es un proyecto npm aparte y lo lintea su propio job `web` de CI, con sus
    // dependencias. El job de backend corre sólo con las de la raíz, así que este lint no
    // debe entrar en `web/` ni resolver su configuración.
    ignores: ['node_modules/**', 'coverage/**', 'web/**'],
  },
  js.configs.recommended,
  {
    // Los `.mjs` entran acá porque ESLint 9 los lintea de todos modos: sin este glob reciben
    // las reglas de `recommended` pero no los globals de Node, así que `process` y `console`
    // quedaban como no definidos en los scripts de `scripts/`.
    files: ['**/*.js', '**/*.mjs'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: {
        ...globals.node,
      },
    },
    rules: {
      'no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      'no-console': 'off',
      eqeqeq: ['error', 'always'],
      'prefer-const': 'error',
      'no-var': 'error',
    },
  },
];
