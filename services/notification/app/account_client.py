"""Client for retrieving user information from the Account Service."""

import logging

import requests
from flask import current_app

logger = logging.getLogger(__name__)


class AccountClient:
    """Retrieve user contact information from the Account Service."""

    def __init__(self, base_url=None):
        self.base_url = (
            base_url
            or current_app.config["ACCOUNT_SERVICE_URL"]
        ).rstrip("/")

    def get_user(self, user_id):
        """Retrieve a user by ID."""
        url = f"{self.base_url}/internal/users/{user_id}"

        try:
            response = requests.get(url, timeout=5)
            response.raise_for_status()
            data = response.json()

            # Support either a direct user object or a wrapped response.
            return data.get("user", data)

        except requests.RequestException:
            logger.exception(
                "Could not retrieve user %s from Account Service",
                user_id,
            )
            return None

    def get_phone(self, user_id):
        """Retrieve a user's phone number."""
        user = self.get_user(user_id)

        if not user:
            return None

        return user.get("phone")
