#!/usr/bin/env bash
set -euo pipefail

# ── Colours ──────────────────────────────────────────────────────────────────
BOLD='\033[1m'
GREEN='\033[0;32m'
BLUE='\033[0;34m'
YELLOW='\033[1;33m'
RED='\033[0;31m'
NC='\033[0m'

# ── Banner ───────────────────────────────────────────────────────────────────
echo ""
echo -e "${BLUE}${BOLD}╔═════════════════════════════════════╗${NC}"
echo -e "${BLUE}${BOLD}║   Personal Data Cloud  — Setup      ║${NC}"
echo -e "${BLUE}${BOLD}╚═════════════════════════════════════╝${NC}"
echo ""

# ── Dependency checks ────────────────────────────────────────────────────────
check_cmd() {
  command -v "$1" >/dev/null 2>&1
}

if ! check_cmd docker; then
  echo -e "${RED}✗ Docker is not installed.${NC}"
  echo "  Install it from: https://docs.docker.com/get-docker/"
  exit 1
fi

# Support both "docker compose" (v2) and "docker-compose" (v1)
if docker compose version >/dev/null 2>&1; then
  COMPOSE="docker compose"
elif check_cmd docker-compose; then
  COMPOSE="docker-compose"
else
  echo -e "${RED}✗ Docker Compose is not installed.${NC}"
  echo "  Install it from: https://docs.docker.com/compose/install/"
  exit 1
fi

echo -e "${GREEN}✓ Docker found${NC}"

# Check Docker socket access
if ! docker info >/dev/null 2>&1; then
  echo -e "${RED}✗ Cannot connect to the Docker daemon.${NC}"
  echo ""
  echo "  Your user does not have permission to use Docker."
  echo "  Run the following, then log out and back in:"
  echo ""
  echo -e "    ${BOLD}sudo usermod -aG docker \$USER${NC}"
  echo ""
  echo "  Or apply it to your current session without logging out:"
  echo ""
  echo -e "    ${BOLD}newgrp docker${NC}"
  echo ""
  exit 1
fi

echo ""

# ── Configuration prompts ────────────────────────────────────────────────────
echo -e "${BOLD}Let's configure your instance.${NC}"
echo ""

read -rp "App name        [Personal Data Cloud]: " APP_NAME </dev/tty
APP_NAME="${APP_NAME:-Personal Data Cloud}"

read -rp "Port            [80]: " PORT </dev/tty
PORT="${PORT:-80}"

echo ""
echo -e "${YELLOW}Where should files be stored?${NC}"
echo "  This can be any directory your server can reach:"
echo "  a local folder (./data), a mounted disk (/mnt/storage),"
echo "  or a network share already mounted at the OS level."
echo ""
read -rp "Storage path    [./data]: " DATA_DIR </dev/tty
DATA_DIR="${DATA_DIR:-./data}"

# ── Generate secret key ───────────────────────────────────────────────────────
if check_cmd openssl; then
  SECRET_KEY=$(openssl rand -hex 32)
else
  SECRET_KEY=$(tr -dc 'A-Za-z0-9' </dev/urandom | head -c 64)
fi

# ── Write .env ────────────────────────────────────────────────────────────────
cat > .env <<EOF
APP_NAME=${APP_NAME}
SECRET_KEY=${SECRET_KEY}
PORT=${PORT}
DATA_DIR=${DATA_DIR}
EOF

echo ""
echo -e "${GREEN}✓ Configuration written to .env${NC}"

# ── Create storage directory ──────────────────────────────────────────────────
mkdir -p "${DATA_DIR}"
echo -e "${GREEN}✓ Storage directory ready: ${DATA_DIR}${NC}"

# ── Download docker-compose.yml if not present ───────────────────────────────
if [ ! -f docker-compose.yml ]; then
  echo ""
  echo "Downloading docker-compose.yml..."
  curl -fsSL \
    "https://raw.githubusercontent.com/dreyerm/personal-data-cloud/main/docker-compose.yml" \
    -o docker-compose.yml
  echo -e "${GREEN}✓ docker-compose.yml downloaded${NC}"
fi

# ── Pull images and start ─────────────────────────────────────────────────────
echo ""
echo -e "${BOLD}Pulling images and starting containers...${NC}"
$COMPOSE pull
$COMPOSE up -d

# ── Done ──────────────────────────────────────────────────────────────────────
echo ""
echo -e "${GREEN}${BOLD}✓ ${APP_NAME} is running!${NC}"
echo ""
echo -e "  Open your browser and go to: ${BLUE}http://$(hostname -I | awk '{print $1}'):${PORT}${NC}"
echo ""
echo -e "  ${YELLOW}First run:${NC} register a user — the first registered account becomes admin."
echo ""
echo "  To stop:    $COMPOSE down"
echo "  To update:  $COMPOSE pull && $COMPOSE up -d"
echo ""
