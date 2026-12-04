const { newDb } = require('pg-mem');
const { migrate } = require('../src/db');
const { createApp } = require('../src/app');
const { createLogger } = require('../src/logger');
const { createMetrics } = require('../src/metrics');

const config = {
  port: 0,
  jwtSecret: 'test-secret-that-is-at-least-32-characters-long',
  jwtExpiresIn: '1h',
  bcryptRounds: 4,
};

/** In-memory PostgreSQL with the real schema applied. */
async function createTestDb() {
  const mem = newDb();
  const { Pool } = mem.adapters.createPg();
  const db = new Pool();
  await migrate(db);
  return db;
}

function createFakeBus() {
  return { published: [], publish: jest.fn(async function publish(key, payload) { this.published.push({ key, payload }); }) };
}

async function buildTestApp(overrides = {}) {
  const db = overrides.db || (await createTestDb());
  const bus = overrides.bus || createFakeBus();
  const logger = createLogger('silent');
  const metrics = createMetrics();
  const app = createApp({ db, bus, config, logger, metrics });
  return { app, db, bus, logger, metrics };
}

let phoneCounter = 670000000;
const nextPhone = () => `+237${(phoneCounter += 1)}`;

/** Registers a user through the API and returns { user, token }. */
async function registerUser(request, role, extra = {}) {
  const res = await request.post('/auth/register').send({
    phone: nextPhone(),
    password: 'secret-pass-123',
    role,
    fullName: `Test ${role}`,
    ...extra,
  });
  if (res.status !== 201) throw new Error(`register failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body;
}

module.exports = { config, createTestDb, createFakeBus, buildTestApp, registerUser, nextPhone };
