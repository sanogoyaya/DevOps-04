"""HTTP routes for the RecettePay Notification Service."""

from flask import Blueprint, jsonify, request

from .models import Notification, db

bp = Blueprint("notification", __name__)


@bp.get("/")
def index():
    """Return basic service information."""
    return jsonify(
        service="RecettePay Notification Service",
        status="running",
    )


@bp.get("/notifications")
def list_notifications():
    """List stored notifications."""
    limit = request.args.get("limit", default=50, type=int)
    limit = max(1, min(limit, 100))

    notifications = (
        Notification.query
        .order_by(Notification.created_at.desc())
        .limit(limit)
        .all()
    )

    return jsonify(
        count=len(notifications),
        notifications=[item.to_dict() for item in notifications],
    )


@bp.get("/notifications/<notification_id>")
def get_notification(notification_id):
    """Retrieve one notification by ID."""
    notification = db.session.get(Notification, notification_id)

    if notification is None:
        return jsonify(error="Notification not found"), 404

    return jsonify(notification=notification.to_dict())
