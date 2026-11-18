#!/usr/bin/env bash
set -euo pipefail

RAIZ="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$RAIZ"

MODO="dev"
RESET=0
SEMBRAR=0
INSTALAR=0
SOLO_PREPARAR=0
SIN_DB=0
MOTOR="${MOTOR:-auto}"

uso() {
  cat <<'TXT'
Uso: ./scripts/iniciar.sh [opciones]

Prepara el entorno, levanta PostgreSQL, aplica migraciones, siembra los datos
de prueba la primera vez y arranca la API.

Opciones:
  --reset        Borra el volumen de la base y vuelve a sembrar (destructivo).
  --seed         Fuerza la ejecución de migraciones + datos de prueba.
  --install      Fuerza npm ci aunque exista node_modules.
  --prod         Arranca con npm start en lugar de npm run dev.
  --prepare      Prepara todo pero no inicia la API (útil para CI o verificación).
  --no-db        No levanta ni espera la base; usa una instancia existente.
  --podman       Fuerza el uso de Podman.
  --docker       Fuerza el uso de Docker Compose.
  -h, --help     Muestra esta ayuda.

Variables:
  MOTOR=docker|podman|auto   Motor de contenedores (por defecto auto).
  POSTGRES_USER, POSTGRES_PASSWORD, POSTGRES_DB, POSTGRES_PORT
                             Se leen de .env; por defecto taxii/taxii/taxii/5432.

Ejemplos:
  ./scripts/iniciar.sh
  ./scripts/iniciar.sh --reset
  ./scripts/iniciar.sh --prepare
  MOTOR=podman ./scripts/iniciar.sh
TXT
}

log() {
  printf '\033[1;34m[iniciar]\033[0m %s\n' "$*"
}

aviso() {
  printf '\033[1;33m[iniciar]\033[0m %s\n' "$*"
}

error() {
  printf '\033[1;31m[iniciar]\033[0m %s\n' "$*" >&2
}

while [ $# -gt 0 ]; do
  case "$1" in
    --reset) RESET=1 ;;
    --seed) SEMBRAR=1 ;;
    --install) INSTALAR=1 ;;
    --prod) MODO="prod" ;;
    --prepare) SOLO_PREPARAR=1 ;;
    --no-db) SIN_DB=1 ;;
    --podman) MOTOR="podman" ;;
    --docker) MOTOR="docker" ;;
    -h|--help) uso; exit 0 ;;
    *) error "Opción desconocida: $1"; uso; exit 1 ;;
  esac
  shift
done

# ---------------------------------------------------------------------------
# Prerrequisitos
# ---------------------------------------------------------------------------
command -v node >/dev/null 2>&1 || { error "Node.js no está instalado."; exit 1; }
command -v npm >/dev/null 2>&1 || { error "npm no está instalado."; exit 1; }

NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
NODE_MINOR="$(node -p 'process.versions.node.split(".")[1]')"
if [ "$NODE_MAJOR" -lt 22 ] || { [ "$NODE_MAJOR" -eq 22 ] && [ "$NODE_MINOR" -lt 15 ]; }; then
  error "Se requiere Node.js 22.15.0 o superior. Versión actual: $(node -v)."
  exit 1
fi

# ---------------------------------------------------------------------------
# Configuración
# ---------------------------------------------------------------------------
if [ ! -f .env ]; then
  log "No existe .env; se crea a partir de .env.example."
  cp .env.example .env
fi

set -a
# shellcheck disable=SC1091
. ./.env
set +a

if [ "${PERSISTENCIA:-postgres}" = "memoria" ]; then
  log "PERSISTENCIA=memoria: se omite PostgreSQL."
  SIN_DB=1
fi

DB_USUARIO="${POSTGRES_USER:-taxii}"
DB_CLAVE="${POSTGRES_PASSWORD:-taxii}"
DB_NOMBRE="${POSTGRES_DB:-taxii}"
DB_PUERTO="${POSTGRES_PORT:-5432}"
CONTENEDOR="taxii-db"

# ---------------------------------------------------------------------------
# Motor de contenedores
# ---------------------------------------------------------------------------
if [ "$SIN_DB" -eq 0 ]; then
  if [ "$MOTOR" = "auto" ]; then
    if docker info >/dev/null 2>&1; then
      MOTOR="docker"
    elif podman info >/dev/null 2>&1; then
      MOTOR="podman"
    else
      error "No se pudo usar Docker ni Podman. Inicie el motor o use --no-db."
      exit 1
    fi
  fi

  if [ "$MOTOR" = "docker" ]; then
    docker info >/dev/null 2>&1 || {
      error "Docker no responde. Verifique permisos sobre /var/run/docker.sock."
      exit 1
    }
    docker compose version >/dev/null 2>&1 || {
      error "Docker Compose no está disponible."
      exit 1
    }
  elif [ "$MOTOR" = "podman" ]; then
    podman info >/dev/null 2>&1 || {
      error "Podman no responde."
      exit 1
    }
  else
    error "Motor desconocido: $MOTOR (use docker o podman)."
    exit 1
  fi

  log "Motor de contenedores: $MOTOR"
