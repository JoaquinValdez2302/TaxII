# =============================================================================
#  TaxII - Recorrido completo de la aplicacion por consola
# =============================================================================
#
#  Pega este archivo entero en PowerShell, o ejecutalo con:
#      .\scripts\recorrido.ps1
#
#  Recorre los siete modulos, la variante C de viajes compartidos, el tiempo
#  real y las dos demostraciones de seguridad, sin pedirte que completes nada:
#  cada identificador se captura de la respuesta anterior.
#
#  Antes de empezar necesitas el servidor arriba, en otra terminal:
#      docker compose up -d --wait api      (con PostgreSQL)
#      npm run dev:memoria                  (sin nada instalado)
#
#  Se puede volver a correr tantas veces como quieras: las cuentas que crea
#  llevan un sufijo al azar, asi que nunca choca con una corrida anterior.
# =============================================================================

$ErrorActionPreference = 'Stop'
# Los acentos del cliente salen mal si la consola no esta en UTF-8.
try { [Console]::OutputEncoding = [Text.Encoding]::UTF8 } catch { }

$base = if ($env:TAXII_URL) { $env:TAXII_URL } else { 'http://127.0.0.1:3000' }

function Titulo($texto) { Write-Host "`n=== $texto ===" -ForegroundColor Cyan }
function Dato($texto)   { Write-Host "    $texto" -ForegroundColor Green }
function Nota($texto)   { Write-Host "    $texto" -ForegroundColor DarkGray }

# Toda llamada al cliente pasa por aca.
#
# El detalle que importa: con $ErrorActionPreference = 'Stop', PowerShell
# convierte cualquier linea que un programa externo escriba por error estandar
# en un error terminante. Eso rompe justamente las demostraciones de seguridad,
# donde el rechazo del servidor ES el resultado buscado. Por eso adentro se
# baja a 'Continue' y el control de flujo queda en $LASTEXITCODE, que es el
# unico indicador confiable de si un programa externo funciono.
function EjecutarCliente([string[]]$argumentos) {
  $anterior = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try {
    $texto = & node scripts/taxii.mjs @argumentos 2>&1 | ForEach-Object { [string]$_ }
    return [pscustomobject]@{ Texto = ($texto -join "`n"); Codigo = $LASTEXITCODE }
  } finally {
    $ErrorActionPreference = $anterior
  }
}

# Devuelve el cuerpo ya convertido a objeto. Si falla, muestra el error del
# servidor y corta: seguir adelante solo encadena errores peores.
function Taxii {
  $r = EjecutarCliente ($args + '--crudo')
  if ($r.Codigo -ne 0) {
    Write-Host $r.Texto -ForegroundColor Red
    throw "Fallo: taxii $($args -join ' ')"
  }
  return ($r.Texto | ConvertFrom-Json)
}

# Para los comandos que imprimen texto y no JSON, como cambiar de sesion.
function TaxiiMudo {
  $r = EjecutarCliente $args
  if ($r.Codigo -ne 0) {
    Write-Host $r.Texto -ForegroundColor Red
    throw "Fallo: taxii $($args -join ' ')"
  }
}

# Para los que esperamos que fallen: devuelve el texto del error del servidor.
function TaxiiDebeFallar {
  $r = EjecutarCliente $args
  if ($r.Codigo -eq 0) { throw "Esto tendria que haber fallado: taxii $($args -join ' ')" }
  return $r.Texto
}

$s = Get-Random -Minimum 1000 -Maximum 99999

# -----------------------------------------------------------------------------
Titulo "0. El servidor responde"
# /health dice que el proceso vive. /ready dice ademas que la base contesta.
# Son endpoints distintos a proposito: un proceso vivo que todavia no puede
# atender no debe recibir trafico.
# -----------------------------------------------------------------------------
$salud = Taxii sistema salud
Dato "servidor $base, vivo hace $($salud.uptimeSegundos) s"
$listo = Taxii sistema listo
Dato "estado: $($listo.estado)"

