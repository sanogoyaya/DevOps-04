const { randomUUID } = require('node:crypto');
const { withTransaction } = require('../db');

function toVehicle(row) {
  if (!row) return null;
  return {
    id: row.id,
    ownerId: row.owner_id,
    plateNumber: row.plate_number,
    make: row.make,
    model: row.model,
    year: row.year,
    currentDriverId: row.current_driver_id,
    createdAt: row.created_at,
  };
}

function vehiclesRepository(db) {
  const one = async (client, sql, params) => (await client.query(sql, params)).rows[0] || null;

  return {
    create: (v) =>
      one(
        db,
        `INSERT INTO vehicles (id, owner_id, plate_number, make, model, year)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
        [v.id, v.ownerId, v.plateNumber, v.make || null, v.model || null, v.year || null],
      ),

    findById: (id) => one(db, 'SELECT * FROM vehicles WHERE id = $1', [id]),

    findByPlate: (plate) => one(db, 'SELECT * FROM vehicles WHERE plate_number = $1', [plate]),

    listByOwner: async (ownerId) =>
      (await db.query('SELECT * FROM vehicles WHERE owner_id = $1 ORDER BY created_at', [ownerId])).rows,

    listByDriver: async (driverId) =>
      (await db.query('SELECT * FROM vehicles WHERE current_driver_id = $1 ORDER BY created_at', [driverId])).rows,

    /** Assigns `driverId` to the vehicle, closing the vehicle's previous assignment. */
    assignDriver: ({ vehicleId, driverId, ownerId }) =>
      withTransaction(db, async (client) => {
        await client.query(
          'UPDATE driver_assignments SET ended_at = NOW() WHERE vehicle_id = $1 AND ended_at IS NULL',
          [vehicleId],
        );
        await client.query(
          'INSERT INTO driver_assignments (id, vehicle_id, driver_id, owner_id) VALUES ($1, $2, $3, $4)',
          [randomUUID(), vehicleId, driverId, ownerId],
        );
        return one(client, 'UPDATE vehicles SET current_driver_id = $2 WHERE id = $1 RETURNING *', [vehicleId, driverId]);
      }),

    /**
     * Records that `newOwnerId` now owns the vehicle (end of a work-and-pay contract).
     * Idempotent on contractId, so a redelivered event changes nothing.
     */
    transferOwnership: ({ vehicleId, newOwnerId, contractId }) =>
      withTransaction(db, async (client) => {
        const done = await one(client, 'SELECT id FROM ownership_transfers WHERE contract_id = $1', [contractId]);
        if (done) return { status: 'already-recorded' };

        const vehicle = await one(client, 'SELECT * FROM vehicles WHERE id = $1', [vehicleId]);
        if (!vehicle) return { status: 'unknown-vehicle' };

        const newOwner = await one(client, 'SELECT id FROM users WHERE id = $1', [newOwnerId]);
        if (!newOwner) return { status: 'unknown-user' };

        await client.query(
          `INSERT INTO ownership_transfers (id, vehicle_id, from_owner_id, to_owner_id, contract_id)
           VALUES ($1, $2, $3, $4, $5)`,
          [randomUUID(), vehicleId, vehicle.owner_id, newOwnerId, contractId],
        );
        await client.query('UPDATE vehicles SET owner_id = $2 WHERE id = $1', [vehicleId, newOwnerId]);
        return { status: 'transferred', fromOwnerId: vehicle.owner_id };
      }),
  };
}

module.exports = { vehiclesRepository, toVehicle };
