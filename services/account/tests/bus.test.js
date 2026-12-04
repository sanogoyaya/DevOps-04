const { EventEmitter } = require('node:events');
const { connectBus, EXCHANGE } = require('../src/events/bus');
const { createLogger } = require('../src/logger');

function fakeAmqp() {
  const channel = {
    assertExchange: jest.fn(), prefetch: jest.fn(), assertQueue: jest.fn(), bindQueue: jest.fn(),
    publish: jest.fn(), waitForConfirms: jest.fn(), ack: jest.fn(), nack: jest.fn(),
    consume: jest.fn(async (_queue, fn) => { channel.deliver = fn; }),
  };
  const connection = Object.assign(new EventEmitter(), {
    createConfirmChannel: jest.fn(async () => channel),
    close: jest.fn(async () => {}),
  });
  return { channel, connection, lib: { connect: jest.fn(async () => connection) } };
}

const logger = createLogger('silent');
const message = (body, redelivered = false) => ({ content: Buffer.from(body), fields: { redelivered } });

describe('event bus', () => {
  it('declares the topic exchange and publishes persistent JSON', async () => {
    const { channel, lib } = fakeAmqp();
    const bus = await connectBus({ url: 'amqp://x', logger, amqpLib: lib });
    expect(channel.assertExchange).toHaveBeenCalledWith(EXCHANGE, 'topic', { durable: true });

    await bus.publish('driver.assigned', { driverId: 'd' });
    const [exchange, key, body, options] = channel.publish.mock.calls[0];
    expect(exchange).toBe('recettepay.events');
    expect(key).toBe('driver.assigned');
    expect(JSON.parse(body.toString())).toEqual({ driverId: 'd' });
    expect(options).toMatchObject({ persistent: true, contentType: 'application/json', type: 'driver.assigned' });
    expect(channel.waitForConfirms).toHaveBeenCalled();
  });

  it('retries the connection, then gives up', async () => {
    const { lib, connection } = fakeAmqp();
    lib.connect.mockRejectedValueOnce(new Error('refused')).mockResolvedValueOnce(connection);
    await connectBus({ url: 'amqp://x', logger, amqpLib: lib, delayMs: 1 });
    expect(lib.connect).toHaveBeenCalledTimes(2);

    lib.connect.mockRejectedValue(new Error('refused'));
    await expect(connectBus({ url: 'amqp://x', logger, amqpLib: lib, retries: 2, delayMs: 1 })).rejects.toThrow('refused');
  });

  it('acks handled messages, retries a failure once, drops bad JSON', async () => {
    const { channel, lib } = fakeAmqp();
    const bus = await connectBus({ url: 'amqp://x', logger, amqpLib: lib });
    const handler = jest.fn().mockResolvedValueOnce().mockRejectedValue(new Error('db down'));
    await bus.subscribe('account.contract.completed', 'contract.completed', handler);
    expect(channel.bindQueue).toHaveBeenCalledWith('account.contract.completed', EXCHANGE, 'contract.completed');

    const ok = message('{"contractId":"c"}');
    await channel.deliver(ok);
    expect(handler).toHaveBeenCalledWith({ contractId: 'c' });
    expect(channel.ack).toHaveBeenCalledWith(ok);

    const first = message('{}');
    await channel.deliver(first);
    expect(channel.nack).toHaveBeenLastCalledWith(first, false, true);

    const again = message('{}', true);
    await channel.deliver(again);
    expect(channel.nack).toHaveBeenLastCalledWith(again, false, false);

    const bad = message('not json');
    await channel.deliver(bad);
    expect(channel.nack).toHaveBeenLastCalledWith(bad, false, false);

    await channel.deliver(null); // consumer cancelled by the broker
  });

  it('calls onClose when the connection drops, but not on a normal close', async () => {
    const { connection, lib } = fakeAmqp();
    const onClose = jest.fn();
    const bus = await connectBus({ url: 'amqp://x', logger, amqpLib: lib, onClose });
    connection.emit('error', new Error('boom'));
    connection.emit('close');
    expect(onClose).toHaveBeenCalledTimes(1);

    await bus.close();
    connection.emit('close');
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
