# ==============================================================================
# Dockerfile: Frontend SPA (@fitvision3d/web - React 19 + TypeScript + Vite)
# Build context: repository root (AI-Tailor/)
# ==============================================================================

FROM node:22-slim AS builder

WORKDIR /app

# Copy workspace manifests & shared contracts
COPY package.json package-lock.json* ./
COPY packages/shared-contracts ./packages/shared-contracts
COPY apps/web/package.json ./apps/web/package.json

# Install dependencies + Linux x64 native binaries for Vite Rolldown / LightningCSS
RUN npm install --ignore-scripts=false && npm install --no-save @rolldown/binding-linux-x64-gnu lightningcss-linux-x64-gnu

# Copy web source and shared domain specs
COPY shared ./shared
COPY apps/web ./apps/web

ARG VITE_API_GATEWAY_URL=
ARG VITE_GOOGLE_CLIENT_ID=
ARG VITE_PAYPAL_CLIENT_ID=
ENV VITE_API_GATEWAY_URL=$VITE_API_GATEWAY_URL
ENV VITE_GOOGLE_CLIENT_ID=$VITE_GOOGLE_CLIENT_ID
ENV VITE_PAYPAL_CLIENT_ID=$VITE_PAYPAL_CLIENT_ID

RUN npm --workspace=@fitvision3d/shared-contracts run build \
  && npm --workspace=@fitvision3d/web run build

FROM nginx:alpine

COPY infra/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=builder /app/apps/web/dist /usr/share/nginx/html

EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]
