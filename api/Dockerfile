FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 TZ=America/Sao_Paulo
WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends tzdata && rm -rf /var/lib/apt/lists/*

COPY api/requirements.txt api/requirements-dev.txt ./
ARG INSTALL_DEV=false
RUN pip install --no-cache-dir -r $([ "$INSTALL_DEV" = "true" ] && echo requirements-dev.txt || echo requirements.txt)

COPY api/ ./
COPY data/ ./data/

RUN useradd --create-home caja && chown -R caja /app
USER caja

EXPOSE 8000
# Railway's private network is IPv6-only, so there HOST is set to "::".
CMD ["sh", "-c", "alembic upgrade head && python -m app.seed && uvicorn app.main:app --host ${HOST:-0.0.0.0} --port ${PORT:-8000} --proxy-headers --forwarded-allow-ips='*'"]
