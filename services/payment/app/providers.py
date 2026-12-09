"""Mobile Money behind a PaymentProvider interface.

Every provider has the same 2 methods, so the rest of the code never
changes when we switch provider (PAYMENT_PROVIDER in .env):

- fake         FakeProvider: tests and local dev, always succeeds
- mtn-sandbox  MtnMomoSandboxProvider: MTN MoMo Collection API (direct)
- campay       CampayProvider: CamPay aggregator (MTN + Orange Money)
"""
import os
import time
import uuid
from abc import ABC, abstractmethod


class TokenCache:
    """Keeps an access token until shortly before it expires.

    MTN MoMo tokens last 60 minutes and MTN asks not to create a new token
    for every transaction; we renew 10 minutes before expiry.
    """

    def __init__(self, fetch, margin=600, clock=time.time):
        self._fetch = fetch      # returns (token, lifetime_in_seconds)
        self._margin = margin
        self._clock = clock
        self._token, self._expires_at = None, 0.0

    def get(self):
        if self._token is None or self._clock() >= self._expires_at:
            token, lifetime = self._fetch()
            self._token = token
            self._expires_at = self._clock() + max(lifetime - self._margin, 0)
        return self._token

    def clear(self):
        self._token, self._expires_at = None, 0.0


class PaymentProvider(ABC):
    @abstractmethod
    def request_payment(self, phone, amount, reference):
        """Ask the payer to pay.

        Return dict(status='SUCCESSFUL'|'PENDING'|'FAILED', ref=...).
        """

    @abstractmethod
    def check_status(self, ref):
        """Return 'SUCCESSFUL', 'PENDING' or 'FAILED' for a payment."""


class FakeProvider(PaymentProvider):
    def __init__(self, fail_phones=("000000000",)):
        self.fail_phones = set(fail_phones)

    def request_payment(self, phone, amount, reference):
        if phone in self.fail_phones:
            return {"status": "FAILED", "ref": f"fake-{uuid.uuid4()}"}
        if phone.startswith("pending"):  # simulate a payer who has to confirm
            return {"status": "PENDING", "ref": f"fake-{phone}"}
        return {"status": "SUCCESSFUL", "ref": f"fake-{uuid.uuid4()}"}

    def check_status(self, ref):
        return "FAILED" if ref.endswith("fail") else "SUCCESSFUL"


class MtnMomoSandboxProvider(PaymentProvider):  # pragma: no cover
    BASE = "https://sandbox.momodeveloper.mtn.com"

    def __init__(self):
        self.sub_key = os.environ["MOMO_SUBSCRIPTION_KEY"]
        self.user = os.environ["MOMO_API_USER"]
        self.api_key = os.environ["MOMO_API_KEY"]
        self._tokens = TokenCache(self._new_token)

    def _new_token(self):
        import requests
        r = requests.post(
            f"{self.BASE}/collection/token/",
            auth=(self.user, self.api_key),
            headers={"Ocp-Apim-Subscription-Key": self.sub_key},
            timeout=15)
        r.raise_for_status()
        data = r.json()
        return data["access_token"], int(data.get("expires_in", 3600))

    def _token(self):
        return self._tokens.get()

    def request_payment(self, phone, amount, reference):
        import requests
        ref = str(uuid.uuid4())
        headers = {
            "Authorization": f"Bearer {self._token()}",
            "X-Reference-Id": ref,
            "X-Target-Environment": "sandbox",
            "Ocp-Apim-Subscription-Key": self.sub_key,
        }
        body = {"amount": str(amount), "currency": "EUR",  # sandbox: EUR
                "externalId": reference,
                "payer": {"partyIdType": "MSISDN", "partyId": phone},
                "payerMessage": "RecettePay", "payeeNote": reference}
        r = requests.post(f"{self.BASE}/collection/v1_0/requesttopay",
                          json=body, headers=headers, timeout=15)
        if r.status_code != 202:
            return {"status": "FAILED", "ref": ref}
        s = requests.get(
            f"{self.BASE}/collection/v1_0/requesttopay/{ref}",
            headers=headers, timeout=15).json()
        return {"status": s.get("status", "PENDING"), "ref": ref}

    def check_status(self, ref):
        import requests
        headers = {"Authorization": f"Bearer {self._token()}",
                   "X-Target-Environment": "sandbox",
                   "Ocp-Apim-Subscription-Key": self.sub_key}
        r = requests.get(f"{self.BASE}/collection/v1_0/requesttopay/{ref}",
                         headers=headers, timeout=15)
        return r.json().get("status", "PENDING")


class CampayProvider(PaymentProvider):  # pragma: no cover
    """CamPay: one API for MTN MoMo and Orange Money in Cameroon.

    Demo account: https://demo.campay.net (register an application to
    get the API username and password). Production: https://campay.net
    The payer receives a USSD prompt and confirms with his PIN, so the
    first answer is usually PENDING; the `check-momo` job follows up.
    """

    def __init__(self):
        self.base = os.getenv("CAMPAY_BASE_URL",
                              "https://demo.campay.net/api")
        self.username = os.environ["CAMPAY_USERNAME"]
        self.password = os.environ["CAMPAY_PASSWORD"]
        self._tokens = TokenCache(self._new_token)

    def _new_token(self):
        import requests
        r = requests.post(f"{self.base}/token/", timeout=15, json={
            "username": self.username, "password": self.password})
        r.raise_for_status()
        data = r.json()
        return data["token"], int(data.get("expires_in", 3600))

    def _headers(self):
        return {"Authorization": f"Token {self._tokens.get()}"}

    def request_payment(self, phone, amount, reference):
        import requests
        body = {"amount": str(amount), "currency": "XAF",
                "from": phone if phone.startswith("237") else "237" + phone,
                "description": "Recette RecettePay",
                "external_reference": reference}
        r = requests.post(f"{self.base}/collect/", json=body, timeout=30,
                          headers=self._headers())
        if r.status_code >= 400:
            return {"status": "FAILED", "ref": None}
        return {"status": "PENDING", "ref": r.json()["reference"]}

    def check_status(self, ref):
        import requests
        r = requests.get(f"{self.base}/transaction/{ref}/", timeout=15,
                         headers=self._headers())
        return r.json().get("status", "PENDING")


def build_payment_provider(config):
    name = config.get("PAYMENT_PROVIDER")
    if name == "mtn-sandbox":
        return MtnMomoSandboxProvider()  # pragma: no cover
    if name == "campay":
        return CampayProvider()  # pragma: no cover
    return FakeProvider()
