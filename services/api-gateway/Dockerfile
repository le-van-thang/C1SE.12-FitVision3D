# Dockerfile: API Gateway (:5000) — build context: repository root (AI-Tailor/)
FROM node:22-slim

WORKDIR /app

COPY package.json package-lock.json* ./
COPY packages/shared-contracts ./packages/shared-contracts
COPY packages/service-kit ./packages/service-kit
COPY services/api-gateway/package.json ./services/api-gateway/package.json

RUN npm install --no-audit --no-fund

COPY services/api-gateway ./services/api-gateway

RUN npm --workspace=@fitvision3d/shared-contracts run build \
  && npm --workspace=@fitvision3d/service-kit run build \
  && npm --workspace=@fitvision3d/api-gateway run build

ENV NODE_ENV=production
EXPOSE 5000

CMD ["node", "services/api-gateway/dist/server.js"]