# -----------------------------------------------------------------------------
Titulo "1. Identidad: registro, sesiones y roles"
# El registro publico solo admite pasajero y chofer. Los roles de operador y
# administrador no se obtienen registrandose: los crea un administrador.
# -----------------------------------------------------------------------------
Taxii login --email admin@taxii.test --contrasena 'Admin123!' --alias admin | Out-Null
Dato "administrador adentro"

$errorRol = TaxiiDebeFallar sesion registro --rol operador --email "ataque$s@taxii.local" --contrasena 'Ataque123!'
if ($errorRol -match 'ROL|400|inval') { Dato "registro publico como operador: rechazado, como debe ser" }
else { Nota "revisar: el registro de operador no fallo por rol" }

# -----------------------------------------------------------------------------
Titulo "2. Alta del chofer: perfil, licencia, vehiculo y documentos"
# -----------------------------------------------------------------------------
Taxii sesion registro --rol chofer --email "chofer$s@taxii.local" --contrasena 'Chofer123!' --alias chofer | Out-Null
$chofer = (Taxii yo).usuario.id
Dato "chofer $chofer"

Taxii chofer perfil --telefono "+54 11 5555-0001" --biografia "Diez anios manejando" | Out-Null
Taxii chofer licencia | Out-Null
$vehiculo = (Taxii chofer vehiculo-agregar --patente "TX$s" --marca Toyota --modelo Corolla --anio 2021 --capacidad 4 --tipo auto).vehiculo.id
Dato "vehiculo $vehiculo"
# Los documentos del vehiculo solo admiten estos dos tipos.
Taxii chofer documento-vehiculo --vehiculo $vehiculo --tipo seguro | Out-Null
Taxii chofer documento-vehiculo --vehiculo $vehiculo --tipo cedula | Out-Null
Dato "licencia, seguro y cedula cargados"

# -----------------------------------------------------------------------------
Titulo "3. Habilitacion: la da el administrador, nunca el propio chofer"
# -----------------------------------------------------------------------------
TaxiiMudo sesion usar --alias admin
$cola = Taxii admin conductores
Dato "conductores esperando revision: $($cola.conductores.Count)"
Taxii admin habilitar-conductor --usuario $chofer --motivo "Documentacion completa" | Out-Null
Taxii admin habilitar-vehiculo --vehiculo $vehiculo --motivo "Documentacion completa" | Out-Null
Dato "conductor y vehiculo habilitados"

# -----------------------------------------------------------------------------
Titulo "4. Ubicacion: conectarse y reportar posicion"
# Reportar posicion exige estar conectado: sin disponibilidad previa el
# servidor contesta CONDUCTOR_NO_CONECTADO.
# -----------------------------------------------------------------------------
TaxiiMudo sesion usar --alias chofer
Taxii chofer disponibilidad --conectado true --disponible true --vehiculo $vehiculo | Out-Null
Taxii chofer ubicacion --punto "-34.6037,-58.3816" | Out-Null
$pos = Taxii chofer ubicacion
Dato "posicion registrada en $($pos.posicion.latitud), $($pos.posicion.longitud)"

TaxiiMudo sesion usar --alias admin
$cercanos = Taxii sistema cercanos --punto "-34.6037,-58.3816" --radio 3000
Dato "conductores cercanos a ese punto: $($cercanos.candidatos.Count)"

# -----------------------------------------------------------------------------
Titulo "5. Pasajero: perfil, direcciones, preferencias y pago"
# El perfil de cliente no existe hasta que se crea: en una cuenta recien
# registrada la primera consulta devuelve PERFIL_NO_ENCONTRADO.
# -----------------------------------------------------------------------------
Taxii sesion registro --rol pasajero --email "pasajero$s@taxii.local" --contrasena 'Pasajero123!' --alias pasajero | Out-Null
$pasajero = (Taxii yo).usuario.id
Dato "pasajero $pasajero"

