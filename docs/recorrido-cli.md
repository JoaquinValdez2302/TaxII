# Recorrido completo por consola

Todos los servicios de TaxII y todas las formas de interactuar con ellos, como comandos
ejecutables. Reemplaza al frontend para la demostración: la sección 1.4 del enunciado acepta una
colección de requests en lugar de interfaz, y esto es esa colección.

Cada comando de este documento fue ejecutado contra un servidor real antes de escribirlo.

> Todo va detrás de `node scripts/taxii.mjs`. Si te cansa escribirlo, en PowerShell:
> `function taxii { node scripts/taxii.mjs @args }` y después `taxii yo`.

---

## 0. Preparación

Con PostgreSQL y Docker:

```powershell
docker compose up -d --wait api
node scripts/taxii.mjs sistema salud
node scripts/taxii.mjs sistema listo
```

Sin nada instalado, en otra terminal:

```powershell
npm run dev:memoria
```

`salud` dice que el proceso vive; `listo` dice además que la base responde. Son endpoints
distintos a propósito: un proceso vivo que todavía no puede atender no debe recibir tráfico.

Contra otro servidor: `$env:TAXII_URL="http://otro-host:3000"`.

---

## 1. Identidad y sesiones (M1)

```powershell
node scripts/taxii.mjs login --email passenger1@taxii.test --contrasena Passenger123!
node scripts/taxii.mjs yo
node scripts/taxii.mjs sesion sesiones
```

El registro público crea la cuenta y deja la sesión abierta. **Sólo admite `pasajero` y `chofer`**:
los roles de operador y administrador no se pueden obtener registrándose, sólo los crea un
administrador. Vale la pena mostrarlo.

```powershell
node scripts/taxii.mjs sesion registro --rol pasajero --email nuevo@test.local --contrasena Pasajero123!
node scripts/taxii.mjs sesion registro --rol operador --email ataque@test.local --contrasena X12345678!
```

El segundo tiene que fallar.

Varias sesiones a la vez, que es lo que permite mostrar una carrera o un rechazo de autorización
sin cerrar y abrir:

```powershell
node scripts/taxii.mjs login --email driver1@taxii.test --contrasena Driver123! --alias chofer
node scripts/taxii.mjs login --email admin@taxii.test --contrasena Admin123! --alias admin
node scripts/taxii.mjs sesion usar --alias chofer
```

El token de acceso dura 15 minutos; el de refresco, 30 días.

```powershell
node scripts/taxii.mjs sesion refrescar
node scripts/taxii.mjs sesion revocar
node scripts/taxii.mjs sesion salir
```

`revocar` cierra **todas** las sesiones de esa cuenta, no sólo la actual.

---

## 2. Administración de cuentas (M1)

```powershell
node scripts/taxii.mjs sesion usar --alias admin
node scripts/taxii.mjs admin usuarios
node scripts/taxii.mjs admin usuarios --rol chofer
node scripts/taxii.mjs admin crear-usuario --email operador2@test.local --contrasena Operador123! --rol operador
node scripts/taxii.mjs admin estado-usuario --usuario <id> --estado bloqueado --motivo "Prueba de bloqueo"
node scripts/taxii.mjs admin estado-usuario --usuario <id> --estado activo --motivo "Reactivacion"
```

---

## 3. Pasajero: perfil, direcciones, preferencias (M2)

```powershell
node scripts/taxii.mjs sesion usar --alias pasajero
node scripts/taxii.mjs pasajero perfil
node scripts/taxii.mjs pasajero perfil --telefono "+54 11 4444-0001"
node scripts/taxii.mjs pasajero estado-cuenta

node scripts/taxii.mjs pasajero direcciones
node scripts/taxii.mjs pasajero direccion-agregar --etiqueta Casa --punto "-34.6037,-58.3816" --direccion "Av. de Mayo 1370" --tipo origen
node scripts/taxii.mjs pasajero direccion-borrar --direccion <id>

node scripts/taxii.mjs pasajero preferencias
node scripts/taxii.mjs pasajero preferencias --tipo-vehiculo auto --canal email --accesible false
```

