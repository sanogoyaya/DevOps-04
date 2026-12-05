"""Database models for the RecettePay Notification Service."""

import uuid
from datetime import datetime, timezone

from flask_sqlalchemy import SQLAlchemy

db = SQLAlchemy()


def utcnow():
    """Return the current UTC time."""
    return datetime.now(timezone.utc).replace(tzinfo=None)


def new_id():
    """Generate a UUID."""
    return str(uuid.uuid4())


class Notification(db.Model):
    """Store SMS and other notification delivery records."""

    __tablename__ = "notifications"

    id = db.Column(db.String(36), primary_key=True, default=new_id)
    event_type = db.Column(db.String(80), nullable=False, index=True)
    recipient_id = db.Column(db.String(64), nullable=False, index=True)
    recipient_phone = db.Column(db.String(30))
    channel = db.Column(db.String(20), nullable=False, default="SMS")
    message = db.Column(db.Text, nullable=False)
    status = db.Column(db.String(20), nullable=False, default="PENDING")
    provider = db.Column(db.String(30), nullable=False, default="console")
    provider_message_id = db.Column(db.String(128))
    error_message = db.Column(db.Text)
    event_payload = db.Column(db.JSON)
    created_at = db.Column(db.DateTime, nullable=False, default=utcnow)
    sent_at = db.Column(db.DateTime)

    def to_dict(self):
        """Convert a notification to a JSON-compatible dictionary."""
        return {
            "id": self.id,
            "eventType": self.event_type,
            "recipientId": self.recipient_id,
            "recipientPhone": self.recipient_phone,
            "channel": self.channel,
            "message": self.message,
            "status": self.status,
            "provider": self.provider,
            "providerMessageId": self.provider_message_id,
            "errorMessage": self.error_message,
            "createdAt": self.created_at.isoformat() + "Z",
            "sentAt": (
                self.sent_at.isoformat() + "Z" if self.sent_at else None
            ),
        }


class ProcessedEvent(db.Model):
    """Track processed events to prevent duplicate notifications."""

    __tablename__ = "processed_events"

    id = db.Column(db.String(36), primary_key=True, default=new_id)
    event_key = db.Column(db.String(160), nullable=False, unique=True)
    event_type = db.Column(db.String(80), nullable=False, index=True)
    processed_at = db.Column(db.DateTime, nullable=False, default=utcnow)


class PaymentReference(db.Model):
    """Store payment participants for later notification events."""

    __tablename__ = "payment_references"

    payment_id = db.Column(db.String(64), primary_key=True)
    driver_id = db.Column(db.String(64), nullable=False)
    owner_id = db.Column(db.String(64), nullable=False)
    amount = db.Column(db.String(40))
    method = db.Column(db.String(20))
    event_payload = db.Column(db.JSON)
    created_at = db.Column(db.DateTime, nullable=False, default=utcnow)
