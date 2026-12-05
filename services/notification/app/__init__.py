"""RecettePay Notification Service - Flask application factory."""

import os

from flask import Flask, jsonify
from prometheus_flask_exporter import PrometheusMetrics

from .models import db


def _db_url():
    """Normalize PostgreSQL database URL for psycopg2."""
    url = os.getenv("DATABASE_URL", "sqlite:///notification.db")

    if url.startswith("postgres://"):
        url = "postgresql+psycopg2://" + url[len("postgres://"):]

    elif url.startswith("postgresql://"):
        url = "postgresql+psycopg2://" + url[len("postgresql://"):]

    return url


def create_app(config=None):
    """Create and configure the Flask application."""

    app = Flask(__name__)

    app.config.update(
        SQLALCHEMY_DATABASE_URI=_db_url(),
        SQLALCHEMY_TRACK_MODIFICATIONS=False,
        JWT_SECRET=os.getenv(
            "JWT_SECRET",
            "dev-secret-change-me"
        ),
        ACCOUNT_SERVICE_URL=os.getenv(
            "ACCOUNT_SERVICE_URL",
            "http://account:3001"
        ),
        RABBITMQ_URL=os.getenv("RABBITMQ_URL", ""),
        SMS_PROVIDER=os.getenv("SMS_PROVIDER", "console"),
    )

    if config:
        app.config.update(config)

    db.init_app(app)

    if not app.config.get("TESTING"):
        PrometheusMetrics(app, group_by="endpoint")

    from .routes import bp

    app.register_blueprint(bp)

    @app.get("/health")
    def health():
        """Check application and database availability."""

        try:
            db.session.execute(db.text("SELECT 1"))

            return jsonify(
                status="ok",
                service="notification"
            )

        except Exception:
            app.logger.exception(
                "Notification health check failed"
            )

            return jsonify(status="error"), 503

    with app.app_context():
        db.create_all()

    return app
