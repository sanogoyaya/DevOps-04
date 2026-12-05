const express = require('express');
const { HttpError } = require('../errors');
const { validateBody, normalisePhone, EMAIL_RE } = require('../validate');
const { requireRole } = require('../auth/middleware');
const { toPublicUser } = require('../repositories/users');

function accountRoutes({ users }) {
  const router = express.Router();

  router.get('/me', async (req, res) => {
    const row = await users.findById(req.user.id);
    if (!row) throw new HttpError(404, 'Account not found');
    res.json(toPublicUser(row));
  });

  router.patch('/me', async (req, res) => {
    const body = validateBody(req.body, {
      fullName: { type: 'string', check: (v) => v.trim().length >= 2, message: 'fullName is too short' },
      email: { type: 'string', check: (v) => EMAIL_RE.test(v), message: 'email is invalid' },
      licenseNumber: { type: 'string' },
      nationalId: { type: 'string' },
      city: { type: 'string' },
    });
    if (body.email) {
      const other = await users.findByEmail(body.email);
      if (other && other.id !== req.user.id) throw new HttpError(409, 'An account with this email already exists');
    }
    const row = await users.updateProfile(req.user.id, body);
    if (!row) throw new HttpError(404, 'Account not found');
    res.json(toPublicUser(row));
  });

  // Lets an owner find a driver by phone before assigning them to a vehicle.
  router.get('/drivers', requireRole('owner'), async (req, res) => {
    const phone = normalisePhone(req.query.phone);
    if (!phone || typeof phone !== 'string') throw new HttpError(400, 'Query parameter phone is required');
    const row = await users.findByPhone(phone);
    if (!row || row.role !== 'driver') throw new HttpError(404, 'No driver with this phone');
    const { id, fullName, phone: driverPhone, licenseNumber, city } = toPublicUser(row);
    res.json({ id, fullName, phone: driverPhone, licenseNumber, city });
  });

  return router;
}

module.exports = { accountRoutes };
