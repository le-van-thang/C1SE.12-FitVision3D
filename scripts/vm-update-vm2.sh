#!/usr/bin/env bash
set -euo pipefail

# FitVision 3D - Script cap nhat code va rebuild Docker Compose tren Azure VM 2 (Stateless App Node)
# VM 2 khong chay Postgres/Redis rieng ma ket noi ve VM 1 qua Private VNet (docker-compose.vm2.yml).

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
cd "${REPO_ROOT}"

BRANCH="${DEPLOY_BRANCH:-develop}"
REMOTE="${DEPLOY_REMOTE:-origin}"

echo "==> [1/4] Keo code moi nhat tu ${REMOTE}/${BRANCH}..."
git fetch "${REMOTE}" "${BRANCH}"
git checkout "${BRANCH}"
git pull --ff-only "${REMOTE}" "${BRANCH}"

if [ ! -f "infra/.env" ]; then
  echo "LOI: Chua co file infra/.env tren VM 2. Hay copy infra/.env tu VM 1 sang!"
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

echo "==> [2/4] Build & khoi dong lai VM 2 (tro DB/Redis ve VM 1): ${SERVICES[*]}..."
docker compose -f infra/docker-compose.yml -f infra/docker-compose.vm2.yml --env-file infra/.env up -d --build "${SERVICES[@]}"

echo "==> [3/4] Doi 10s de cac service tren VM 2 on dinh..."
sleep 10
docker compose -f infra/docker-compose.yml -f infra/docker-compose.vm2.yml ps

echo "==> [4/4] Kiem tra nhanh API Gateway & AI Worker tren VM 2..."
curl -s http://localhost/api/v1/info || true
echo ""
echo "Hoan tat cap nhat FitVision 3D tren VM 2!"