fi

db_exec() {
  if [ "$MOTOR" = "docker" ]; then
    docker compose exec -T db "$@"
  else
    podman exec "$CONTENEDOR" "$@"
  fi
}

mostrar_logs_db() {
  if [ "$MOTOR" = "docker" ]; then
    docker compose logs --tail=50 db || true
  else
    podman logs --tail=50 "$CONTENEDOR" || true
  fi
}

# ---------------------------------------------------------------------------
# Reset
# ---------------------------------------------------------------------------
if [ "$RESET" -eq 1 ] && [ "$SIN_DB" -eq 0 ]; then
  aviso "Eliminando base y volumen (--reset)..."
  if [ "$MOTOR" = "docker" ]; then
    docker compose down -v --remove-orphans || true
  else
    podman rm -fv "$CONTENEDOR" >/dev/null 2>&1 || true
  fi
  SEMBRAR=1
fi

# ---------------------------------------------------------------------------
# Levantar PostgreSQL
# ---------------------------------------------------------------------------
if [ "$SIN_DB" -eq 0 ]; then
  log "Levantando PostgreSQL en el puerto $DB_PUERTO..."
  if [ "$MOTOR" = "docker" ]; then
    docker compose up -d db
  else
    if podman container exists "$CONTENEDOR" >/dev/null 2>&1; then
      podman start "$CONTENEDOR" >/dev/null
    else
      podman run -d --name "$CONTENEDOR" \
        -e POSTGRES_DB="$DB_NOMBRE" \
        -e POSTGRES_USER="$DB_USUARIO" \
        -e POSTGRES_PASSWORD="$DB_CLAVE" \
        -p "${DB_PUERTO}:5432" \
        docker.io/library/postgres:17-alpine >/dev/null
    fi
  fi

  log "Esperando a que PostgreSQL acepte conexiones..."
  LISTO=0
  for _ in $(seq 1 60); do
    if db_exec pg_isready -U "$DB_USUARIO" -d "$DB_NOMBRE" >/dev/null 2>&1; then
      LISTO=1
      break
    fi
    sleep 1
  done

  if [ "$LISTO" -ne 1 ]; then
    error "PostgreSQL no respondió en 60 segundos."
    mostrar_logs_db
    exit 1
  fi
  log "PostgreSQL listo."
fi

# ---------------------------------------------------------------------------
# Dependencias
# ---------------------------------------------------------------------------
if [ ! -d node_modules ] || [ "$INSTALAR" -eq 1 ]; then
  log "Instalando dependencias con npm ci..."
  npm ci
else
  log "Dependencias ya instaladas (use --install para reinstalar)."
fi

# ---------------------------------------------------------------------------
# Esquema y datos de prueba
# ---------------------------------------------------------------------------
if [ "$SIN_DB" -eq 0 ]; then
  ESQUEMA="$(db_exec psql -U "$DB_USUARIO" -d "$DB_NOMBRE" -tAc \
    "SELECT to_regclass('identidad.usuarios')" 2>/dev/null | tr -d '[:space:]')"

  if [ "$SEMBRAR" -eq 1 ] || [ -z "$ESQUEMA" ]; then
    log "Aplicando migraciones y datos de prueba..."
    npm run setup
  else
    log "Esquema existente; aplicando migraciones pendientes..."
    npm run migrate
  fi
else
  log "Sin base de datos: se omite la preparación del esquema."
fi

# ---------------------------------------------------------------------------
# Arranque
# ---------------------------------------------------------------------------
if [ "$SOLO_PREPARAR" -eq 1 ]; then
  log "Preparación completa (--prepare). La API no se inicia."
  if [ "$SIN_DB" -eq 0 ]; then
    if [ "$MOTOR" = "docker" ]; then
      log "La base sigue levantada. Para detenerla: docker compose down"
    else
      log "La base sigue levantada. Para detenerla: podman stop $CONTENEDOR"
    fi
  fi
  exit 0
fi

log "Iniciando la API en modo $MODO..."
if [ "$SIN_DB" -eq 0 ]; then
  log "Health: http://localhost:${PORT:-3000}/health"
  if [ "$MOTOR" = "docker" ]; then
    log "Para detener la base al terminar: docker compose down"
  else
    log "Para detener la base al terminar: podman stop $CONTENEDOR"
  fi
fi

if [ "$MODO" = "prod" ]; then
  exec npm start
else
  exec npm run dev
fi
