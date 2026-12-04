const { randomUUID } = require('node:crypto');
const amqp = require('amqplib');

// Shared topic exchange for every RecettePay event (see docs/events.md).
const EXCHANGE = 'recettepay.events';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function connectWithRetry({ url, logger, amqpLib, retries, delayMs }) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await amqpLib.connect(url);
    } catch (err) {
      if (attempt >= retries) throw err;
      logger.warn('RabbitMQ not reachable, retrying', { attempt, error: err.message });
      await sleep(delayMs);
    }
  }
}

/**
 * Connects to RabbitMQ and returns { publish, subscribe, close }.
 * `onClose` runs if the connection drops; the server exits so Docker/Kubernetes restarts it.
 */
async function connectBus({ url, logger, amqpLib = amqp, retries = 10, delayMs = 3000, onClose = () => {} }) {
  const connection = await connectWithRetry({ url, logger, amqpLib, retries, delayMs });
  const channel = await connection.createConfirmChannel();
  await channel.assertExchange(EXCHANGE, 'topic', { durable: true });
  await channel.prefetch(10);

  let closing = false;
  connection.on('close', () => {
    if (!closing) onClose();
  });
  connection.on('error', (err) => logger.error('RabbitMQ connection error', { error: err.message }));

  return {
    async publish(routingKey, payload) {
      channel.publish(EXCHANGE, routingKey, Buffer.from(JSON.stringify(payload)), {
        persistent: true,
        contentType: 'application/json',
        type: routingKey,
        messageId: randomUUID(),
        timestamp: Math.floor(Date.now() / 1000),
        appId: 'account-service',
      });
      await channel.waitForConfirms();
    },

    /** Binds `queue` to `routingKey` and calls `handler(payload)` for each message. */
    async subscribe(queue, routingKey, handler) {
      await channel.assertQueue(queue, { durable: true });
      await channel.bindQueue(queue, EXCHANGE, routingKey);
      await channel.consume(queue, async (msg) => {
        if (!msg) return;
        let payload;
        try {
          payload = JSON.parse(msg.content.toString());
        } catch {
          logger.error('Dropping message that is not valid JSON', { queue });
          channel.nack(msg, false, false);
          return;
        }
        try {
          await handler(payload);
          channel.ack(msg);
        } catch (err) {
          // Retry once (requeue), then drop to avoid an endless poison-message loop.
          const requeue = !msg.fields.redelivered;
          logger.error('Event handler failed', { queue, routingKey, requeue, error: err.message });
          channel.nack(msg, false, requeue);
        }
      });
    },

    async close() {
      closing = true;
      await connection.close();
    },
  };
}

module.exports = { connectBus, EXCHANGE };
