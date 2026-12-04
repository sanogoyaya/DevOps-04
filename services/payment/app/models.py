"""Data model of the Payment service.

The ledger is append-only:
- `payments` rows are never updated or deleted. A correction is a new
  payment that points to the original one through `corrects_id`.
- The status of a payment is never stored on the payment row. Every
  change (Pending -> Confirmed / Disputed) is a new row in
  `payment_status_events`. The current status is the latest event.
"""
import uuid
from datetime import datetime, timezone

from flask_sqlalchemy import SQLAlchemy
from sqlalchemy import event

db = SQLAlchemy()

PENDING, CONFIRMED, DISPUTED = "PENDING", "CONFIRMED", "DISPUTED"
METHODS = ("CASH", "MOMO")


def utcnow():
    return datetime.now(timezone.utc).replace(tzinfo=None)


def new_id():
    return str(uuid.uuid4())


class ContractTerms(db.Model):
    """Local copy of the terms needed to compute balance and arrears.

    Filled by the Contract service (REST call through the gateway) when
    a contract is created. The Payment service never reads the Contract
    database.
    """
    __tablename__ = "contract_terms"
    contract_id = db.Column(db.String(64), primary_key=True)
    driver_id = db.Column(db.String(64), nullable=False, index=True)
    owner_id = db.Column(db.String(64), nullable=False, index=True)
    daily_amount = db.Column(db.Integer, nullable=False)  # FCFA
    start_date = db.Column(db.Date, nullable=False)
    active = db.Column(db.Boolean, default=True, nullable=False)


class Payment(db.Model):
    __tablename__ = "payments"
    id = db.Column(db.String(36), primary_key=True, default=new_id)
    contract_id = db.Column(db.String(64), nullable=False, index=True)
    driver_id = db.Column(db.String(64), nullable=False, index=True)
    owner_id = db.Column(db.String(64), nullable=False, index=True)
    amount = db.Column(db.Integer, nullable=False)  # FCFA, can be < 0
    method = db.Column(db.String(8), nullable=False)
    pay_date = db.Column(db.Date, nullable=False)
    provider_ref = db.Column(db.String(128))
    corrects_id = db.Column(db.String(36), db.ForeignKey("payments.id"))
    note = db.Column(db.String(255))
    created_by = db.Column(db.String(64), nullable=False)
    created_at = db.Column(db.DateTime, default=utcnow, nullable=False)

    status_events = db.relationship(
        "PaymentStatusEvent", order_by="PaymentStatusEvent.seq",
        lazy="selectin")

    @property
    def status(self):
        return self.status_events[-1].status if self.status_events else None

    def to_dict(self):
        return {
            "paymentId": self.id,
            "contractId": self.contract_id,
            "driverId": self.driver_id,
            "ownerId": self.owner_id,
            "amount": self.amount,
            "method": self.method,
            "date": self.pay_date.isoformat(),
            "status": self.status,
            "correctsId": self.corrects_id,
            "note": self.note,
            "createdAt": self.created_at.isoformat() + "Z",
            "history": [e.to_dict() for e in self.status_events],
        }


class PaymentStatusEvent(db.Model):
    __tablename__ = "payment_status_events"
    seq = db.Column(db.Integer, primary_key=True, autoincrement=True)
    payment_id = db.Column(db.String(36), db.ForeignKey("payments.id"),
                           nullable=False, index=True)
    status = db.Column(db.String(10), nullable=False)
    actor = db.Column(db.String(64), nullable=False)  # user id or "system"
    reason = db.Column(db.String(255))
    created_at = db.Column(db.DateTime, default=utcnow, nullable=False)

    def to_dict(self):
        return {"status": self.status, "by": self.actor,
                "reason": self.reason,
                "at": self.created_at.isoformat() + "Z"}


class AppendOnlyError(RuntimeError):
    pass


def _forbid(mapper, connection, target):
    raise AppendOnlyError(
        f"{target.__tablename__} is append-only: UPDATE/DELETE forbidden")


# Application-level guard (PostgreSQL also has triggers, see migrations/).
for _model in (Payment, PaymentStatusEvent):
    event.listen(_model, "before_update", _forbid)
    event.listen(_model, "before_delete", _forbid)