El perfil de cliente **no existe hasta que se crea**: `pasajero perfil` sin banderas devuelve
`PERFIL_NO_ENCONTRADO` en una cuenta recién registrada, y pasar `--telefono` lo crea. Es el mismo
comportamiento que vería el frontend.

---

## 4. Chofer: alta, documentos y habilitación (M3)

```powershell
node scripts/taxii.mjs sesion usar --alias chofer
node scripts/taxii.mjs chofer perfil --telefono "+54 11 5555-0001"
node scripts/taxii.mjs chofer licencia
node scripts/taxii.mjs chofer vehiculo-agregar --patente AAA123 --marca Toyota --modelo Corolla --anio 2021 --capacidad 4 --tipo auto
node scripts/taxii.mjs chofer documento-vehiculo --vehiculo <id> --tipo seguro
node scripts/taxii.mjs chofer documento-vehiculo --vehiculo <id> --tipo cedula
node scripts/taxii.mjs chofer vehiculos
node scripts/taxii.mjs chofer documentos
```

El tipo de vehículo sólo admite `auto` o `moto`; los documentos del vehículo, sólo `seguro` o
`cedula`. La habilitación la da el administrador, nunca el propio chofer:

```powershell
node scripts/taxii.mjs sesion usar --alias admin
node scripts/taxii.mjs admin conductores
node scripts/taxii.mjs admin vehiculos
node scripts/taxii.mjs admin habilitar-conductor --usuario <id> --motivo "Documentacion completa"
node scripts/taxii.mjs admin habilitar-vehiculo --vehiculo <id> --motivo "Documentacion completa"
node scripts/taxii.mjs chofer revisiones
```

---

## 5. Ubicación (M4)

```powershell
node scripts/taxii.mjs sesion usar --alias chofer
node scripts/taxii.mjs chofer disponibilidad --conectado true --disponible true --vehiculo <id>
node scripts/taxii.mjs chofer ubicacion --punto "-34.6037,-58.3816"
node scripts/taxii.mjs chofer ubicacion
```

Reportar posición **exige estar conectado**: sin `disponibilidad` previa devuelve
`CONDUCTOR_NO_CONECTADO`.

Desde el operador, la búsqueda espacial y la posición de un chofer concreto:

```powershell
node scripts/taxii.mjs sesion usar --alias admin
node scripts/taxii.mjs sistema cercanos --punto "-34.6037,-58.3816" --radio 3000
node scripts/taxii.mjs operador ubicacion-de --usuario <id-del-chofer>
```

---

## 6. Despacho: del pedido a la asignación (M5)

```powershell
node scripts/taxii.mjs sesion usar --alias pasajero
node scripts/taxii.mjs pasajero estimar --origen "-34.6037,-58.3816" --destino "-34.5889,-58.3930"
node scripts/taxii.mjs pasajero cotizar --origen "-34.6037,-58.3816" --destino "-34.5889,-58.3930"
node scripts/taxii.mjs pasajero pedir --origen "-34.6037,-58.3816" --destino "-34.5889,-58.3930"
node scripts/taxii.mjs pasajero mi-solicitud
```

`estimar` calcula distancia y tiempo sin crear nada. `cotizar` agrega el precio y lo persiste con
vencimiento. `pedir` crea la solicitud y emite las ofertas.

```powershell
node scripts/taxii.mjs sesion usar --alias chofer
node scripts/taxii.mjs chofer ofertas
node scripts/taxii.mjs chofer responder --oferta <id> --decision aceptada
node scripts/taxii.mjs chofer responder --oferta <id> --decision rechazada
```

---

## 7. Viaje: el ciclo completo (M6)

