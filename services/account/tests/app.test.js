const supertest = require('supertest');
const { buildTestApp, registerUser } = require('./helpers');
const { loadConfig } = require('../src/config');
const { createLogger } = require('../src/logger');

describe('platform endpoints', () => {
  let request;

  beforeAll(async () => {
    request = supertest((await buildTestApp()).app);
  });

  it('GET /health reports ok when the database answers', async () => {
    const res = await request.get('/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
  });

  it('GET /health returns 503 when the database is down', async () => {
    const db = { query: jest.fn().mockRejectedValue(new Error('down')) };
    const { app } = await buildTestApp({ db });
    const res = await supertest(app).get('/health');
    expect(res.status).toBe(503);
  });

  it('GET /metrics exposes Prometheus metrics with route labels', async () => {
    await request.get('/health');
    const res = await request.get('/metrics');
    expect(res.status).toBe(200);
    expect(res.text).toContain('http_requests_total{method="GET",route="/health",status="200"}');
    expect(res.text).toContain('process_cpu_user_seconds_total');
  });

  it('returns 404 JSON for unknown routes', async () => {
    const res = await request.get('/nope');
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'Not found' });
  });

  it('returns 500 without leaking details when something unexpected fails', async () => {
    const db = { query: jest.fn().mockRejectedValue(new Error('secret detail')) };
    const { app } = await buildTestApp({ db });
    const res = await supertest(app).post('/auth/login').send({ phone: '+237600000000', password: 'x' });
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: 'Internal server error' });
  });

  describe('GET /internal/users/:id', () => {
    it('returns the contact details other services need', async () => {
      const { user } = await registerUser(request, 'driver');
      const res = await request.get(`/internal/users/${user.id}`);
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ id: user.id, fullName: user.fullName, phone: user.phone, email: null, role: 'driver' });
    });

    it('returns 404 for an unknown or malformed id', async () => {
      expect((await request.get('/internal/users/00000000-0000-4000-8000-000000000000')).status).toBe(404);
      expect((await request.get('/internal/users/abc')).status).toBe(404);
    });
  });
});

describe('loadConfig', () => {
  const base = { DATABASE_URL: 'postgres://x', JWT_SECRET: 'a'.repeat(32) };

  it('applies defaults', () => {
    expect(loadConfig(base)).toMatchObject({ port: 3001, jwtExpiresIn: '1h', bcryptRounds: 10 });
  });

  it('reads overrides', () => {
    expect(loadConfig({ ...base, PORT: '4000', BCRYPT_ROUNDS: '12' })).toMatchObject({ port: 4000, bcryptRounds: 12 });
  });

  it('fails on missing variables or a short secret', () => {
    expect(() => loadConfig({})).toThrow('DATABASE_URL, JWT_SECRET');
    expect(() => loadConfig({ ...base, JWT_SECRET: 'short' })).toThrow('at least 32');
  });
});

describe('createLogger', () => {
  it('writes JSON lines at or above the level', () => {
    const lines = [];
    const logger = createLogger('warn', { write: (l) => lines.push(l) });
    logger.info('hidden');
    logger.warn('shown', { a: 1 });
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0])).toMatchObject({ level: 'warn', msg: 'shown', a: 1, service: 'account' });
  });
});
