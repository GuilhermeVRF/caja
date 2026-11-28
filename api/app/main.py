"""FastAPI application entry point."""

from fastapi import FastAPI

from app.routers import auth, chat, menu, profile, va

app = FastAPI(title="Cajá API", version="0.1.0")

for router in (auth.router, profile.router, menu.router, va.router, chat.router):
    app.include_router(router)


@app.get("/api/health")
def health() -> dict:
    return {"status": "ok"}