Taxii pasajero perfil --telefono "+54 11 4444-0001" | Out-Null
Taxii pasajero preferencias --tipo-vehiculo auto --canal email --accesible false | Out-Null
$direccion = (Taxii pasajero direccion-agregar --etiqueta Casa --punto "-34.6037,-58.3816" --direccion "Av. de Mayo 1370" --tipo origen).direccion.id
Dato "direccion frecuente $direccion"

# La API nunca recibe numero de tarjeta ni CVV, solo un token opaco. La
# pasarela simulada tiene una tabla cerrada: tok_visa_4242, tok_mastercard_5555
# y tok_rechazo_0000, este ultimo valido pero con cobros que fallan.
$metodo = (Taxii pasajero metodo-agregar --alias "Visa demo").metodo.id
Dato "metodo de pago $metodo terminado en $((Taxii pasajero metodos-pago).metodos[0].ultimos4)"

# -----------------------------------------------------------------------------
Titulo "6. Despacho: estimar, cotizar y pedir"
# estimar calcula distancia y tiempo sin crear nada. cotizar agrega el precio y
# lo persiste con vencimiento. pedir crea la solicitud y emite las ofertas.
# -----------------------------------------------------------------------------
$est = Taxii pasajero estimar --origen "-34.6037,-58.3816" --destino "-34.5889,-58.3930"
Dato "estimacion: $($est.estimacion.distanciaMetros) m en $($est.estimacion.duracionSegundos) s"
$cot = Taxii pasajero cotizar --origen "-34.6037,-58.3816" --destino "-34.5889,-58.3930"
Dato "cotizacion: $($cot.cotizacion.importe) $($cot.cotizacion.moneda)"

$solicitud = (Taxii pasajero pedir --origen "-34.6037,-58.3816" --destino "-34.5889,-58.3930").solicitud.id
Dato "solicitud $solicitud"

TaxiiMudo sesion usar --alias chofer
Start-Sleep -Milliseconds 500
$oferta = (Taxii chofer ofertas).ofertas[0].id
Dato "oferta recibida $oferta"
Taxii chofer responder --oferta $oferta --decision aceptada | Out-Null
Dato "oferta aceptada"

# -----------------------------------------------------------------------------
Titulo "7. Viaje: el ciclo completo"
# El codigo de verificacion lo emite el PASAJERO, no el chofer, y se guarda
# hasheado: ese es el unico momento en que viaja en claro. Sin el no arranca.
# -----------------------------------------------------------------------------
$viaje = (Taxii chofer abrir-viaje --solicitud $solicitud).viaje.id
Dato "viaje $viaje"
Taxii chofer arribo --viaje $viaje | Out-Null
Dato "chofer en el punto de encuentro"

TaxiiMudo sesion usar --alias pasajero
$codigo = (Taxii pasajero codigo --viaje $viaje).codigoVerificacion
Dato "codigo emitido por el pasajero: $codigo"

TaxiiMudo sesion usar --alias chofer
Taxii chofer iniciar --viaje $viaje --codigo $codigo | Out-Null
Dato "viaje en curso"
Taxii chofer finalizar --viaje $viaje --distancia 1949 --duracion 281 | Out-Null
Dato "viaje finalizado"

Taxii chofer calificar --viaje $viaje --pasajero $pasajero --puntaje 5 --comentario "Puntual" | Out-Null
TaxiiMudo sesion usar --alias pasajero
Taxii pasajero calificar --viaje $viaje --puntaje 5 --comentario "Muy amable" | Out-Null
Dato "calificaciones mutuas registradas"

# -----------------------------------------------------------------------------
Titulo "8. Tarifas: la orden y su cobro simulado"
# -----------------------------------------------------------------------------
$pagos = Taxii pasajero pagos
$orden = $pagos.ordenes[0].id
Dato "orden $orden en estado $($pagos.ordenes[0].estado)"
Taxii pasajero pagar-orden --orden $orden --metodo $metodo | Out-Null
Dato "orden cobrada con la pasarela simulada"
$historial = Taxii pasajero viajes
Dato "viajes del pasajero: $($historial.viajes.Count)"

