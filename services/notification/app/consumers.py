"""RabbitMQ event consumers for the Notification Service."""

import json
import logging

import pika

from .account_client import AccountClient
from .models import PaymentReference, ProcessedEvent, db
from .services import NotificationService

logger = logging.getLogger(__name__)

EXCHANGE = "recettepay.events"
QUEUE_PREFIX = "notification"


def _event_key(event_type, payload, message_id=None):
    """Build a unique key to prevent duplicate event processing."""
    if message_id:
        return f"{event_type}:{message_id}"

    reference = (
        payload.get("paymentId")
        or payload.get("contractId")
        or payload.get("driverId")
        or "unknown"
    )

    return f"{event_type}:{reference}"


def _notify_user(event_type, user_id, message, payload):
    """Retrieve a user's phone number and create an SMS notification."""
    if not user_id:
        logger.warning("No recipient supplied for event %s", event_type)
        return

    account_client = AccountClient()
    phone = account_client.get_phone(user_id)

    service = NotificationService()
    service.send_notification(
        event_type=event_type,
        recipient_id=user_id,
        recipient_phone=phone,
        message=message,
        event_payload=payload,
    )


def process_event(event_type, payload, message_id=None):
    """Process an incoming event and create the required notifications."""
    key = _event_key(event_type, payload, message_id)

    if ProcessedEvent.query.filter_by(event_key=key).first():
        logger.info("Skipping duplicate event: %s", key)
        return

    if event_type == "payment.recorded":
        payment_id = payload.get("paymentId")
        driver_id = payload.get("driverId")
        owner_id = payload.get("ownerId")

        if not payment_id or not driver_id or not owner_id:
            raise ValueError(
                "payment.recorded requires paymentId, driverId and ownerId"
            )

        reference = db.session.get(PaymentReference, payment_id)

        if reference is None:
            reference = PaymentReference(payment_id=payment_id)
            db.session.add(reference)

        reference.driver_id = driver_id
        reference.owner_id = owner_id
        reference.amount = str(payload.get("amount", ""))
        reference.method = payload.get("method")
        reference.event_payload = payload

        logger.info("Stored payment reference: %s", payment_id)

    elif event_type in ("payment.confirmed", "payment.disputed"):
        payment_id = payload.get("paymentId")

        if not payment_id:
            raise ValueError(f"{event_type} requires paymentId")

        reference = db.session.get(PaymentReference, payment_id)

        if reference is None:
            raise ValueError(
                f"No recorded payment reference found for {payment_id}"
            )

        if event_type == "payment.confirmed":
            message = (
                f"Payment of {payload.get('amount', reference.amount)} "
                f"has been confirmed. Payment reference: {payment_id}."
            )
        else:
            message = (
                f"Payment dispute reported for payment {payment_id}. "
                f"Reason: {payload.get('reason', 'Not specified')}."
            )

        _notify_user(
            event_type,
            reference.driver_id,
            message,
            payload,
        )

        _notify_user(
            event_type,
            reference.owner_id,
            message,
            payload,
        )

    elif event_type == "payment.late":
        driver_id = payload.get("driverId")

        if not driver_id:
            raise ValueError("payment.late requires driverId")

        message = (
            f"Payment reminder: {payload.get('daysLate', 0)} days late. "
            f"Outstanding amount: {payload.get('amountOwed', 'N/A')}."
        )

        _notify_user(
            event_type,
            driver_id,
            message,
            payload,
        )

    elif event_type == "contract.completed":
        driver_id = payload.get("driverId")

        if not driver_id:
            raise ValueError("contract.completed requires driverId")

        message = (
            f"Contract {payload.get('contractId', 'N/A')} is completed. "
            "Thank you for using RecettePay."
        )

        _notify_user(
            event_type,
            driver_id,
            message,
            payload,
        )

    else:
        logger.warning("No handler registered for event: %s", event_type)
        return

    db.session.add(
        ProcessedEvent(
            event_key=key,
            event_type=event_type,
        )
    )
    db.session.commit()


def callback(ch, method, properties, body, app):
    """Handle a RabbitMQ message inside the Flask application context."""
    with app.app_context():
        try:
            payload = json.loads(body.decode("utf-8"))
            event_type = properties.type or method.routing_key
            message_id = properties.message_id

            process_event(event_type, payload, message_id)

            ch.basic_ack(delivery_tag=method.delivery_tag)

        except Exception:
            logger.exception("Failed to process RabbitMQ event")
            db.session.rollback()

            ch.basic_nack(
                delivery_tag=method.delivery_tag,
                requeue=False,
            )


def start_consumers(app):
    """Connect to RabbitMQ and consume notification events."""
    rabbitmq_url = app.config.get("RABBITMQ_URL")

    if not rabbitmq_url:
        logger.warning(
            "RABBITMQ_URL is not configured; consumers disabled."
        )
        return

    parameters = pika.URLParameters(rabbitmq_url)
    connection = pika.BlockingConnection(parameters)
    channel = connection.channel()

    channel.exchange_declare(
        exchange=EXCHANGE,
        exchange_type="topic",
        durable=True,
    )

    channel.basic_qos(prefetch_count=1)

    event_types = [
        "payment.recorded",
        "payment.confirmed",
        "payment.disputed",
        "payment.late",
        "contract.completed",
    ]

    for event_type in event_types:
        queue_name = f"{QUEUE_PREFIX}.{event_type}"

        channel.queue_declare(
            queue=queue_name,
            durable=True,
        )

        channel.queue_bind(
            exchange=EXCHANGE,
            queue=queue_name,
            routing_key=event_type,
        )

        channel.basic_consume(
            queue=queue_name,
            on_message_callback=lambda ch, method, properties, body: (
                callback(ch, method, properties, body, app)
            ),
        )

    logger.info("Notification Service is listening for RabbitMQ events.")

    channel.start_consuming()
