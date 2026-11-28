FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build

FROM nginx:1.29-alpine
# Defaults for docker compose; Railway overrides them with service variables.
ENV PORT=80 API_UPSTREAM=http://api:8000 DNS_RESOLVER=127.0.0.11
COPY templates/ /etc/nginx/templates/
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
