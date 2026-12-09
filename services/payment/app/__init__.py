"""RecettePay - Payment service (Flask application factory)."""
import os

from flask import Flask, jsonify
from prometheus_flask_exporter import PrometheusMetrics

from .models import db
from .events import build_event_bus
from .providers import build_payment_provider


def _db_url():
    url = os.getenv("DATABASE_URL", "sqlite:///payment.db")
    # docker-compose writes postgres://...; SQLAlchemy 2.1 reads postgresql://
    # as the psycopg 3 driver, but we install psycopg2: name the driver.
    for prefix in ("postgres://", "postgresql://"):
        if url.startswith(prefix):
            return "postgresql+psycopg2://" + url[len(prefix):]
    return url


def create_app(config=None):
    app = Flask(__name__)
    app.config.update(
        SQLALCHEMY_DATABASE_URI=_db_url(),
        SQLALCHEMY_TRACK_MODIFICATIONS=False,
        JWT_SECRET=os.getenv("JWT_SECRET", "dev-secret-change-me"),
        RABBITMQ_URL=os.getenv("RABBITMQ_URL", ""),
        PAYMENT_PROVIDER=os.getenv("PAYMENT_PROVIDER", "fake"),
        AUTO_CONFIRM_HOURS=int(os.getenv("AUTO_CONFIRM_HOURS", "24")),
    )
    if config:
        app.config.update(config)

    db.init_app(app)
    app.extensions["event_bus"] = build_event_bus(app.config)
    app.extensions["payment_provider"] = build_payment_provider(app.config)

    if not app.config.get("TESTING"):
        PrometheusMetrics(app, group_by="endpoint")

    from .routes import bp, internal
    app.register_blueprint(bp)
    app.register_blueprint(internal)

    from .jobs import register_commands
    register_commands(app)

    @app.get("/health")
    def health():
        try:
            db.session.execute(db.text("SELECT 1"))
            return jsonify(status="ok", service="payment")
        except Exception as exc:  # pragma: no cover
            return jsonify(status="error", detail=str(exc)), 503

    with app.app_context():
        db.create_all()

    return app
