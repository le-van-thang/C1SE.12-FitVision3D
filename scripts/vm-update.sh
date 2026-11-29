#!/usr/bin/env bash
set -euo pipefail

# FitVision 3D - Script cap nhat code va rebuild Docker Compose tren Azure VM
# Cach dung:
#   bash scripts/vm-update.sh                  -> cap nhat va rebuild cac service ung dung
#   bash scripts/vm-update.sh web commerce-service -> chi rebuild service duoc chi dinh

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
cd "${REPO_ROOT}"

BRANCH="${DEPLOY_BRANCH:-refactor/microservices-architecture}"
REMOTE="${DEPLOY_REMOTE:-origin}"

echo "==> [1/4] Keo code moi nhat tu ${REMOTE}/${BRANCH}..."
git fetch "${REMOTE}" "${BRANCH}"
git checkout "${BRANCH}"
git pull --ff-only "${REMOTE}" "${BRANCH}"

if [ ! -f "infra/.env" ]; then
  echo "LOI: Chua co file infra/.env tren VM. Hay tao tu infra/.env.example truoc!"
  exit 1
fi

if [ "$#" -gt 0 ]; then
  SERVICES=("$@")
else
  SERVICES=(
    "web"
    "api-gateway"
    "auth-service"
    "commerce-service"
    "measurement-assistant-service"
    "ai-worker"
  )
fi

echo "==> [2/4] Build & khoi dong lai: ${SERVICES[*]}..."
docker compose -f infra/docker-compose.yml --env-file infra/.env up -d --build "${SERVICES[@]}"

echo "==> [3/4] Doi 10s de cac service on dinh..."
sleep 10
docker compose -f infra/docker-compose.yml ps

echo "==> [4/4] Kiem tra nhanh AI Worker..."
curl -s http://localhost:8000/api/v1/info || true
echo ""
echo "Hoan tat cap nhat FitVision 3D!"

