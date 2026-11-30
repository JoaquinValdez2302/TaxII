# TaxII

Plataforma de viajes compartidos: API en Node.js con PostgreSQL y cliente web en SvelteKit.

Índice:

1. [Levantar la aplicación con Docker](#1-levantar-la-aplicación-con-docker)
2. [Correr los tests](#2-correr-los-tests)
3. [Recorrer la aplicación por consola](#3-recorrer-la-aplicación-por-consola)
4. [Cuentas de prueba](#4-cuentas-de-prueba)
5. [Usar el frontend: realizar un viaje compartido completo](#5-usar-el-frontend-un-viaje-compartido-completo)

---

## 1. Levantar la aplicación con Docker

### Requisitos

| Para | Hace falta |
|---|---|
| Levantar la aplicación | Git, Docker y Docker Compose |
| Correr los tests y el recorrido por consola | además Node.js **22.x** (22.15 o superior, por debajo de la 23) |

Node.js **no hace falta para levantar la aplicación**: el que ejecuta la API viene dentro de la
imagen de Docker. Se necesita sólo para lo que corre fuera de los contenedores — los tests, el
cliente de consola y el frontend en modo desarrollo.

Verificá qué hay instalado:

```bash
git --version
docker --version
docker compose version
node --version
```

El proyecto no instala ninguna de estas tres cosas: si un comando responde que no existe, hay
que instalarlo a mano con los comandos de abajo. Lo que sí se descarga solo es todo lo demás,
y de eso se encarga Docker.

### Instalar lo que falte

**Windows.** `winget` viene con Windows 10 y 11:

```powershell
winget install --id Git.Git -e
winget install --id Docker.DockerDesktop -e
winget install --id CoreyButler.NVMforWindows -e
```

Después, en una consola nueva, la versión de Node que el proyecto declara en `engines`:

```powershell
nvm install 22.15.0
nvm use 22.15.0
```

Docker Desktop hay que abrirlo una vez a mano para que arranque el motor, y pide reiniciar la
máquina en la instalación.

**macOS**, con [Homebrew](https://brew.sh):

```bash
brew install git
brew install --cask docker
brew install node@22
```

Docker Desktop también acá hay que abrirlo una vez para que el motor quede corriendo.

**Debian o Ubuntu:**

```bash
sudo apt-get update && sudo apt-get install -y git curl
curl -fsSL https://get.docker.com | sh
sudo usermod -aG docker $USER
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt-get install -y nodejs
```

Después del `usermod` hay que cerrar sesión y volver a entrar, o `docker` va a pedir `sudo` en
cada comando. Node va por NodeSource y no por `apt-get install nodejs` a secas, porque el de
los repositorios suele ser más viejo que la versión que el proyecto declara.

### Windows: Docker Desktop y WSL 2

Docker Desktop en Windows corre sobre WSL 2. Si `docker compose` falla diciendo que no puede
conectarse al motor, o Docker Desktop se queda en «starting» para siempre, casi siempre se
arregla reiniciando WSL desde PowerShell:

```powershell
wsl --shutdown
```

Y volviendo a abrir Docker Desktop, que tarda unos segundos en levantar el motor. Si vuelve a
pasar:

```powershell
wsl --update
```

Hace falta además que la virtualización esté habilitada en la BIOS o UEFI: sin eso WSL 2 no
arranca y Docker Desktop lo avisa al abrirse. Es el fallo más común en una máquina nueva y no
tiene nada que ver con este proyecto: le pasa a cualquier contenedor.

### Puesta en marcha

```bash
git clone https://github.com/JoaquinValdez2302/TaxII.git
cd TaxII
cp .env.example .env
docker compose up --build -d --wait
```

Cuatro comandos y nada más. El `.env` no lleva ningún valor real: son credenciales locales de
desarrollo, y el archivo sólo hace falta para los tests y el cliente de consola, que corren
fuera de los contenedores. Si lo editás, no subas secretos.

La primera vez tarda varios minutos y descarga unos cientos de megas, porque Docker se trae
`postgres:17-alpine`, `node:22.15-alpine` —para la API y para compilar el frontend— y
`nginx:1.27-alpine`, instala las dependencias de npm **dentro** de las imágenes y compila el
frontend. Nada de eso toca la máquina: queda en la caché de Docker, y los arranques siguientes
tardan segundos.

`--wait` devuelve el control recién cuando la API responde: el contenedor aplica las 22
migraciones y siembra los datos de prueba **antes** de empezar a escuchar, así que «iniciado» no
significa «listo», y sin `--wait` cualquier comando encadenado detrás le pega a un servidor que
todavía no atiende.

Quedan tres contenedores:

| Servicio | Qué es | Dónde |
|---|---|---|
| `taxii-web` | Cliente web servido por Nginx | <http://localhost:4173> |
| `taxii-api` | API | <http://localhost:3000> |
| `taxii-db` | PostgreSQL 17 | `localhost:5432` |

### Comprobar que arrancó bien

```bash
curl http://localhost:3000/health
curl http://localhost:3000/ready
docker compose logs api | tail -5
```

`health` dice que el proceso vive; `ready` dice además que la base responde. En el log tienen
que aparecer las dos líneas de la siembra:

```
Usuarios de prueba sembrados: 6.
Datos de prueba: 2 choferes listos para operar, 2 pasajeros con método de pago.
```

Si están, las seis cuentas de la [sección 4](#4-cuentas-de-prueba) ya existen y el frontend de
<http://localhost:4173> está listo para usarse.

### Detener

```bash
docker compose down      # detiene todo y conserva la base
docker compose down -v   # detiene todo y borra la base
```

El cliente web del contenedor es el único origen que la API acepta por CORS en este modo. Si
vas a levantar el frontend aparte con `npm run dev` (puerto 5173), ese origen ya está en
`CORS_ORIGENES` del `.env`, pero no en el del contenedor: para eso usá `npm start` en el host
en lugar de la API containerizada.

---

## 2. Correr los tests

La suite de integración corre contra PostgreSQL de verdad, **sobre la misma base que usa la
aplicación**. Cada caso crea sus propios conductores y da por sentado que son los únicos
disponibles en el radio, así que los dos choferes de la siembra lo desacomodan. Por eso los
tests se corren sobre una base limpia, sembrada con `NODE_ENV=test`, que aplica las migraciones
y crea las seis cuentas pero no los datos operativos:

```bash
docker compose down -v
docker compose up -d --wait db
npm ci
NODE_ENV=test npm run setup
npm test
```

En PowerShell, la cuarta línea va así:

```powershell
$env:NODE_ENV = 'test'; npm run setup; Remove-Item Env:NODE_ENV
```

Resultado esperado: **551 tests, 0 fallos**. Cubre dominio, integración HTTP, integración contra
PostgreSQL, seguridad y concurrencia. Tarda alrededor de un minuto.

Si no hay una base levantada, los tests que la necesitan se omiten en lugar de fallar y el resto
corre con los adaptadores en memoria.

Para volver a la aplicación completa después de testear:

```bash
docker compose up --build -d --wait
```

## 3. Recorrer la aplicación por consola

La aplicación entera se puede usar sin navegador, con un cliente de consola de 76 comandos.
Sirve para demostrar los siete módulos y la variante de viajes compartidos sin tocar la
interfaz.

Necesita la aplicación levantada ([sección 1](#1-levantar-la-aplicación-con-docker)) y las
dependencias de la raíz instaladas (`npm ci`).

### Recorrido completo, automático

```powershell
.\scripts\recorrido.ps1
```

Recorre los siete módulos, el viaje compartido, el tiempo real y dos demostraciones de
seguridad, sin pedirte que completes nada: cada identificador se captura de la respuesta
anterior. El archivo también se puede pegar entero en PowerShell en lugar de ejecutarlo.

Se puede volver a correr tantas veces como quieras: las cuentas que crea llevan un sufijo al
azar, así que nunca choca con una corrida anterior.

Al terminar imprime los identificadores del viaje, del viaje compartido, del chofer y del
pasajero, y las sesiones que dejó abiertas.

### Comando por comando

[`docs/recorrido-cli.md`](docs/recorrido-cli.md) tiene el mismo recorrido explicado por módulo,
con cada comando listo para copiar. Todos empiezan con `node scripts/taxii.mjs`:

```powershell
node scripts/taxii.mjs sistema salud
node scripts/taxii.mjs login --email passenger1@taxii.test --contrasena Passenger123!
node scripts/taxii.mjs yo
```

Dos cosas que conviene saber antes de empezar:

- Se invoca con `node scripts/taxii.mjs`, no con `npm run cli`: en PowerShell,
  `npm run cli -- --bandera` pierde los argumentos.
- Mantiene varias sesiones abiertas a la vez con `--alias`, y se alterna entre ellas con
  `node scripts/taxii.mjs sesion usar --alias <nombre>`. Eso es lo que permite mostrar una
  carrera o un rechazo de autorización sin cerrar y abrir sesión todo el tiempo.
- Apunta a `http://127.0.0.1:3000`. Para otro servidor: `$env:TAXII_URL="http://otro-host:3000"`.

Para ver la lista de comandos:

```powershell
node scripts/taxii.mjs --ayuda
```

---

## 4. Cuentas de prueba

Las crea la siembra cuando arranca el contenedor de la API. Son datos de desarrollo con
contraseñas publicadas acá: no son credenciales reales y el arranque se niega a sembrarlas con
`NODE_ENV=production`.

| Rol | Email | Contraseña |
|---|---|---|
| Administrador | `admin@taxii.test` | `Admin123!` |
| Operador | `operator@taxii.test` | `Operator123!` |
| Pasajero 1 | `passenger1@taxii.test` | `Passenger123!` |
| Pasajero 2 | `passenger2@taxii.test` | `Passenger456!` |
| Chofer 1 | `driver1@taxii.test` | `Driver123!` |
| Chofer 2 | `driver2@taxii.test` | `Driver456!` |

Las seis entran por <http://localhost:4173> y cada una cae en el panel de su rol.

Los cuatro usuarios que participan de un viaje no arrancan vacíos, así que no hay que completar
ningún formulario de alta antes de probar:

- **Los dos choferes** tienen perfil, un auto de **5 plazas**, licencia, seguro y cédula
  vigentes, conductor y vehículo habilitados por el administrador, y estado `disponible`. La
  documentación se genera al sembrar con diez años de vigencia, así que no caduca entre una
  demostración y la siguiente. El auto de `driver2` además es accesible.
- **Los dos pasajeros** tienen perfil y una tarjeta simulada registrada, que es lo que exige
  pagar un viaje.

Lo único que caduca es la **posición** del chofer: vive 30 segundos (`UBICACION_TTL_MS`) y se
reporta desde la aplicación. Un chofer sin posición vigente no aparece entre los cercanos, así
que el primer paso de cualquier prueba es que el chofer informe dónde está.

Operador y administrador no se pueden crear registrándose: el registro público sólo admite
`pasajero` y `chofer`. Los crea un administrador con sesión abierta, o el comando
`npm run crear-usuario` para el primero de una base nueva.

---

## 5. Usar el frontend: realizar un viaje compartido completo

Un viaje compartido con dos pasajeros y un chofer, de la solicitud al pago. Es el recorrido que
muestra la variante del trabajo.

Abrí <http://localhost:4173> en **tres pestañas** del mismo navegador. La sesión se guarda por
pestaña, así que cada una puede tener una cuenta distinta:

| Pestaña | Cuenta |
|---|---|
| A | `driver1@taxii.test` / `Driver123!` |
| B | `passenger1@taxii.test` / `Passenger123!` |
| C | `passenger2@taxii.test` / `Passenger456!` |

### El chofer se pone en posición

1. **Pestaña A** → `/chofer`. Confirmá que estén marcados **Conectado** y **Disponible para
   viajes**; vienen así de la siembra.
2. Entrá a **Ubicación** (`/chofer/ubicacion`) y apretá **«Usar ubicación simulada (CABA)»**. Ese
   botón fija la posición en el Obelisco y la envía en el mismo clic. «Usar mi ubicación» hace lo
   mismo con el GPS del navegador, si le das permiso.
3. Pasá a **Ofertas** (`/chofer/ofertas`) y dejá la pestaña ahí.

> La posición vence a los 30 segundos. Si más adelante el pasajero pide un viaje y no aparece
> ninguna oferta, volvé a este paso y reenviala.

### El primer pasajero pide el viaje

4. **Pestaña B** → **Pedir viaje** (`/pasajero/pedir`).
5. Tocá el **centro del mapa** para fijar el origen. El mapa abre centrado en el Obelisco, que es
   donde quedó el chofer: así entra dentro del radio de búsqueda de 3 km. En cuanto el origen
   queda marcado, el formulario informa cuántos choferes disponibles hay cerca: tiene que decir
   al menos uno. Si dice ninguno, al chofer le venció la posición — volvé al paso 2.
6. Apretá **«Editar destino»** y tocá otro punto del mapa, a unas cuadras.
7. Elegí **Tipo de vehículo** `auto` y **Plazas** `1`. Pedí una sola plaza: las otras quedan
   libres para el acompañante.
8. **«Pedir viaje»**. La pantalla pasa a *Buscando un conductor…*.

### El chofer acepta

9. **Pestaña A** → la oferta aparece sola en `/chofer/ofertas`. **«Aceptar»**. La pestaña se va al
   detalle del viaje, `/chofer/viaje/<id>`.
10. **Pestaña B** muestra *¡Conductor asignado!* sin que la toques.

### El segundo pasajero se suma

11. **Pestaña B** → entrá al viaje y buscá la tarjeta **«Compartir viaje»**. Apretá **«Copiar
    enlace»**. El enlace es `/pasajero/compartidos?viaje=<id>`; también se ve el UUID del viaje,
    por si preferís pasarlo a mano.
12. **Pestaña C** → pegá ese enlace. El identificador del viaje viene cargado desde el enlace.
13. Marcá origen y destino en el mapa, igual que en los pasos 5 y 6.
14. **«Cotizar»**. Devuelve el desvío, la demora y **cuánto le toca pagar a este acompañante**: la
    tarifa se reparte, no se cobra dos veces.
15. **«Sumarme»**.
16. **Pestaña B** → la tarjeta **«Pasajeros del viaje»** ahora lista a los dos y los lugares
    ocupados, sin recargar.

> El acompañante tiene que sumarse **antes** de que el viaje arranque. Una vez iniciado, el
> sistema rechaza la incorporación.

### El viaje

17. **Pestaña A** → **«Llegué al punto de retiro»**.
18. **Pestaña B** → **«Generar código de verificación»**. Anotá el código: se guarda hasheado, así
    que esa respuesta es la única vez que existe en claro.
19. **Pestaña A** → escribí ese código y apretá **«Iniciar viaje»**. Cinco intentos fallidos
    bloquean el inicio hasta que el pasajero emita uno nuevo.
20. **Pestaña A** → completá **Distancia recorrida (metros)** —por ejemplo `2450`— y, si querés,
    la duración, y apretá **«Finalizar viaje»**.

### El pago

21. **Pestañas B y C** → en el detalle del viaje aparece la orden de cobro de cada pasajero, con
    su parte de la tarifa. Elegí el método de pago y pagá. Cada pasajero paga su orden: son
    independientes.
22. **Pestaña B** → **«Calificar viaje»** cierra el ciclo.
23. El historial de cada pasajero queda en `/pasajero/historial`, y los pagos en
    `/pasajero/pagos`.

El cobro es simulado: no hay pasarela real, ni red, ni transferencia. La API nunca recibe el
número de la tarjeta ni el código de seguridad, sólo un token de prueba.
