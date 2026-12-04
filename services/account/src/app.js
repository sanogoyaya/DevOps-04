const express = require('express');
const { notFound, errorHandler } = require('./errors');
const { requireAuth } = require('./auth/middleware');
const { usersRepository } = require('./repositories/users');
const { vehiclesRepository } = require('./repositories/vehicles');
const { authRoutes } = require('./routes/auth');
const { accountRoutes } = require('./routes/accounts');
const { vehicleRoutes } = require('./routes/vehicles');
const { internalRoutes } = require('./routes/internal');

/**
 * Builds the Express app. Everything external (database, event bus) is passed in,
 * so tests can use an in-memory database and a fake bus.
 */
function createApp({ db, bus, config, logger, metrics }) {
  const users = usersRepository(db);
  const vehicles = vehiclesRepository(db);
  const deps = { users, vehicles, bus, config, logger, metrics };

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1); // behind the NGINX gateway
  app.use(metrics.httpMiddleware);
  app.use(express.json({ limit: '100kb' }));

  app.get('/health', async (_req, res) => {
    try {
      await db.query('SELECT 1');
      res.json({ status: 'ok' });
    } catch (err) {
      logger.error('Health check failed', { error: err.message });
      res.status(503).json({ status: 'error', database: 'unreachable' });
    }
  });

  app.get('/metrics', async (_req, res) => {
    res.set('Content-Type', metrics.registry.contentType);
    res.send(await metrics.registry.metrics());
  });

  app.use('/auth', authRoutes(deps));
  app.use('/accounts', requireAuth(config.jwtSecret), accountRoutes(deps));
  app.use('/vehicles', requireAuth(config.jwtSecret), vehicleRoutes(deps));
  app.use('/internal', internalRoutes(deps));

  app.use(notFound);
  app.use(errorHandler(logger));
  return app;
}

module.exports = { createApp };
