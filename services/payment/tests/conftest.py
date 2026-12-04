import time

import jwt
import pytest

from app import create_app
from app.models import db

SECRET = "test-secret"


def token(sub, role):
    return jwt.encode({"sub": sub, "role": role,
                       "exp": int(time.time()) + 3600}, SECRET,
                      algorithm="HS256")


def auth(sub, role):
    return {"Authorization": f"Bearer {token(sub, role)}"}


@pytest.fixture
def app():
    app = create_app({"TESTING": True, "JWT_SECRET": SECRET,
                      "SQLALCHEMY_DATABASE_URI": "sqlite:///:memory:"})
    yield app
    with app.app_context():
        db.drop_all()


@pytest.fixture
def client(app):
    return app.test_client()


@pytest.fixture
def bus(app):
    return app.extensions["event_bus"]


@pytest.fixture
def contract(client):
    body = {"contractId": "c1", "driverId": "d1", "ownerId": "o1",
            "dailyAmount": 5000, "startDate": "2026-12-01"}
    r = client.post("/internal/contracts", json=body)
    assert r.status_code == 201
    return body
