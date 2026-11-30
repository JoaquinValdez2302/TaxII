# ADR 1: Adopción de ECMAScript Modules (ESM) como sistema de módulos

- **Estado:** Aceptado
- **Fecha:** 17 de octubre de 2026
- **Participantes:** Lucas Rabinovich, Ian Gabriel Hakanson, Joaquín Rubén Valdez

> **Nota de formato.** Este ADR existió primero como PDF. Se transcribió a Markdown el 30 de
> noviembre de 2026 para que fuera editable y revisable en el repositorio como los demás. El
> contenido es el del PDF; lo único agregado es la sección «Estado de la decisión al 30/11/2026»
> del final, que registra cómo quedó aplicada la decisión. El PDF queda como copia histórica.

## Contexto

El backend del sistema se desarrolla sobre Node.js 22 LTS, utilizando Express y una arquitectura
hexagonal estricta. Necesitamos definir un sistema estándar y unificado para la importación y
exportación de componentes, controladores, casos de uso y adaptadores en todo el proyecto. El
enunciado del trabajo práctico exige declarar formalmente si se utilizará CommonJS
(`require`/`module.exports`) o ECMAScript Modules (`import`/`export`), prohibiendo explícitamente
mezclar ambos sistemas sin una explicación justificada.

## Opciones consideradas

### 1. CommonJS (CJS)

- **Ventajas:** es el sistema tradicional de Node.js; no presenta fricción al importar librerías
  de terceros antiguas y dispone de forma global y nativa de las variables de ruta `__dirname` y
  `__filename`.
- **Desventajas:** está desactualizado respecto del estándar oficial de JavaScript para módulos
  (ESM); carece de soporte nativo para Top-Level Await, lo que complica la inicialización
  asincrónica limpia de conexiones y migraciones de bases de datos; y ofrece menor compatibilidad
  con herramientas modernas de optimización y análisis estático (tree-shaking).

### 2. ECMAScript Modules (ESM)

- **Ventajas:** es el estándar oficial moderno de JavaScript, unificado con los navegadores;
  soporta de forma nativa Top-Level Await, permitiendo inicializar conexiones a bases de datos o
  aplicar configuraciones asincrónicas directamente en el nivel superior del archivo de arranque;
  y mejora el análisis estático y la integración con herramientas modernas de desarrollo.
- **Desventajas:**
  - *Ausencia nativa de variables de entorno de ruta:* no dispone nativamente de `__dirname` ni
    `__filename`, exigiendo agregar código repetitivo utilizando `import.meta.url` y las funciones
    del módulo nativo `node:url` para resolver rutas absolutas de archivos de configuración o
    recursos locales.
  - *Fricción de interoperabilidad en librerías CJS:* algunas dependencias de terceros antiguas
    que sólo fueron empaquetadas para CommonJS pueden presentar comportamientos impredecibles con
    las exportaciones por defecto, requiriendo sintaxis especiales como `import * as ...` o
    adaptaciones puntuales.

## Decisión

Se decide adoptar **ECMAScript Modules (ESM)** como el sistema de módulos oficial para todo el
proyecto, configurándolo en el archivo `package.json` (`"type": "module"`).

## Consecuencias

- **Lo que gana el sistema:** un código totalmente alineado con los estándares modernos de
  JavaScript, capacidad de utilizar Top-Level Await para manejar de forma limpia el ciclo de vida
  y la conexión inicial a la base de datos, y una consistencia total en la sintaxis de importación
  en todo el backend.
- **Lo que pierde el sistema:** se pierde la disponibilidad global e inmediata de variables
  utilitarias de rutas como `__dirname`.
- **Qué queda más difícil de ahora en adelante:** resolver rutas locales de archivos, al requerir
  el patrón con `import.meta.url`, e integrar dependencias de terceros antiguas que sólo provean
  soporte para CommonJS sin exportaciones nombradas claras.

## Qué nos haría cambiar de decisión

Una regresión crítica de compatibilidad o fallas generalizadas de interoperabilidad con librerías
nativas o del ecosistema de Node.js que impidan el correcto funcionamiento del empaquetado o de la
ejecución de la suite de tests automatizados bajo ESM.

## Estado de la decisión al 30/11/2026

La decisión se aplicó sin excepciones y no hubo que revisarla:

- `package.json` declara `"type": "module"` y `engines` fija `>=22.15.0 <23`.
- No queda ningún `require(` ni `module.exports` en `src/`: todo el backend, los tests y los
  scripts usan `import`/`export`.
- El Top-Level Await se usa efectivamente en los puntos de arranque (`src/servidor.js`,
  `src/setup.js`, `src/seed.js`), que esperan migraciones y siembra antes de escuchar.
- La fricción anticipada apareció donde se esperaba y se resolvió como estaba previsto: el
  registro de OpenTelemetry se carga con `node --import ./src/infra/observabilidad/otel-registro.mjs`
  antes del servidor, porque la instrumentación tiene que correr antes de que se importe Express.
