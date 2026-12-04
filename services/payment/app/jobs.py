"""Scheduled jobs, run as Kubernetes CronJobs:

    flask --app app jobs auto-confirm   (every 15 minutes)
    flask --app app jobs check-momo     (every 2 minutes)
    flask --app app jobs detect-late    (every day at 20:00)
"""
import click
from flask import current_app

from . import services


def register_commands(app):
    @app.cli.group("jobs")
    def jobs():
        """Payment scheduled jobs."""

    @jobs.command("auto-confirm")
    def auto_confirm():
        hours = current_app.config["AUTO_CONFIRM_HOURS"]
        done = services.auto_confirm_expired(hours)
        click.echo(f"auto-confirmed {len(done)} payment(s)")

    @jobs.command("check-momo")
    def check_momo():
        changed = services.sync_momo()
        click.echo(f"updated {len(changed)} Mobile Money payment(s)")

    @jobs.command("detect-late")
    def detect_late():
        late = services.detect_late()
        click.echo(f"published payment.late for {len(late)} contract(s)")
