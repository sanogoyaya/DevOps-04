const { loadConfig } = require('./config');
const { createLogger } = require('./logger');
const { createPool, migrate } = require('./db');
const { createMetrics } = require('./metrics');
const { connectBus } = require('./events/bus');
const { vehiclesRepository } = require('./repositories/vehicles');
const {
  contractCompletedHandler, CONTRACT_COMPLETED, CONTRACT_COMPLETED_QUEUE,
} = require('./events/handlers');
const { createApp } = require('./app');

async function main() {
  const config = loadConfig();
  const logger = createLogger(config.logLevel);
  const metrics = createMetrics();

  const db = createPool(config.databaseUrl);
  await migrate(db);
  logger.info('Database schema ready');

  const bus = await connectBus({
    url: config.rabbitmqUrl,
    logger,
    onClose: () => {
      logger.error('RabbitMQ connection lost, exiting so the container restarts');
      process.exit(1);
    },
  });
  await bus.subscribe(
    CONTRACT_COMPLETED_QUEUE,
    CONTRACT_COMPLETED,
    contractCompletedHandler({ vehicles: vehiclesRepository(db), logger, metrics }),
  );
  logger.info('Connected to RabbitMQ');

  const app = createApp({ db, bus, config, logger, metrics });
  const server = app.listen(config.port, () => logger.info('Account service listening', { port: config.port }));

  const shutdown = async (signal) => {
    logger.info('Shutting down', { signal });
    server.close();
    await bus.close().catch(() => {});
    await db.end().catch(() => {});
    process.exit(0);
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

main().catch((err) => {
  console.error(JSON.stringify({ level: 'error', service: 'account', msg: 'Start-up failed', error: err.message }));
  process.exit(1);
});
