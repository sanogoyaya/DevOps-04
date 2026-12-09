from datetime import date, timedelta

import pytest

from app import services
from app.models import (AppendOnlyError, ContractTerms, Payment,
                        PaymentStatusEvent, db)
from tests.conftest import auth

DRIVER, OWNER = auth("d1", "driver"), auth("o1", "owner")


def pay(client, **extra):
    body = {"contractId": "c1", "amount": 5000, "method": "CASH"}
    body.update(extra)
    return client.post("/", json=body, headers=DRIVER)


def test_health(client):
    assert client.get("/health").json["status"] == "ok"


def test_requires_token(client):
    assert client.get("/").status_code == 401
    bad = {"Authorization": "Bearer nope"}
    assert client.get("/", headers=bad).status_code == 401


def test_wrong_role(client, contract):
    r = client.post("/x/confirm", headers=DRIVER)
    assert r.status_code == 403


def test_database_url_postgres_scheme(monkeypatch):
    from app import _db_url
    monkeypatch.setenv("DATABASE_URL", "postgres://u:p@h:5432/payment")
    assert _db_url() == "postgresql+psycopg2://u:p@h:5432/payment"
    monkeypatch.setenv("DATABASE_URL", "postgresql://u:p@h:5432/payment")
    assert _db_url() == "postgresql+psycopg2://u:p@h:5432/payment"


def test_cash_payment_is_pending_and_published(client, contract, bus):
    r = pay(client)
    assert r.status_code == 201
    assert r.json["status"] == "PENDING"
    ev = bus.published[-1]
    assert ev["event"] == "payment.recorded"
    assert ev["data"]["amount"] == 5000
    assert set(ev["data"]) == {"paymentId", "driverId", "ownerId",
                               "amount", "method", "date"}


def test_owner_confirms(client, contract, bus):
    pid = pay(client).json["paymentId"]
    r = client.post(f"/{pid}/confirm", headers=OWNER)
    assert r.json["status"] == "CONFIRMED"
    statuses = [h["status"] for h in r.json["history"]]
    assert statuses == ["PENDING", "CONFIRMED"]
    assert bus.published[-1]["event"] == "payment.confirmed"
    assert bus.published[-1]["data"]["confirmedBy"] == "o1"
    # cannot confirm twice
    again = client.post(f"/{pid}/confirm", headers=OWNER)
    assert again.status_code == 409


def test_owner_disputes_then_resolves(client, contract, bus):
    pid = pay(client).json["paymentId"]
    no_reason = client.post(f"/{pid}/dispute", json={},
                            headers=OWNER)
    assert no_reason.status_code == 400
    r = client.post(f"/{pid}/dispute",
                    json={"reason": "not received"}, headers=OWNER)
    assert r.json["status"] == "DISPUTED"
    assert bus.published[-1]["event"] == "payment.disputed"
    again = client.post(f"/{pid}/dispute",
                        json={"reason": "x"}, headers=OWNER)
    assert again.status_code == 409
    ok = client.post(f"/{pid}/confirm", headers=OWNER)
    assert ok.json["status"] == "CONFIRMED"


def test_other_owner_cannot_confirm(client, contract):
    pid = pay(client).json["paymentId"]
    r = client.post(f"/{pid}/confirm",
                    headers=auth("o2", "owner"))
    assert r.status_code == 403


def test_momo_payment_is_confirmed_automatically(client, contract, bus):
    r = pay(client, method="MOMO", phone="677000000")
    assert r.json["status"] == "CONFIRMED"
    events = [e["event"] for e in bus.published]
    assert events[-2:] == ["payment.recorded", "payment.confirmed"]
    assert bus.published[-1]["data"]["confirmedBy"] == "momo"


def test_momo_failures(client, contract):
    assert pay(client, method="MOMO").status_code == 400
    assert pay(client, method="MOMO",
               phone="000000000").status_code == 402


@pytest.mark.parametrize("extra,code", [
    ({"amount": 0}, 400), ({"amount": -10}, 400),
    ({"method": "BITCOIN"}, 400), ({"contractId": "nope"}, 404),
    ({"date": "not-a-date"}, 400),
])
def test_invalid_payments(client, contract, extra, code):
    assert pay(client, **extra).status_code == code


def test_driver_of_other_contract_cannot_pay(client, contract):
    r = client.post("/",
                    json={"contractId": "c1", "amount": 5000},
                    headers=auth("d2", "driver"))
    assert r.status_code == 403


def test_correction_is_a_new_row(client, contract):
    pid = pay(client).json["paymentId"]
    no_note = client.post(f"/{pid}/corrections",
                          json={"amount": -1000}, headers=DRIVER)
    assert no_note.status_code == 400
    r = client.post(f"/{pid}/corrections",
                    json={"amount": -1000, "note": "typo"},
                    headers=DRIVER)
    assert r.status_code == 201
    assert r.json["correctsId"] == pid
    assert r.json["paymentId"] != pid
    original = client.get(f"/{pid}", headers=DRIVER).json
    assert original["amount"] == 5000  # original untouched


