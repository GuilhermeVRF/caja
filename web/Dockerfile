# Build context is the repository root (docker compose and Railway).
FROM node:24-alpine AS build
WORKDIR /app
COPY web/package.json web/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY web/ .
RUN npm run build

FROM nginx:1.29-alpine
# Defaults for docker compose; Railway overrides them with service variables.
ENV PORT=80 API_UPSTREAM=http://api:8000 DNS_RESOLVER=127.0.0.11
COPY web/templates/ /etc/nginx/templates/
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
