const supertest = require('supertest');
const jwt = require('jsonwebtoken');
const { buildTestApp, registerUser, nextPhone, config } = require('./helpers');

describe('auth routes', () => {
  let request;
  let metrics;

  beforeAll(async () => {
    const built = await buildTestApp();
    request = supertest(built.app);
    metrics = built.metrics;
  });

  describe('POST /auth/register', () => {
    it('creates a driver and returns a JWT with sub and role', async () => {
      const phone = nextPhone();
      const res = await request.post('/auth/register').send({
        phone, password: 'secret-pass-123', role: 'driver', fullName: 'Jean Driver', licenseNumber: 'LT-123',
      });
      expect(res.status).toBe(201);
      expect(res.body.user).toMatchObject({ phone, role: 'driver', fullName: 'Jean Driver', licenseNumber: 'LT-123' });
      expect(res.body.user.password_hash).toBeUndefined();
      expect(res.body.tokenType).toBe('Bearer');

      const claims = jwt.verify(res.body.token, config.jwtSecret);
      expect(claims.sub).toBe(res.body.user.id);
      expect(claims.role).toBe('driver');
      expect(claims.exp).toBeGreaterThan(claims.iat);
    });

    it('normalises spaces in the phone number', async () => {
      const res = await request.post('/auth/register').send({
        phone: '+237 699 11 22 33', password: 'secret-pass-123', role: 'owner', fullName: 'Awa Owner',
      });
      expect(res.status).toBe(201);
      expect(res.body.user.phone).toBe('+237699112233');
    });

    it('rejects an invalid body and lists every problem', async () => {
      const res = await request.post('/auth/register').send({ phone: 'abc', password: 'short', role: 'admin', email: 'nope' });
      expect(res.status).toBe(400);
      expect(res.body.details).toEqual(expect.arrayContaining([
        expect.stringContaining('phone'),
        expect.stringContaining('password'),
        expect.stringContaining('role'),
        'fullName is required',
        'email is invalid',
      ]));
    });

    it('rejects a field of the wrong type', async () => {
      const res = await request.post('/auth/register').send({
        phone: nextPhone(), password: 'secret-pass-123', role: 'owner', fullName: 'Ok Name', city: 42,
      });
      expect(res.status).toBe(400);
      expect(res.body.details).toContain('city must be a string');
    });

    it('rejects a duplicate phone with 409', async () => {
      const phone = nextPhone();
      const body = { phone, password: 'secret-pass-123', role: 'owner', fullName: 'First' };
      expect((await request.post('/auth/register').send(body)).status).toBe(201);
      const res = await request.post('/auth/register').send(body);
      expect(res.status).toBe(409);
    });

    it('rejects a duplicate email with 409', async () => {
      await registerUser(request, 'owner', { email: 'dup@example.com' });
      const res = await request.post('/auth/register').send({
        phone: nextPhone(), password: 'secret-pass-123', role: 'owner', fullName: 'Second', email: 'dup@example.com',
      });
      expect(res.status).toBe(409);
    });

    it('returns 400 for a body that is not JSON', async () => {
      const res = await request.post('/auth/register').set('Content-Type', 'application/json').send('{bad json');
      expect(res.status).toBe(400);
      expect(res.body.error).toMatch(/not valid JSON/);
    });
  });

  describe('POST /auth/login', () => {
    it('logs in with the right password', async () => {
      const { user } = await registerUser(request, 'driver');
      const res = await request.post('/auth/login').send({ phone: user.phone, password: 'secret-pass-123' });
      expect(res.status).toBe(200);
      expect(jwt.verify(res.body.token, config.jwtSecret).sub).toBe(user.id);
    });

    it('returns 401 for a wrong password or unknown phone', async () => {
      const { user } = await registerUser(request, 'driver');
      expect((await request.post('/auth/login').send({ phone: user.phone, password: 'wrong-password' })).status).toBe(401);
      expect((await request.post('/auth/login').send({ phone: '+237000000000', password: 'whatever1' })).status).toBe(401);
    });

    it('returns 400 when fields are missing', async () => {
      expect((await request.post('/auth/login').send({})).status).toBe(400);
    });

    it('counts successful and failed logins', async () => {
      const text = await metrics.registry.metrics();
      expect(text).toMatch(/account_logins_total\{result="success"\} \d+/);
      expect(text).toMatch(/account_logins_total\{result="failure"\} \d+/);
    });
  });

  describe('GET /auth/verify', () => {
    it('returns 200 and the user headers for a valid token', async () => {
      const { user, token } = await registerUser(request, 'owner');
      const res = await request.get('/auth/verify').set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(200);
      expect(res.headers['x-user-id']).toBe(user.id);
      expect(res.headers['x-user-role']).toBe('owner');
    });

    it('returns 401 without a token, with a bad token or an expired one', async () => {
      expect((await request.get('/auth/verify')).status).toBe(401);
      expect((await request.get('/auth/verify').set('Authorization', 'Bearer not.a.jwt')).status).toBe(401);
      expect((await request.get('/auth/verify').set('Authorization', 'Basic abc')).status).toBe(401);

      const expired = jwt.sign({ role: 'owner', exp: Math.floor(Date.now() / 1000) - 10 }, config.jwtSecret, { subject: 'x' });
      expect((await request.get('/auth/verify').set('Authorization', `Bearer ${expired}`)).status).toBe(401);
    });

    it('rejects a token signed with another secret', async () => {
      const forged = jwt.sign({ role: 'owner' }, 'some-other-secret-that-is-long-enough!!', { subject: 'x' });
      expect((await request.get('/auth/verify').set('Authorization', `Bearer ${forged}`)).status).toBe(401);
    });
  });
});