```powershell
node scripts/taxii.mjs sesion usar --alias chofer
node scripts/taxii.mjs chofer abrir-viaje --solicitud <id>
node scripts/taxii.mjs chofer arribo --viaje <id>

node scripts/taxii.mjs sesion usar --alias pasajero
node scripts/taxii.mjs pasajero codigo --viaje <id>

node scripts/taxii.mjs sesion usar --alias chofer
node scripts/taxii.mjs chofer iniciar --viaje <id> --codigo 123456
node scripts/taxii.mjs chofer finalizar --viaje <id> --distancia 1949 --duracion 281
```

El código de verificación lo **emite el pasajero**, no el chofer, y se guarda hasheado: ese es el
único momento en que viaja en claro. Sin él el viaje no arranca.

```powershell
node scripts/taxii.mjs chofer calificar --viaje <id> --pasajero <id> --puntaje 5 --comentario "Puntual"
node scripts/taxii.mjs sesion usar --alias pasajero
node scripts/taxii.mjs pasajero calificar --viaje <id> --puntaje 5 --comentario "Muy amable"
node scripts/taxii.mjs pasajero viajes
node scripts/taxii.mjs chofer viajes
```

Las tres formas de cancelar, cada una con sus reglas y su cargo:

```powershell
node scripts/taxii.mjs pasajero cancelar-solicitud --solicitud <id> --motivo "Ya no lo necesito"
node scripts/taxii.mjs pasajero cancelar-viaje --viaje <id> --motivo "Cambio de planes"
node scripts/taxii.mjs chofer cancelar-viaje --viaje <id> --motivo "Problema mecanico"
node scripts/taxii.mjs operador cancelar-viaje --viaje <id> --motivo "Intervencion de soporte"
```

---

## 8. Variante C: viajes compartidos

Con un viaje ya en curso y un segundo pasajero:

```powershell
node scripts/taxii.mjs login --email passenger2@taxii.test --contrasena Passenger456! --alias p2
node scripts/taxii.mjs pasajero perfil --telefono "+54 11 4444-0002"
node scripts/taxii.mjs pasajero compartido-cotizar --viaje <id> --origen "-34.6020,-58.3800" --destino "-34.5900,-58.3920"
node scripts/taxii.mjs pasajero compartido-sumarse --viaje <id> --origen "-34.6020,-58.3800" --destino "-34.5900,-58.3920"
node scripts/taxii.mjs pasajero compartido-pasajeros --viaje <id>
```

La cotización muestra el reparto antes de confirmar: `reglaReparto: "partes_iguales"`,
`importePorPasajero` y `cantidadPasajeros`. La compatibilidad se decide por desvío y demora
máximos, configurables en `VIAJES_COMPARTIDO_DESVIO_MAXIMO_M` y `VIAJES_COMPARTIDO_DEMORA_MAXIMA_S`.

---

## 9. Tarifas y pagos (M7)

```powershell
node scripts/taxii.mjs pasajero metodos-pago
node scripts/taxii.mjs pasajero metodo-agregar --alias "Visa demo"
node scripts/taxii.mjs pasajero metodo-agregar --alias "Rechaza" --token tok_rechazo_0000
node scripts/taxii.mjs pasajero metodo-borrar --metodo <id>
node scripts/taxii.mjs pasajero pagos
node scripts/taxii.mjs pasajero pagar-orden --orden <id> --metodo <id>
```

La API **nunca recibe número de tarjeta ni CVV**: sólo un token opaco de la pasarela simulada, y la
tabla de tokens es cerrada. Los tres válidos son `tok_visa_4242`, `tok_mastercard_5555` y
`tok_rechazo_0000`; este último es un método válido cuyos cobros fallan, para poder demostrarlo.
Cualquier otro token devuelve `METODO_PAGO_INVALIDO`.

```powershell
node scripts/taxii.mjs sesion usar --alias admin
node scripts/taxii.mjs admin parametros
node scripts/taxii.mjs admin ordenes
node scripts/taxii.mjs admin reintegro --orden <id> --importe 500 --motivo "Reclamo del pasajero"
node scripts/taxii.mjs admin liquidaciones
node scripts/taxii.mjs chofer liquidaciones
```

