"""Business logic for creating and delivering notifications."""

from .models import Notification, db
from .sms import SMSProvider


class NotificationService:
    """Create, deliver, and record notifications."""

    def __init__(self, sms_provider=None):
        self.sms_provider = sms_provider or SMSProvider()

    def send_notification(
        self,
        event_type,
        recipient_id,
        recipient_phone,
        message,
        event_payload=None,
    ):
        """Save a notification and attempt SMS delivery."""

        notification = Notification(
            event_type=event_type,
            recipient_id=recipient_id,
            recipient_phone=recipient_phone,
            channel="SMS",
            message=message,
            status="PENDING",
            provider=self.sms_provider.provider,
            event_payload=event_payload,
        )

        db.session.add(notification)
        db.session.flush()

        try:
            result = self.sms_provider.send(
                recipient_phone,
                message,
            )

            notification.status = result["status"]
            notification.provider = result["provider"]
            notification.provider_message_id = (
                result.get("provider_message_id")
            )

            if result["status"] == "SENT":
                from .models import utcnow

                notification.sent_at = utcnow()

        except Exception as error:
            notification.status = "FAILED"
            notification.error_message = str(error)

        db.session.commit()

        return notification