def test_ledger_is_append_only(app, client, contract):
    pid = pay(client).json["paymentId"]
    with app.app_context():
        p = db.session.get(Payment, pid)
        p.amount = 1
        with pytest.raises(AppendOnlyError):
            db.session.commit()
        db.session.rollback()
        p = db.session.get(Payment, pid)
        db.session.delete(p)
        with pytest.raises(AppendOnlyError):
            db.session.commit()
        db.session.rollback()
        ev = PaymentStatusEvent.query.first()
        ev.status = "CONFIRMED"
        with pytest.raises(AppendOnlyError):
            db.session.commit()


def test_list_and_filters(client, contract):
    pid = pay(client).json["paymentId"]
    pay(client)
    client.post(f"/{pid}/confirm", headers=OWNER)
    assert len(client.get("/", headers=DRIVER).json) == 2
    assert len(client.get("/?status=confirmed",
                          headers=OWNER).json) == 1
    assert len(client.get("/?contractId=c1",
                          headers=auth("a", "admin")).json) == 2
    assert client.get("/",
                      headers=auth("d9", "driver")).json == []
    assert client.get("/zzz",
                      headers=DRIVER).status_code == 404


def test_balance(app, client, contract):
    pid = pay(client, amount=5000).json["paymentId"]
    client.post(f"/{pid}/confirm", headers=OWNER)
    pay(client, amount=5000)
    r = client.get("/contracts/c1/balance", headers=DRIVER)
    b = r.json
    days = (date.today() - date(2026, 12, 1)).days + 1
    assert b["expected"] == days * 5000
    assert b["paid"] == 5000 and b["pending"] == 5000
    assert b["owed"] == max(days * 5000 - 5000, 0)
    d = client.get("/drivers/d1/balance", headers=OWNER).json
    assert d["totalOwed"] == b["owed"]
    assert client.get("/drivers/d1/balance",
                      headers=auth("d2", "driver")).status_code == 403


def test_balance_service_with_fixed_day(app, contract):
    with app.app_context():
        terms = db.session.get(ContractTerms, "c1")
        b = services.balance(terms, today=date(2026, 12, 3))
        assert b["expected"] == 15000 and b["daysLate"] == 3


def test_register_contract_validation(client):
    r = client.post("/internal/contracts", json={"contractId": "x"})
    assert r.status_code == 400
    r = client.post("/internal/contracts", json={
        "contractId": "x", "driverId": "d", "ownerId": "o",
        "dailyAmount": 0, "startDate": "2026-12-01"})
    assert r.status_code == 400


def test_auto_confirm_job(app, client, contract, bus):
    pid = pay(client).json["paymentId"]
    with app.app_context():
        assert services.auto_confirm_expired(24) == []
        assert len(services.auto_confirm_expired(0)) == 1
        p = db.session.get(Payment, pid)
        assert p.status == "CONFIRMED"
        assert p.status_events[-1].actor == "system"
    assert bus.published[-1]["data"]["confirmedBy"] == "system"


def test_detect_late_job(app, contract, bus):
    with app.app_context():
        late = services.detect_late(today=date(2026, 12, 2))
        assert late[0]["daysLate"] == 2
        assert bus.published[-1]["event"] == "payment.late"
        assert bus.published[-1]["data"]["amountOwed"] == 10000
        assert services.detect_late(today=date(2026, 11, 1)) == []


def test_cli_jobs(app, contract):
    runner = app.test_cli_runner()
    r = runner.invoke(args=["jobs", "auto-confirm"])
    assert "auto-confirmed 0" in r.output
    r = runner.invoke(args=["jobs", "detect-late"])
    assert "payment.late" in r.output


def test_payment_with_explicit_date(client, contract):
    day = (date.today() - timedelta(days=1)).isoformat()
    assert pay(client, date=day).json["date"] == day


def test_momo_pending_then_synced(app, client, contract, bus):
    ok = pay(client, method="MOMO", phone="pending-ok").json
    ko = pay(client, method="MOMO", phone="pending-fail").json
    assert ok["status"] == ko["status"] == "PENDING"
    with app.app_context():
        assert services.auto_confirm_expired(0) == []  # MOMO not auto
        assert len(services.sync_momo()) == 2
        assert db.session.get(Payment, ok["paymentId"]).status == "CONFIRMED"
        assert db.session.get(Payment, ko["paymentId"]).status == "DISPUTED"
        assert services.sync_momo() == []
    runner = app.test_cli_runner()
    assert "updated 0" in runner.invoke(args=["jobs", "check-momo"]).output


def test_token_cache_reuses_token_until_expiry():
    from app.providers import TokenCache
    now = [1000.0]
    calls = []

    def fetch():
        calls.append(1)
        return f"tok{len(calls)}", 3600

    cache = TokenCache(fetch, margin=600, clock=lambda: now[0])
    assert cache.get() == "tok1"
    now[0] += 2999          # 50 min later: still valid
    assert cache.get() == "tok1"
    now[0] += 2             # 50 min + 1 s: renewed
    assert cache.get() == "tok2"
    cache.clear()
    assert cache.get() == "tok3"
