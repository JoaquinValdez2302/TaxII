# Bitácora de ataque cruzado

> **Estado: sin registros. La semana de ataque cruzado no se realizó.**
>
> La Fase 3 del enunciado preveía que cada equipo atacara la entrega de otro y documentara los
> intentos acá. Esa instancia no se llevó a cabo en la cursada, así que este documento no tiene
> hallazgos que registrar: está vacío porque no hubo ataques, no porque falten anotarlos.
>
> El trabajo de seguridad que sí se hizo está en otros lugares y no depende de esta fase: los
> catorce archivos de `tests/seguridad/` verifican autorización por rol y por pertenencia al
> recurso en cada módulo, `tests/integracion/identidad-pg.test.js` incluye un caso de inyección
> SQL contra consultas parametrizadas, y las decisiones de autenticación y de sesiones revocables
> están en los ADR 3 y 7.
>
> Si la instancia se realiza, el formato previsto es el de abajo.

Cada intento se registrará con:

- Número y fecha.
- Hipótesis.
- Petición exacta (método, URL, encabezados y cuerpo).
- Resultado esperado.
- Resultado obtenido.
- Veredicto: hallazgo confirmado, defensa efectiva o no concluyente.
- Severidad e impacto cuando sea un hallazgo.

En la sección de respuesta del defensor se registrarán, por cada hallazgo confirmado, la causa
raíz, el commit de corrección, el test que reproduce el ataque y la justificación si se decide no
corregir.
