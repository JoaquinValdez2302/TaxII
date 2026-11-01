# Matriz de trazabilidad — Incremento M3

M1/M2 ya contaban con casos de uso y pruebas. Se inicia la matriz formal con M3;
los demás módulos se incorporarán durante las siguientes fases.

| Requisito | Operación OpenAPI | Regla / caso de uso | Pruebas |
|---|---|---|---|
| RF-3.1 | `PUT/GET /conductores/me`, `GET /conductores/{usuarioId}` | `crearOActualizarPerfil`, `obtenerPerfil`, propiedad del recurso | `tests/integracion/conductores.test.js` (flujo, roles) |
| RF-3.2 | `POST/GET /conductores/me/vehiculos`, `PATCH /conductores/me/vehiculos/{vehiculoId}` | Patente única, capacidad auto/moto, revalidación | `tests/dominio/conductores/valores.test.js`; integración M3 |
| RF-3.3 | `PUT /conductores/me/documentos/licencia`, `PUT /conductores/me/vehiculos/{vehiculoId}/documentos/{tipo}` | Metadata y vencimiento, invalidación de aprobación | Integración M3 (documentos, suspensión, reenvío) |
| RF-3.4 | `PATCH /conductores/{usuarioId}/habilitacion`, `PATCH /conductores/vehiculos/{vehiculoId}/habilitacion` | Sólo administrador, motivo y auditoría | Integración M3 (aprobación anticipada, roles, revisiones) |
| RF-3.5 | `PUT /conductores/me/disponibilidad`; puertos `evaluarCandidato`, `reservar`, `ocupar` | No participar sin identidad, vehículo y documentos aprobados/vigentes | Integración M3 (flujo y suspensión) |
| RF-3.6 | `PUT /conductores/me/disponibilidad` | Estados operativos, exclusión de reservado/ocupado, liberación segura | Integración M3 (50 reservas, ocupado, liberación) |
| RF-3.7 | `POST/GET /conductores/me/calificaciones` | M6 confirma viaje finalizado y participantes; unicidad por pasajero | Integración M3 (viaje compartido, duplicados, 503) |

## Límite de evidencia

- Las pruebas en memoria y HTTP no sustituyen a las pruebas PostgreSQL. Estas últimas
  requieren `DATABASE_URL` y quedan disponibles en `tests/integracion/conductores-pg.test.js`.
- La carrera de **asignación de viaje** (50 aceptaciones de choferes diferentes sobre
  una misma solicitud) corresponde a M5 y todavía no está implementada.
- La carrera del **último asiento compartido** pertenece a la variante C/M6, pendiente.
- Los endpoints de M3 no emiten eventos RabbitMQ todavía; se incorporarán al integrar TP2.
