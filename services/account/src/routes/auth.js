const { randomUUID } = require('node:crypto');
const express = require('express');
const { HttpError } = require('../errors');
const { validateBody, normalisePhone, PHONE_RE, EMAIL_RE } = require('../validate');
const { signToken, hashPassword, checkPassword } = require('../auth/tokens');
const { readBearer } = require('../auth/middleware');
const { toPublicUser } = require('../repositories/users');

const ROLES = ['driver', 'owner'];

function authRoutes({ users, config, metrics }) {
  const router = express.Router();
  // Compared against when the phone is unknown, so both failures take the same time.
  const dummyHashPromise = hashPassword('not-a-real-password', config.bcryptRounds);

  const issueToken = (user) => ({
    token: signToken(user, { secret: config.jwtSecret, expiresIn: config.jwtExpiresIn }),
    tokenType: 'Bearer',
    expiresIn: config.jwtExpiresIn,
  });

  router.post('/register', async (req, res) => {
    const body = { ...req.body, phone: normalisePhone(req.body?.phone) };
    validateBody(body, {
      phone: { required: true, type: 'string', check: (v) => PHONE_RE.test(v), message: 'phone must be 8 to 15 digits, optionally starting with +' },
      password: { required: true, type: 'string', check: (v) => v.length >= 8, message: 'password must be at least 8 characters' },
      role: { required: true, type: 'string', check: (v) => ROLES.includes(v), message: 'role must be driver or owner' },
      fullName: { required: true, type: 'string', check: (v) => v.trim().length >= 2, message: 'fullName is too short' },
      email: { type: 'string', check: (v) => EMAIL_RE.test(v), message: 'email is invalid' },
      licenseNumber: { type: 'string' },
      nationalId: { type: 'string' },
      city: { type: 'string' },
    });

    if (await users.findByPhone(body.phone)) throw new HttpError(409, 'An account with this phone already exists');
    if (body.email && (await users.findByEmail(body.email))) {
      throw new HttpError(409, 'An account with this email already exists');
    }

    const row = await users.create({
      ...body,
      id: randomUUID(),
      fullName: body.fullName.trim(),
      passwordHash: await hashPassword(body.password, config.bcryptRounds),
    });
    metrics.registrations.inc({ role: row.role });
    res.status(201).json({ user: toPublicUser(row), ...issueToken(row) });
  });

  router.post('/login', async (req, res) => {
    const body = { ...req.body, phone: normalisePhone(req.body?.phone) };
    validateBody(body, {
      phone: { required: true, type: 'string' },
      password: { required: true, type: 'string' },
    });

    const row = await users.findByPhone(body.phone);
    const ok = await checkPassword(body.password, row ? row.password_hash : await dummyHashPromise);
    if (!row || !ok) {
      metrics.logins.inc({ result: 'failure' });
      throw new HttpError(401, 'Invalid phone or password');
    }
    metrics.logins.inc({ result: 'success' });
    res.json({ user: toPublicUser(row), ...issueToken(row) });
  });

  // Called by the NGINX gateway (auth_request) before every protected route.
  // 200 + X-User-Id / X-User-Role headers if the token is valid, 401 otherwise.
  router.get('/verify', (req, res) => {
    const claims = readBearer(req, config.jwtSecret);
    res.set('X-User-Id', claims.sub);
    res.set('X-User-Role', claims.role);
    res.json({ sub: claims.sub, role: claims.role, exp: claims.exp });
  });

  return router;
}

module.exports = { authRoutes };