# -----------------------------------------------------------------------------
Titulo "9. Variante C: viajes compartidos"
# Se arma un segundo viaje y se le suma otro pasajero en marcha. La cotizacion
# muestra el reparto ANTES de confirmar, que es lo que exige la seccion 6.7.
# -----------------------------------------------------------------------------
TaxiiMudo sesion usar --alias chofer
Taxii chofer disponibilidad --conectado true --disponible true --vehiculo $vehiculo | Out-Null
Taxii chofer ubicacion --punto "-34.6037,-58.3816" | Out-Null

TaxiiMudo sesion usar --alias pasajero
$solicitud2 = (Taxii pasajero pedir --origen "-34.6037,-58.3816" --destino "-34.5889,-58.3930" --plazas 1).solicitud.id
TaxiiMudo sesion usar --alias chofer
Start-Sleep -Milliseconds 500
$oferta2 = (Taxii chofer ofertas).ofertas[0].id
Taxii chofer responder --oferta $oferta2 --decision aceptada | Out-Null
$viaje2 = (Taxii chofer abrir-viaje --solicitud $solicitud2).viaje.id
Dato "segundo viaje $viaje2, en curso"

Taxii sesion registro --rol pasajero --email "acompanante$s@taxii.local" --contrasena 'Pasajero123!' --alias acompanante | Out-Null
Taxii pasajero perfil --telefono "+54 11 4444-0002" | Out-Null
$cotC = Taxii pasajero compartido-cotizar --viaje $viaje2 --origen "-34.6020,-58.3800" --destino "-34.5900,-58.3920"
Dato "reparto: $($cotC.cotizacion.reglaReparto), $($cotC.cotizacion.detalle.importePorPasajero) por cabeza entre $($cotC.cotizacion.detalle.cantidadPasajeros)"
Taxii pasajero compartido-sumarse --viaje $viaje2 --origen "-34.6020,-58.3800" --destino "-34.5900,-58.3920" | Out-Null
$abordo = Taxii pasajero compartido-pasajeros --viaje $viaje2
Dato "pasajeros a bordo: $($abordo.pasajeros.Count)"

# -----------------------------------------------------------------------------
Titulo "10. Tiempo real: el flujo SSE"
# Se escucha en segundo plano mientras el chofer cambia el estado, para ver
# llegar el evento. Lo primero que llega siempre es un snapshot completo.
# -----------------------------------------------------------------------------
$registro = Join-Path $env:TEMP "taxii-sse-$s.log"
$escucha = Start-Process -FilePath node `
  -ArgumentList 'scripts/taxii.mjs','sistema','seguir','--viaje',$viaje2 `
  -NoNewWindow -PassThru -RedirectStandardOutput $registro
Start-Sleep -Seconds 2
TaxiiMudo sesion usar --alias chofer
Taxii chofer arribo --viaje $viaje2 | Out-Null
Start-Sleep -Seconds 2
Stop-Process -Id $escucha.Id -ErrorAction SilentlyContinue
Get-Content $registro | Select-Object -First 12 | ForEach-Object { Nota $_ }
Remove-Item $registro -ErrorAction SilentlyContinue

# -----------------------------------------------------------------------------
Titulo "11. Operador: mesa de ayuda"
# -----------------------------------------------------------------------------
Taxii login --email operator@taxii.test --contrasena 'Operator123!' --alias operador | Out-Null
$enCurso = Taxii operador viajes
Dato "viajes en curso: $($enCurso.viajes.Count)"
$cola2 = Taxii operador solicitudes
Dato "solicitudes en la cola: $($cola2.solicitudes.Count)"
$trans = Taxii operador transiciones --viaje $viaje2
Dato "transiciones del viaje 2: $($trans.transiciones.Count)"
$eventos = Taxii operador eventos-solicitud --solicitud $solicitud2
Dato "eventos de la solicitud 2: $($eventos.eventos.Count)"

