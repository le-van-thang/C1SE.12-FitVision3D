# Dockerfile: Measurement & AI Assistant Service (:5003) — build context: repository root (AI-Tailor/)
FROM node:22-slim

WORKDIR /app

COPY package.json package-lock.json* ./
COPY packages/shared-contracts ./packages/shared-contracts
COPY packages/service-kit ./packages/service-kit
COPY services/measurement-assistant-service/package.json ./services/measurement-assistant-service/package.json

RUN npm install --no-audit --no-fund

COPY services/measurement-assistant-service ./services/measurement-assistant-service

RUN npm --workspace=@fitvision3d/shared-contracts run build \
  && npm --workspace=@fitvision3d/service-kit run build \
  && npm --workspace=@fitvision3d/measurement-assistant-service run build

ENV NODE_ENV=production
EXPOSE 5003

CMD ["node", "services/measurement-assistant-service/dist/server.js"]

