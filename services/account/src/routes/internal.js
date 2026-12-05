const express = require('express');
const { HttpError } = require('../errors');
const { isUuid } = require('../validate');

// Service-to-service lookups (for example Notification needs a user's phone to send an SMS).
// The gateway blocks every /internal path, so these are reachable only inside Compose or the cluster.
function internalRoutes({ users }) {
  const router = express.Router();

  router.get('/users/:id', async (req, res) => {
    const row = isUuid(req.params.id) ? await users.findById(req.params.id) : null;
    if (!row) throw new HttpError(404, 'User not found');
    res.json({ id: row.id, fullName: row.full_name, phone: row.phone, email: row.email, role: row.role });
  });

  return router;
}

module.exports = { internalRoutes };