# -----------------------------------------------------------------------------
Titulo "12. Seguridad: idempotencia y autorizacion por recurso"
# -----------------------------------------------------------------------------
# Se usa un pasajero nuevo a proposito: los dos anteriores tienen viajes en
# curso, y un cliente no puede tener dos solicitudes activas a la vez. Esa
# regla la impone un indice unico parcial en la base, no una comprobacion en
# el codigo, asi que aguanta aunque lleguen dos pedidos al mismo tiempo.
Taxii sesion registro --rol pasajero --email "idempotente$s@taxii.local" --contrasena 'Pasajero123!' --alias idempotente | Out-Null
Taxii pasajero perfil --telefono "+54 11 4444-0003" | Out-Null
$clave = "recorrido-$s"
Taxii pasajero pedir --origen "-34.6100,-58.3900" --destino "-34.5800,-58.4000" --clave $clave | Out-Null
$repetida = EjecutarCliente @('pasajero','pedir','--origen','-34.6100,-58.3900','--destino','-34.5800,-58.4000','--clave',$clave)
if ($repetida.Texto -match 'reutilizada') { Dato "idempotencia: la misma clave devolvio la respuesta guardada, sin crear otra solicitud" }
else { Nota "revisar: la repeticion no se marco como reutilizada" }

# Dos solicitudes activas del mismo cliente: la segunda tiene que rebotar.
$dosActivas = TaxiiDebeFallar pasajero pedir --origen "-34.6200,-58.3700" --destino "-34.5700,-58.4100"
if ($dosActivas -match 'SOLICITUD_ACTIVA') { Dato "un cliente no puede tener dos solicitudes activas: rechazado por indice unico" }
else { Nota "revisar: la segunda solicitud no devolvio SOLICITUD_ACTIVA" }

# El chofer intenta cancelar la solicitud de otro. Tiene que fallar.
TaxiiMudo sesion usar --alias chofer
$ajeno = TaxiiDebeFallar pasajero cancelar-solicitud --solicitud $solicitud2 --motivo "intento indebido"
if ($ajeno -match '40[134]') { Dato "autorizacion por recurso: la solicitud ajena fue rechazada" }
else { Nota "revisar: el acceso ajeno no devolvio 401, 403 ni 404" }

# -----------------------------------------------------------------------------
Titulo "13. Cierre"
# -----------------------------------------------------------------------------
TaxiiMudo sesion usar --alias operador
Taxii operador cancelar-viaje --viaje $viaje2 --motivo "Cierre del recorrido de demostracion" | Out-Null
Dato "viaje 2 cancelado por el operador"

Write-Host ""
Write-Host "Recorrido completo." -ForegroundColor Cyan
Write-Host "  Viaje finalizado y cobrado : $viaje"
Write-Host "  Viaje compartido           : $viaje2"
Write-Host "  Chofer                     : $chofer"
Write-Host "  Pasajero                   : $pasajero"
Write-Host ""
Write-Host "Sesiones abiertas (se alternan con: node scripts/taxii.mjs sesion usar --alias <nombre>)"
Write-Host (EjecutarCliente @('sesion','sesiones')).Texto
Write-Host ""
Write-Host "Lo que no entra aca porque no es una interaccion de usuario:" -ForegroundColor DarkGray
Write-Host "  La carrera de 50 aceptaciones simultaneas:" -ForegroundColor DarkGray
Write-Host "    node --test --test-reporter=spec --test-name-pattern=`"Q-1`" tests/concurrencia/asignacion.test.js" -ForegroundColor DarkGray
Write-Host "  La tarea pesada con 500 choferes:" -ForegroundColor DarkGray
Write-Host "    node scripts/carga.mjs --url $base --choferes 500 --pasajeros 500 --duracion-segundos 180 --plazo 240 --timeout-peticion 120 --repeticiones 3 --salida docs/mediciones/datos/lotes.json" -ForegroundColor DarkGray
