"""Publish events on the RabbitMQ topic exchange `recettepay.events`.

Other members can copy this helper: `publish(routing_key, payload)` and
`consume(queue, routing_keys, handler)`.
"""
import json
import logging
import time
import uuid

EXCHANGE = "recettepay.events"
DLX = EXCHANGE + ".dlx"
log = logging.getLogger(__name__)

# Same convention as the Account service (services/account/src/events/bus.js):
# the message body is the payload itself (flat JSON); the event name is the
# routing key and the AMQP "type" property.


class MemoryEventBus:
    """Used in tests and when RabbitMQ is not configured."""

    def __init__(self):
        self.published = []

    def publish(self, routing_key, payload):
        self.published.append({"event": routing_key, "data": payload})
        log.info("event %s %s", routing_key, payload)


class RabbitEventBus:  # pragma: no cover - needs a running broker
    def __init__(self, url):
        import pika
        self._pika = pika
        self.url = url

    def publish(self, routing_key, payload):
        pika = self._pika
        conn = pika.BlockingConnection(pika.URLParameters(self.url))
        try:
            ch = conn.channel()
            ch.exchange_declare(EXCHANGE, exchange_type="topic",
                                durable=True)
            ch.basic_publish(
                exchange=EXCHANGE,
                routing_key=routing_key,
                body=json.dumps(payload),
                properties=pika.BasicProperties(
                    content_type="application/json", delivery_mode=2,
                    type=routing_key, message_id=str(uuid.uuid4()),
                    timestamp=int(time.time()), app_id="payment-service"),
            )
        finally:
            conn.close()


def consume(url, queue, routing_keys, handler):  # pragma: no cover
    """Blocking consumer helper for Python services.

    Queue name convention: <consumer>.<event>, e.g. contract.payment.confirmed
    """
    import pika
    conn = pika.BlockingConnection(pika.URLParameters(url))
    ch = conn.channel()
    ch.exchange_declare(EXCHANGE, exchange_type="topic", durable=True)
    ch.exchange_declare(DLX, exchange_type="fanout", durable=True)
    ch.queue_declare(queue, durable=True,
                     arguments={"x-dead-letter-exchange": DLX})
    for key in routing_keys:
        ch.queue_bind(queue, EXCHANGE, routing_key=key)

    def _on_message(channel, method, _props, body):
        try:
            handler(json.loads(body))
            channel.basic_ack(method.delivery_tag)
        except Exception:
            log.exception("handler failed, message sent to DLQ")
            channel.basic_nack(method.delivery_tag, requeue=False)

    ch.basic_qos(prefetch_count=10)
    ch.basic_consume(queue, _on_message)
    ch.start_consuming()


def build_event_bus(config):
    url = config.get("RABBITMQ_URL")
    if url and not config.get("TESTING"):
        return RabbitEventBus(url)  # pragma: no cover
    return MemoryEventBus()
