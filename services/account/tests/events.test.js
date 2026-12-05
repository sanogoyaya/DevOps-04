const { randomUUID } = require('node:crypto');
const { createTestDb } = require('./helpers');
const { vehiclesRepository } = require('../src/repositories/vehicles');
const { usersRepository } = require('../src/repositories/users');
const { contractCompletedHandler } = require('../src/events/handlers');
const { createLogger } = require('../src/logger');
const { createMetrics } = require('../src/metrics');

describe('contract.completed handler', () => {
  let users;
  let vehicles;
  let handle;
  let owner;
  let driver;
  let vehicle;

  beforeEach(async () => {
    const db = await createTestDb();
    users = usersRepository(db);
    vehicles = vehiclesRepository(db);
    handle = contractCompletedHandler({ vehicles, logger: createLogger('silent'), metrics: createMetrics() });

    const user = (role, phone) => users.create({ id: randomUUID(), phone, passwordHash: 'x', role, fullName: role });
    owner = await user('owner', '+237600000001');
    driver = await user('driver', '+237600000002');
    vehicle = await vehicles.create({ id: randomUUID(), ownerId: owner.id, plateNumber: 'LT 1 AA' });
    await vehicles.assignDriver({ vehicleId: vehicle.id, driverId: driver.id, ownerId: owner.id });
  });

  it('makes the driver the new owner', async () => {
    await handle({ contractId: 'c-1', driverId: driver.id, vehicleId: vehicle.id });
    expect((await vehicles.findById(vehicle.id)).owner_id).toBe(driver.id);
  });

  it('is idempotent when the same event arrives twice', async () => {
    const event = { contractId: 'c-2', driverId: driver.id, vehicleId: vehicle.id };
    await handle(event);
    const second = await vehicles.transferOwnership({ vehicleId: vehicle.id, newOwnerId: driver.id, contractId: 'c-2' });
    expect(second.status).toBe('already-recorded');
    await expect(handle(event)).resolves.toBeUndefined();
  });

  it('leaves ownership unchanged for a rental contract', async () => {
    await handle({ contractId: 'c-3', driverId: driver.id, vehicleId: vehicle.id, type: 'rental' });
    expect((await vehicles.findById(vehicle.id)).owner_id).toBe(owner.id);
  });

  it('ignores invalid payloads and unknown vehicles or users', async () => {
    await handle({ contractId: 'c-4' });
    await handle(null);
    const unknownVehicle = await vehicles.transferOwnership({ vehicleId: randomUUID(), newOwnerId: driver.id, contractId: 'c-5' });
    expect(unknownVehicle.status).toBe('unknown-vehicle');
    const unknownUser = await vehicles.transferOwnership({ vehicleId: vehicle.id, newOwnerId: randomUUID(), contractId: 'c-6' });
    expect(unknownUser.status).toBe('unknown-user');
    expect((await vehicles.findById(vehicle.id)).owner_id).toBe(owner.id);
  });
});
