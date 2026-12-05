FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PORT=3004

WORKDIR /app

RUN groupadd --system app && \
    useradd --system --gid app app

COPY requirements.txt .

RUN pip install --no-cache-dir -r requirements.txt

COPY app/ ./app/
COPY wsgi.py .

RUN chown -R app:app /app

USER app

EXPOSE 3004

CMD ["gunicorn", "--bind", "0.0.0.0:3004", "--workers", "2", "wsgi:app"]
