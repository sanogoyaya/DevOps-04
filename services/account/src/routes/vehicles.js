const { randomUUID } = require('node:crypto');
const express = require('express');
const { HttpError } = require('../errors');
const { validateBody, isUuid } = require('../validate');
const { requireRole } = require('../auth/middleware');
const { toVehicle } = require('../repositories/vehicles');

const DRIVER_ASSIGNED = 'driver.assigned';
const MAX_YEAR = new Date().getFullYear() + 1;

function vehicleRoutes({ users, vehicles, bus, logger, metrics }) {
  const router = express.Router();

  async function loadVehicle(id) {
    const row = isUuid(id) ? await vehicles.findById(id) : null;
    if (!row) throw new HttpError(404, 'Vehicle not found');
    return row;
  }

  router.post('/', requireRole('owner'), async (req, res) => {
    const body = validateBody(req.body, {
      plateNumber: { required: true, type: 'string', check: (v) => v.trim().length >= 3, message: 'plateNumber is too short' },
      make: { type: 'string' },
      model: { type: 'string' },
      year: { type: 'number', check: (v) => Number.isInteger(v) && v >= 1950 && v <= MAX_YEAR, message: `year must be between 1950 and ${MAX_YEAR}` },
    });
    const plateNumber = body.plateNumber.trim().toUpperCase();
    if (await vehicles.findByPlate(plateNumber)) throw new HttpError(409, 'A vehicle with this plate number already exists');

    const row = await vehicles.create({ ...body, plateNumber, id: randomUUID(), ownerId: req.user.id });
    res.status(201).json(toVehicle(row));
  });

  // Owners see the vehicles they own; drivers see the vehicle they are assigned to.
  router.get('/', async (req, res) => {
    const rows = req.user.role === 'owner'
      ? await vehicles.listByOwner(req.user.id)
      : await vehicles.listByDriver(req.user.id);
    res.json(rows.map(toVehicle));
  });

  router.get('/:id', async (req, res) => {
    const row = await loadVehicle(req.params.id);
    if (row.owner_id !== req.user.id && row.current_driver_id !== req.user.id) {
      throw new HttpError(404, 'Vehicle not found');
    }
    res.json(toVehicle(row));
  });

  router.post('/:id/assign', requireRole('owner'), async (req, res) => {
    const vehicle = await loadVehicle(req.params.id);
    if (vehicle.owner_id !== req.user.id) throw new HttpError(404, 'Vehicle not found');

    const { driverId } = validateBody(req.body, {
      driverId: { required: true, type: 'string', check: isUuid, message: 'driverId must be a UUID' },
    });
    const driver = await users.findById(driverId);
    if (!driver || driver.role !== 'driver') throw new HttpError(400, 'driverId does not belong to a driver account');

    const busy = (await vehicles.listByDriver(driverId)).find((v) => v.id !== vehicle.id);
    if (busy) throw new HttpError(409, 'This driver is already assigned to another vehicle');

    const row = await vehicles.assignDriver({ vehicleId: vehicle.id, driverId, ownerId: req.user.id });
    metrics.assignments.inc();

    // The assignment is saved even if publishing fails; the error is logged and counted.
    const event = { driverId, ownerId: req.user.id, vehicleId: vehicle.id };
    try {
      await bus.publish(DRIVER_ASSIGNED, event);
      metrics.eventsPublished.inc({ event: DRIVER_ASSIGNED, result: 'success' });
    } catch (err) {
      metrics.eventsPublished.inc({ event: DRIVER_ASSIGNED, result: 'failure' });
      logger.error('Could not publish driver.assigned', { ...event, error: err.message });
    }
    res.json(toVehicle(row));
  });

  return router;
}

module.exports = { vehicleRoutes, DRIVER_ASSIGNED };
