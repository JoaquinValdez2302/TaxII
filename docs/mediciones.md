# Informe de medición

> Estado: pendiente de la Fase 2, cuando estén implementadas la versión ingenua y la versión final
> de la tarea pesada (500 choferes enviando ubicación cada 2 segundos).

El informe seguirá el formato exigido:

1. **Hipótesis** escrita antes de medir, con números concretos.
2. **Entorno**: máquina, sistema operativo, versión de Node.js, versión de PostgreSQL, Docker y
   procesos concurrentes.
3. **Comando exacto**, copiable y ejecutable.
4. **Resultados** en tablas para versión ingenua y final: p50, p95 y p99 del endpoint de solicitud,
   tiempo hasta la asignación, pedidos por segundo, lag máximo y p99 del event loop, y memoria.
5. **Conclusión**, indicando si la hipótesis se cumplió.

Cada escenario se ejecutará durante al menos 30 segundos y se repetirá 3 veces.
