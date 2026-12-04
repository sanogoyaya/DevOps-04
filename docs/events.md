# RecettePay — Event contracts

Owner: Member 2 (Payment). **Nobody changes a payload without telling the consumers.**

## Broker

- RabbitMQ, one **topic exchange**: `recettepay.events` (durable)
- Routing key = event name (e.g. `payment.confirmed`)
- One durable queue per consumer and event, named `<consumer>.<event>`,
  e.g. `contract.payment.confirmed`, `notification.payment.late`, `account.contract.completed`
- Messages are persistent, `content_type=application/json`, AMQP `type` = event name,
  `message_id` = UUID, `app_id` = `<service>-service`
- Failed messages can go to the dead-letter exchange `recettepay.events.dlx` (queue `dead-letter`)

## Message body

The body is the **payload itself** (flat JSON object, no envelope), as published by the
Account service (`services/account/src/events/bus.js`). Example for `payment.confirmed`:

```json
{ "paymentId": "6f0c…", "contractId": "c-12", "amount": 5000, "confirmedBy": "3f1c…", "correctsId": null }
```

Amounts are integers in FCFA. Dates are ISO 8601 (`YYYY-MM-DD`). IDs are strings (UUIDs).

## Events

| Event | Published by | Consumed by | Payload (`data`) | Effect |
|---|---|---|---|---|
| `driver.assigned` | Account | Contract | `driverId, ownerId, vehicleId` | A contract can be created for this driver and vehicle |
| `payment.recorded` | Payment | Notification | `paymentId, driverId, ownerId, amount, method, date` | Owner is asked to confirm a cash payment |
| `payment.confirmed` | Payment | Contract, Notification | `paymentId, contractId, amount, confirmedBy, correctsId` | Progress +1; SMS receipt to both parties |
| `payment.disputed` | Payment | Notification | `paymentId, contractId, reason` | Both parties are alerted |
| `payment.late` | Payment (daily job) | Notification | `driverId, contractId, daysLate, amountOwed` | Reminder SMS to the driver |
| `contract.completed` | Contract | Account, Notification | `contractId, driverId, vehicleId, type` (`type: "rental"` = no ownership transfer) | Ownership transfer recorded; SMS to both |

### Notes for consumers

- `method` is `CASH` or `MOMO`.
- `confirmedBy` is a user id, `momo` (Mobile Money proof) or `system` (no answer from the owner after 24 h).
- `correctsId` is `null` for a normal payment. When it is set, the payment is a **correction**: Contract must **not** add +1 to progress.
- Consumers must be **idempotent**: the same event can arrive twice. Use `paymentId` / `contractId` to ignore duplicates.

## Helper to copy

- Node.js: `services/account/src/events/bus.js` → `connectBus({ url, logger })`, then `bus.publish(key, payload)` / `bus.subscribe(queue, key, handler)`
- Python: `services/payment/app/events.py` → `consume(url, queue, routing_keys, handler)`

```python
from app.events import consume

def handle(payload):
    print(payload["paymentId"], payload["amount"])

consume("amqp://guest:guest@rabbitmq:5672", "notification.payment.confirmed",
        ["payment.confirmed"], handle)
```
