# Dockerfile: Commerce & Admin Service (:5002) — build context: repository root (AI-Tailor/)
FROM node:22-slim

WORKDIR /app

COPY package.json package-lock.json* ./
COPY packages/shared-contracts ./packages/shared-contracts
COPY packages/service-kit ./packages/service-kit
COPY services/commerce-service/package.json ./services/commerce-service/package.json

RUN npm install --no-audit --no-fund

COPY services/commerce-service ./services/commerce-service

RUN npm --workspace=@fitvision3d/shared-contracts run build \
  && npm --workspace=@fitvision3d/service-kit run build \
  && npm --workspace=@fitvision3d/commerce-service run build

ENV NODE_ENV=production
EXPOSE 5002

CMD ["node", "services/commerce-service/dist/server.js"]

