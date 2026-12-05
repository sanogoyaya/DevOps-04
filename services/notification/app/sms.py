"""SMS delivery providers for the Notification Service."""

import logging
import os

logger = logging.getLogger(__name__)


class SMSProvider:
    """Handle SMS delivery through the configured provider."""

    def __init__(self, provider=None):
        self.provider = provider or os.getenv("SMS_PROVIDER", "console")

    def send(self, phone, message):
        """Send an SMS and return its delivery information."""
        if not phone:
            raise ValueError("Recipient phone number is required")

        if self.provider == "console":
            logger.info("SMS to %s: %s", phone, message)

            return {
                "status": "SENT",
                "provider": "console",
                "provider_message_id": None,
            }

        raise ValueError(
            f"Unsupported SMS provider: {self.provider}"
        )
