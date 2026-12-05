"""Tests for the RecettePay Notification Service."""

import pytest

from app import create_app
from app.account_client import AccountClient
from app.consumers import callback, process_event
from app.models import (
    db,
    Notification,
    PaymentReference,
    ProcessedEvent,
)
from app.services import NotificationService
from app.sms import SMSProvider


@pytest.fixture
def app():
    """Create a test application with an in-memory database."""
    application = create_app({
        "TESTING": True,
        "SQLALCHEMY_DATABASE_URI": "sqlite:///:memory:",
    })

    with application.app_context():
        db.create_all()
        yield application
        db.session.remove()
        db.drop_all()


@pytest.fixture
def client(app):
    """Provide a Flask test client."""
    return app.test_client()


def test_home_endpoint(client):
    response = client.get("/")
    assert response.status_code == 200
    assert response.json["status"] == "running"


def test_notifications_endpoint_empty(client):
    response = client.get("/notifications")
    assert response.status_code == 200
    assert response.json["count"] == 0


def test_notification_not_found(client):
    response = client.get("/notifications/nonexistent-id")
    assert response.status_code == 404


def test_console_sms_provider():
    provider = SMSProvider(provider="console")
    result = provider.send("+237670000001", "Test notification")
    assert result["status"] == "SENT"
    assert result["provider"] == "console"


def test_sms_requires_phone():
    provider = SMSProvider(provider="console")

    with pytest.raises(ValueError):
        provider.send(None, "Test notification")


def test_notification_service_saves_notification(app):
    with app.app_context():
        service = NotificationService(
            sms_provider=SMSProvider(provider="console")
        )

        notification = service.send_notification(
            event_type="payment.late",
            recipient_id="driver-test",
            recipient_phone="+237670000001",
            message="Payment reminder test",
        )

        assert notification.status == "SENT"
        assert notification.recipient_id == "driver-test"
        assert notification.sent_at is not None


def test_payment_recorded_event(app):
    with app.app_context():
        process_event(
            "payment.recorded",
            {
                "paymentId": "PAY-001",
                "driverId": "DRIVER-001",
                "ownerId": "OWNER-001",
                "amount": "100000 FCFA",
                "method": "cash",
            },
            "test-recorded-001",
        )

        reference = db.session.get(PaymentReference, "PAY-001")
        assert reference is not None
        assert reference.driver_id == "DRIVER-001"
        assert reference.owner_id == "OWNER-001"


def test_payment_confirmed_event(app, monkeypatch):
    with app.app_context():
        monkeypatch.setattr(
            "app.consumers.AccountClient.get_phone",
            lambda self, user_id: "+237670000001",
        )

        process_event(
            "payment.recorded",
            {
                "paymentId": "PAY-002",
                "driverId": "DRIVER-002",
                "ownerId": "OWNER-002",
                "amount": "50000 FCFA",
            },
            "test-recorded-002",
        )

        process_event(
            "payment.confirmed",
            {"paymentId": "PAY-002", "amount": "50000 FCFA"},
            "test-confirmed-002",
        )

        notifications = Notification.query.filter_by(
            event_type="payment.confirmed"
        ).all()
        assert len(notifications) == 2


def test_payment_disputed_event(app, monkeypatch):
    with app.app_context():
        monkeypatch.setattr(
            "app.consumers.AccountClient.get_phone",
            lambda self, user_id: "+237670000001",
        )

        process_event(
            "payment.recorded",
            {
                "paymentId": "PAY-003",
                "driverId": "DRIVER-003",
                "ownerId": "OWNER-003",
            },
            "test-recorded-003",
        )

        process_event(
            "payment.disputed",
            {
                "paymentId": "PAY-003",
                "reason": "Amount verification",
            },
            "test-disputed-003",
        )

        notifications = Notification.query.filter_by(
            event_type="payment.disputed"
        ).all()
        assert len(notifications) == 2


def test_payment_late_event(app, monkeypatch):
    with app.app_context():
        monkeypatch.setattr(
            "app.consumers.AccountClient.get_phone",
            lambda self, user_id: "+237670000001",
        )

        process_event(
            "payment.late",
            {
                "driverId": "DRIVER-004",
                "daysLate": 5,
                "amountOwed": "75000 FCFA",
            },
            "test-late-004",
        )

        notification = Notification.query.filter_by(
            event_type="payment.late"
        ).first()

        assert notification is not None
        assert "5 days late" in notification.message


def test_contract_completed_event(app, monkeypatch):
    with app.app_context():
        monkeypatch.setattr(
            "app.consumers.AccountClient.get_phone",
            lambda self, user_id: "+237670000001",
        )

        process_event(
            "contract.completed",
            {
                "contractId": "CONTRACT-001",
                "driverId": "DRIVER-005",
            },
            "test-completed-005",
        )

        notification = Notification.query.filter_by(
            event_type="contract.completed"
        ).first()

        assert notification is not None
        assert "CONTRACT-001" in notification.message


def test_duplicate_event_is_ignored(app, monkeypatch):
    with app.app_context():
        monkeypatch.setattr(
            "app.consumers.AccountClient.get_phone",
            lambda self, user_id: "+237670000001",
        )

        payload = {
            "driverId": "DRIVER-006",
            "daysLate": 2,
            "amountOwed": "20000 FCFA",
        }

        process_event("payment.late", payload, "duplicate-test-006")
        process_event("payment.late", payload, "duplicate-test-006")

        count = Notification.query.filter_by(
            event_type="payment.late"
        ).count()
        assert count == 1

        processed = ProcessedEvent.query.filter_by(
            event_key="payment.late:duplicate-test-006"
        ).count()
        assert processed == 1


