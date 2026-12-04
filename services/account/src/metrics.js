const client = require('prom-client');

/** One registry per app instance, so tests can build several apps without name clashes. */
function createMetrics() {
  const registry = new client.Registry();
  client.collectDefaultMetrics({ register: registry });

  const httpRequests = new client.Counter({
    name: 'http_requests_total',
    help: 'HTTP requests handled',
    labelNames: ['method', 'route', 'status'],
    registers: [registry],
  });
  const httpDuration = new client.Histogram({
    name: 'http_request_duration_seconds',
    help: 'HTTP request latency in seconds',
    labelNames: ['method', 'route', 'status'],
    buckets: [0.01, 0.05, 0.1, 0.3, 0.5, 1, 2, 5],
    registers: [registry],
  });

  const metrics = {
    registry,
    registrations: new client.Counter({
      name: 'account_registrations_total', help: 'Accounts created', labelNames: ['role'], registers: [registry],
    }),
    logins: new client.Counter({
      name: 'account_logins_total', help: 'Login attempts', labelNames: ['result'], registers: [registry],
    }),
    assignments: new client.Counter({
      name: 'account_driver_assignments_total', help: 'Drivers assigned to vehicles', registers: [registry],
    }),
    eventsPublished: new client.Counter({
      name: 'account_events_published_total', help: 'Events published', labelNames: ['event', 'result'], registers: [registry],
    }),
    eventsConsumed: new client.Counter({
      name: 'account_events_consumed_total', help: 'Events consumed', labelNames: ['event', 'result'], registers: [registry],
    }),
  };

  metrics.httpMiddleware = (req, res, next) => {
    const end = httpDuration.startTimer();
    res.on('finish', () => {
      // Use the route pattern (/vehicles/:id), never the raw URL, to keep label cardinality low.
      const route = req.route ? `${req.baseUrl}${req.route.path}` : 'unmatched';
      const labels = { method: req.method, route, status: String(res.statusCode) };
      httpRequests.inc(labels);
      end(labels);
    });
    next();
  };

  return metrics;
}

module.exports = { createMetrics };
