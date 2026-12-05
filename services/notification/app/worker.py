"""Background RabbitMQ worker for the Notification Service."""

import logging

from . import create_app
from .consumers import start_consumers

logging.basicConfig(level=logging.INFO)

app = create_app()


if __name__ == "__main__":
    start_consumers(app)