def test_account_client_get_user(monkeypatch):
    class MockResponse:
        def raise_for_status(self):
            pass

        def json(self):
            return {
                "id": "DRIVER-001",
                "fullName": "Test Driver",
                "phone": "+237670000001",
            }

    def mock_get(url, timeout):
        assert url == "http://account:3001/internal/users/DRIVER-001"
        assert timeout == 5
        return MockResponse()

    monkeypatch.setattr("app.account_client.requests.get", mock_get)

    client = AccountClient(base_url="http://account:3001/")
    user = client.get_user("DRIVER-001")

    assert user["fullName"] == "Test Driver"
    assert user["phone"] == "+237670000001"


def test_account_client_wrapped_user(monkeypatch):
    class MockResponse:
        def raise_for_status(self):
            pass

        def json(self):
            return {
                "user": {
                    "id": "OWNER-001",
                    "phone": "+237670000002",
                }
            }

    monkeypatch.setattr(
        "app.account_client.requests.get",
        lambda url, timeout: MockResponse(),
    )

    client = AccountClient(base_url="http://account:3001")
    user = client.get_user("OWNER-001")

    assert user["id"] == "OWNER-001"
    assert user["phone"] == "+237670000002"


def test_account_client_connection_error(monkeypatch):
    import requests

    def mock_get(url, timeout):
        raise requests.ConnectionError("Account Service unavailable")

    monkeypatch.setattr("app.account_client.requests.get", mock_get)

    client = AccountClient(base_url="http://account:3001")
    assert client.get_user("DRIVER-001") is None


def test_account_client_get_phone_missing_user(monkeypatch):
    monkeypatch.setattr(
        AccountClient,
        "get_user",
        lambda self, user_id: None,
    )

    client = AccountClient(base_url="http://account:3001")
    assert client.get_phone("UNKNOWN-USER") is None


def test_payment_recorded_missing_fields(app):
    with app.app_context():
        with pytest.raises(
            ValueError,
            match="paymentId, driverId and ownerId",
        ):
            process_event(
                "payment.recorded",
                {"paymentId": "PAY-010"},
                "test-invalid-010",
            )


def test_payment_confirmed_missing_payment_id(app):
    with app.app_context():
        with pytest.raises(ValueError, match="requires paymentId"):
            process_event(
                "payment.confirmed",
                {},
                "test-invalid-011",
            )


def test_payment_confirmed_without_recorded_reference(app):
    with app.app_context():
        with pytest.raises(
            ValueError,
            match="No recorded payment reference",
        ):
            process_event(
                "payment.confirmed",
                {"paymentId": "UNKNOWN-PAYMENT"},
                "test-invalid-012",
            )


def test_payment_late_missing_driver_id(app):
    with app.app_context():
        with pytest.raises(ValueError, match="requires driverId"):
            process_event(
                "payment.late",
                {},
                "test-invalid-013",
            )


def test_contract_completed_missing_driver_id(app):
    with app.app_context():
        with pytest.raises(ValueError, match="requires driverId"):
            process_event(
                "contract.completed",
                {},
                "test-invalid-014",
            )


def test_unknown_event_is_ignored(app):
    with app.app_context():
        process_event(
            "unknown.event",
            {"test": True},
            "test-unknown-015",
        )

        assert ProcessedEvent.query.count() == 0
        assert Notification.query.count() == 0


def test_payment_recorded_updates_existing_reference(app):
    with app.app_context():
        process_event(
            "payment.recorded",
            {
                "paymentId": "PAY-016",
                "driverId": "DRIVER-OLD",
                "ownerId": "OWNER-OLD",
                "amount": "10000 FCFA",
            },
            "test-recorded-old-016",
        )

        process_event(
            "payment.recorded",
            {
                "paymentId": "PAY-016",
                "driverId": "DRIVER-NEW",
                "ownerId": "OWNER-NEW",
                "amount": "20000 FCFA",
            },
            "test-recorded-new-016",
        )

        reference = db.session.get(PaymentReference, "PAY-016")
        assert reference.driver_id == "DRIVER-NEW"
        assert reference.owner_id == "OWNER-NEW"
        assert reference.amount == "20000 FCFA"


def test_rabbitmq_callback_acknowledges_success(app):
    from types import SimpleNamespace

    class MockChannel:
        def __init__(self):
            self.acknowledged = []
            self.rejected = []

        def basic_ack(self, delivery_tag):
            self.acknowledged.append(delivery_tag)

        def basic_nack(self, delivery_tag, requeue):
            self.rejected.append((delivery_tag, requeue))

    channel = MockChannel()
    method = SimpleNamespace(
        delivery_tag=101,
        routing_key="payment.late",
    )
    properties = SimpleNamespace(
        type="payment.late",
        message_id="callback-test-017",
    )
    body = (
        b'{"driverId":"DRIVER-017",'
        b'"daysLate":2,"amountOwed":"15000 FCFA"}'
    )

    callback(channel, method, properties, body, app)

    assert channel.acknowledged == [101]
    assert channel.rejected == []


def test_rabbitmq_callback_rejects_invalid_message(app):
    from types import SimpleNamespace

    class MockChannel:
        def __init__(self):
            self.acknowledged = []
            self.rejected = []

        def basic_ack(self, delivery_tag):
            self.acknowledged.append(delivery_tag)

        def basic_nack(self, delivery_tag, requeue):
            self.rejected.append((delivery_tag, requeue))

    channel = MockChannel()
    method = SimpleNamespace(
        delivery_tag=102,
        routing_key="payment.late",
    )
    properties = SimpleNamespace(
        type="payment.late",
        message_id="callback-test-018",
    )

    callback(
        channel,
        method,
        properties,
        b"invalid-json",
        app,
    )

    assert channel.acknowledged == []
    assert channel.rejected == [(102, False)]