---

## 10. Operador

```powershell
node scripts/taxii.mjs login --email operator@taxii.test --contrasena Operator123! --alias operador
node scripts/taxii.mjs operador viajes
node scripts/taxii.mjs operador solicitudes
node scripts/taxii.mjs operador viaje --viaje <id>
node scripts/taxii.mjs operador transiciones --viaje <id>
node scripts/taxii.mjs operador eventos-solicitud --solicitud <id>
node scripts/taxii.mjs operador reofertar --solicitud <id>
```

---

## 11. Tiempo real

```powershell
node scripts/taxii.mjs sistema seguir --viaje <id>
```

Queda escuchando hasta Ctrl+C. Lo primero que llega es un `snapshot` con el estado completo, y
después cada transición. **Para la demo conviene tener dos terminales**: una escuchando y otra
ejecutando `chofer arribo`, para ver llegar el evento en vivo.

La reconexión sin perder nada:

```powershell
node scripts/taxii.mjs sistema seguir --viaje <id> --desde-evento 3
```

El servidor reenvía lo que el cliente se perdió desde ese identificador. Detalle que vale señalar:
los eventos de **posición no llevan `id`** a propósito, para que no entren en el `Last-Event-ID`;
la posición se recupera por el `snapshot`, no por reenvío.

---

## 12. Lo que hay que mostrar en la defensa

**Idempotencia.** La misma clave dos veces produce un solo efecto:

```powershell
node scripts/taxii.mjs pasajero pedir --origen "-34.6037,-58.3816" --destino "-34.5889,-58.3930" --clave demo-001
node scripts/taxii.mjs pasajero pedir --origen "-34.6037,-58.3816" --destino "-34.5889,-58.3930" --clave demo-001
```

La segunda responde `(respuesta reutilizada por idempotencia)` y no crea una solicitud nueva.

**Autorización por recurso.** Con la sesión del chofer activa, intentar sobre la solicitud del
pasajero:

```powershell
node scripts/taxii.mjs sesion usar --alias chofer
node scripts/taxii.mjs pasajero cancelar-solicitud --solicitud <id-ajeno> --motivo "intento indebido"
```

Tiene que fallar con 403 o 404, nunca devolver el recurso.

**Ubicación ajena.** Un pasajero que no es el del viaje no puede ver dónde está el chofer:

```powershell
node scripts/taxii.mjs sesion usar --alias pasajero
node scripts/taxii.mjs operador ubicacion-de --usuario <id-del-chofer>
```

**La carrera de asignación.** No va por el CLI sino por el test, que es donde se ve el dato final:

```powershell
node --test --test-reporter=spec --test-name-pattern="Q-1" tests/concurrencia/asignacion.test.js
```

Cincuenta conductores aceptan la misma solicitud en paralelo y gana exactamente uno; los otros
cuarenta y nueve reciben 409 y vuelven a `disponible`, ninguno queda trabado en `reservado`.

**La tarea pesada.**

```powershell
node scripts/carga.mjs --url http://127.0.0.1:3000 --choferes 500 --pasajeros 500 --duracion-segundos 180 --plazo 240 --timeout-peticion 120 --repeticiones 3 --salida docs/mediciones/datos/lotes.json
node scripts/informe-mediciones.mjs
```

---

## Encadenar comandos

`--crudo` imprime sólo el cuerpo, para scripts:

```powershell
$sol = (node scripts/taxii.mjs pasajero pedir --origen "-34.6037,-58.3816" --destino "-34.5889,-58.3930" --crudo | ConvertFrom-Json).solicitud.id
node scripts/taxii.mjs operador eventos-solicitud --solicitud $sol
```

Un recorrido completo ya automatizado, con narración paso a paso, está en `npm run demo`.
