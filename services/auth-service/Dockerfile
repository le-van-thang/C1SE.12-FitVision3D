# Dockerfile: Auth Service (:5001) — build context: repository root (AI-Tailor/)
FROM node:22-slim

WORKDIR /app

COPY package.json package-lock.json* ./
COPY packages/shared-contracts ./packages/shared-contracts
COPY packages/service-kit ./packages/service-kit
COPY services/auth-service/package.json ./services/auth-service/package.json

RUN npm install --no-audit --no-fund

COPY services/auth-service ./services/auth-service

RUN npm --workspace=@fitvision3d/shared-contracts run build \
  && npm --workspace=@fitvision3d/service-kit run build \
  && npm --workspace=@fitvision3d/auth-service run build

ENV NODE_ENV=production
EXPOSE 5001

CMD ["node", "services/auth-service/dist/server.js"]

