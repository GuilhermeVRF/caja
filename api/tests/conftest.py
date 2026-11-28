"""Test fixtures: a dedicated Postgres database rebuilt for the session."""

import os
import re

os.environ["DATABASE_URL"] = re.sub(r"/[^/]+$", "/caja_test", os.environ["DATABASE_URL"])
os.environ["ANTHROPIC_API_KEY"] = ""
os.environ["JWT_SECRET"] = "test-secret-with-at-least-thirty-two-bytes"

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from app.db import Base, SessionLocal, engine
from app.main import app
from app.seed import insert_survey_prices, upsert_foods

PROFILE = {
    "name": "Teste",
    "sex": "M",
    "birth_date": "2005-03-10",
    "weight_kg": 75,
    "height_cm": 172,
    "activity_factor": 1.55,
    "goal": "maintain",
    "meals_per_day": 4,
    "restrictions": [],
    "preferences": ["arroz", "feijão"],
    "va_monthly": 1150,
    "target_use_pct": 90,
}


@pytest.fixture(scope="session", autouse=True)
def database():
    Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    with SessionLocal() as db:
        upsert_foods(db)
        insert_survey_prices(db)
        db.commit()
    yield
    engine.dispose()


@pytest.fixture
def client() -> TestClient:
    return TestClient(app)


@pytest.fixture
def logged_client(client: TestClient, request) -> TestClient:
    """A client with a fresh account and a completed profile."""
    email = f"{request.node.name.lower()[:40]}@teste.com"
    with engine.begin() as connection:
        connection.execute(text("DELETE FROM users WHERE email = :email"), {"email": email})
    response = client.post("/api/auth/register", json={"email": email, "password": "senha-segura-1"})
    assert response.status_code == 201
    assert client.put("/api/profile", json=PROFILE).status_code == 200
    return client
