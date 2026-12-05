"""REST endpoints.

The gateway maps /api/payments/<path> to /<path> on this service
(see infra/gateway/default.conf.template), and blocks /internal/*.
"""
from datetime import date

from flask import Blueprint, g, jsonify, request

from . import services
from .auth import require_role
from .models import ContractTerms, Payment, db
from .services import BusinessError

bp = Blueprint("payments", __name__)
internal = Blueprint("internal", __name__, url_prefix="/internal")


@bp.errorhandler(BusinessError)
@internal.errorhandler(BusinessError)
def _business_error(err):
    return jsonify(error=str(err)), err.status


def _terms_or_404(contract_id):
    terms = db.session.get(ContractTerms, contract_id)
    if terms is None:
        raise BusinessError("unknown contract", 404)
    return terms


def _check_party(driver_id, owner_id):
    if g.role == "admin":
        return
    if g.user_id not in (driver_id, owner_id):
        raise BusinessError("not your contract", 403)


def _payment_or_404(payment_id):
    p = db.session.get(Payment, payment_id)
    if p is None:
        raise BusinessError("unknown payment", 404)
    return p


@internal.post("/contracts")
def register_contract_terms():
    """Called by the Contract service when a contract is created.

    Service-to-service route: the gateway blocks /internal/*, so it is
    reachable only inside Docker Compose or the cluster.
    """
    d = request.get_json(force=True)
    try:
        terms = ContractTerms(
            contract_id=d["contractId"], driver_id=d["driverId"],
            owner_id=d["ownerId"], daily_amount=int(d["dailyAmount"]),
            start_date=date.fromisoformat(d["startDate"]))
    except (KeyError, ValueError) as exc:
        raise BusinessError(f"invalid body: {exc}")
    if terms.daily_amount <= 0:
        raise BusinessError("dailyAmount must be positive")
    db.session.merge(terms)
    db.session.commit()
    return jsonify(contractId=terms.contract_id), 201


@bp.post("/")
@require_role("driver", "owner", "admin")
def create_payment():
    d = request.get_json(force=True)
    terms = _terms_or_404(d.get("contractId"))
    _check_party(terms.driver_id, terms.owner_id)
    try:
        amount = int(d.get("amount", 0))
        pay_date = date.fromisoformat(d["date"]) if d.get("date") else None
    except ValueError as exc:
        raise BusinessError(f"invalid body: {exc}")
    p = services.record_payment(terms, amount,
                                (d.get("method") or "CASH").upper(),
                                g.user_id, pay_date, d.get("phone"),
                                note=d.get("note"))
    return jsonify(p.to_dict()), 201


@bp.get("/<payment_id>")
@require_role("driver", "owner", "admin")
def get_payment(payment_id):
    p = _payment_or_404(payment_id)
    _check_party(p.driver_id, p.owner_id)
    return jsonify(p.to_dict())


@bp.post("/<payment_id>/confirm")
@require_role("owner", "admin")
def confirm_payment(payment_id):
    p = _payment_or_404(payment_id)
    _check_party(None, p.owner_id)
    return jsonify(services.confirm(p, g.user_id).to_dict())


@bp.post("/<payment_id>/dispute")
@require_role("owner", "admin")
def dispute_payment(payment_id):
    p = _payment_or_404(payment_id)
    _check_party(None, p.owner_id)
    reason = (request.get_json(silent=True) or {}).get("reason")
    return jsonify(services.dispute(p, g.user_id, reason).to_dict())


@bp.post("/<payment_id>/corrections")
@require_role("driver", "owner", "admin")
def correct_payment(payment_id):
    """A correction is a NEW row linked to the original (append-only)."""
    original = _payment_or_404(payment_id)
    _check_party(original.driver_id, original.owner_id)
    d = request.get_json(force=True)
    if not d.get("note"):
        raise BusinessError("a note explaining the correction is required")
    terms = _terms_or_404(original.contract_id)
    p = services.record_payment(terms, int(d.get("amount", 0)), "CASH",
                                g.user_id, corrects=original,
                                note=d["note"])
    return jsonify(p.to_dict()), 201


@bp.get("/")
@require_role("driver", "owner", "admin")
def list_payments():
    q = Payment.query
    if g.role == "driver":
        q = q.filter_by(driver_id=g.user_id)
    elif g.role == "owner":
        q = q.filter_by(owner_id=g.user_id)
    if request.args.get("contractId"):
        q = q.filter_by(contract_id=request.args["contractId"])
    items = [p.to_dict() for p in
             q.order_by(Payment.pay_date.desc(), Payment.created_at.desc())]
    if request.args.get("status"):
        items = [i for i in items
                 if i["status"] == request.args["status"].upper()]
    return jsonify(items)


@bp.get("/contracts/<contract_id>/balance")
@require_role("driver", "owner", "admin")
def contract_balance(contract_id):
    terms = _terms_or_404(contract_id)
    _check_party(terms.driver_id, terms.owner_id)
    return jsonify(services.balance(terms))


@bp.get("/drivers/<driver_id>/balance")
@require_role("driver", "owner", "admin")
def driver_balance(driver_id):
    all_terms = ContractTerms.query.filter_by(driver_id=driver_id).all()
    if g.role == "driver" and g.user_id != driver_id:
        raise BusinessError("not your account", 403)
    if g.role == "owner":
        all_terms = [t for t in all_terms if t.owner_id == g.user_id]
    items = [services.balance(t) for t in all_terms]
    return jsonify(driverId=driver_id, contracts=items,
                   totalOwed=sum(i["owed"] for i in items))
