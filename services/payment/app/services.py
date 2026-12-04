"""Business rules of the Payment service."""
from datetime import date, timedelta

from flask import current_app

from .models import (CONFIRMED, DISPUTED, PENDING, ContractTerms, Payment,
                     PaymentStatusEvent, db, utcnow)


class BusinessError(Exception):
    def __init__(self, message, status=400):
        super().__init__(message)
        self.status = status


def _bus():
    return current_app.extensions["event_bus"]


def _add_status(payment, status, actor, reason=None):
    db.session.add(PaymentStatusEvent(payment_id=payment.id, status=status,
                                      actor=actor, reason=reason))


def _publish_confirmed(payment, actor):
    _bus().publish("payment.confirmed", {
        "paymentId": payment.id, "contractId": payment.contract_id,
        "amount": payment.amount, "confirmedBy": actor,
        "correctsId": payment.corrects_id,
    })


def record_payment(terms, amount, method, actor, pay_date=None,
                   phone=None, corrects=None, note=None):
    if amount == 0 or (amount < 0 and corrects is None):
        raise BusinessError("amount must be positive")
    if method not in ("CASH", "MOMO"):
        raise BusinessError("method must be CASH or MOMO")

    provider_ref, status, status_actor = None, PENDING, actor
    if method == "MOMO":
        if not phone:
            raise BusinessError("phone is required for MOMO")
        result = current_app.extensions["payment_provider"].request_payment(
            phone, amount, f"recette-{terms.contract_id}")
        if result["status"] == "FAILED":
            raise BusinessError("Mobile Money payment failed", 402)
        provider_ref = result["ref"]
        if result["status"] == "SUCCESSFUL":
            status, status_actor = CONFIRMED, "momo"

    payment = Payment(
        contract_id=terms.contract_id, driver_id=terms.driver_id,
        owner_id=terms.owner_id, amount=amount, method=method,
        pay_date=pay_date or date.today(), provider_ref=provider_ref,
        corrects_id=corrects.id if corrects else None, note=note,
        created_by=actor)
    db.session.add(payment)
    db.session.flush()
    _add_status(payment, PENDING, actor)
    if status == CONFIRMED:
        _add_status(payment, CONFIRMED, status_actor, "Mobile Money proof")
    db.session.commit()
    db.session.refresh(payment)

    _bus().publish("payment.recorded", {
        "paymentId": payment.id, "driverId": payment.driver_id,
        "ownerId": payment.owner_id, "amount": payment.amount,
        "method": payment.method, "date": payment.pay_date.isoformat(),
    })
    if status == CONFIRMED:
        _publish_confirmed(payment, status_actor)
    return payment


def confirm(payment, actor):
    if payment.status not in (PENDING, DISPUTED):
        raise BusinessError(f"cannot confirm a {payment.status} payment",
                            409)
    _add_status(payment, CONFIRMED, actor)
    db.session.commit()
    db.session.refresh(payment)
    _publish_confirmed(payment, actor)
    return payment


def dispute(payment, actor, reason):
    if payment.status != PENDING:
        raise BusinessError(f"cannot dispute a {payment.status} payment",
                            409)
    if not reason:
        raise BusinessError("a reason is required to dispute")
    _add_status(payment, DISPUTED, actor, reason)
    db.session.commit()
    db.session.refresh(payment)
    _bus().publish("payment.disputed", {
        "paymentId": payment.id, "contractId": payment.contract_id,
        "reason": reason})
    return payment


def balance(terms, today=None):
    today = today or date.today()
    days = max((today - terms.start_date).days + 1, 0)
    expected = days * terms.daily_amount
    payments = Payment.query.filter_by(contract_id=terms.contract_id).all()
    confirmed = sum(p.amount for p in payments if p.status == CONFIRMED)
    pending = sum(p.amount for p in payments if p.status == PENDING)
    disputed = sum(p.amount for p in payments if p.status == DISPUTED)
    owed = max(expected - confirmed, 0)
    return {
        "contractId": terms.contract_id, "driverId": terms.driver_id,
        "dailyAmount": terms.daily_amount, "daysElapsed": days,
        "expected": expected, "paid": confirmed, "pending": pending,
        "disputed": disputed, "owed": owed,
        "daysLate": owed // terms.daily_amount if terms.daily_amount else 0,
    }


def auto_confirm_expired(hours):
    """Pending for more than `hours` with no answer -> Confirmed."""
    limit = utcnow() - timedelta(hours=hours)
    done = []
    for p in Payment.query.filter_by(method="CASH").all():
        if p.status == PENDING and p.status_events[-1].created_at <= limit:
            _add_status(p, CONFIRMED, "system",
                        f"no answer from owner after {hours}h")
            done.append(p)
    db.session.commit()
    for p in done:
        db.session.refresh(p)
        _publish_confirmed(p, "system")
    return done


def sync_momo():
    """Follow up Mobile Money payments still PENDING at the provider."""
    provider = current_app.extensions["payment_provider"]
    changed = []
    for p in Payment.query.filter_by(method="MOMO").all():
        if p.status != PENDING or not p.provider_ref:
            continue
        result = provider.check_status(p.provider_ref)
        if result == "SUCCESSFUL":
            _add_status(p, CONFIRMED, "momo", "Mobile Money proof")
            changed.append((p, CONFIRMED))
        elif result == "FAILED":
            _add_status(p, DISPUTED, "momo", "Mobile Money payment failed")
            changed.append((p, DISPUTED))
    db.session.commit()
    for p, status in changed:
        db.session.refresh(p)
        if status == CONFIRMED:
            _publish_confirmed(p, "momo")
        else:
            _bus().publish("payment.disputed", {
                "paymentId": p.id, "contractId": p.contract_id,
                "reason": "Mobile Money payment failed"})
    return changed


def detect_late(today=None):
    late = []
    for terms in ContractTerms.query.filter_by(active=True).all():
        b = balance(terms, today)
        if b["daysLate"] >= 1:
            _bus().publish("payment.late", {
                "driverId": terms.driver_id,
                "contractId": terms.contract_id,
                "daysLate": b["daysLate"], "amountOwed": b["owed"]})
            late.append(b)
    return late
