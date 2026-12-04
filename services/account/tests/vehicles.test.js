const supertest = require('supertest');
const { buildTestApp, registerUser } = require('./helpers');

let plateCounter = 1000;
const nextPlate = () => `LT ${(plateCounter += 1)} AB`;

describe('vehicle routes', () => {
  let request;
  let bus;
  let metrics;

  beforeAll(async () => {
    const built = await buildTestApp();
    request = supertest(built.app);
    bus = built.bus;
    metrics = built.metrics;
  });

  async function ownerWithVehicle() {
    const owner = await registerUser(request, 'owner');
    const res = await request.post('/vehicles').set('Authorization', `Bearer ${owner.token}`)
      .send({ plateNumber: nextPlate(), make: 'Toyota', model: 'Corolla', year: 2015 });
    expect(res.status).toBe(201);
    return { owner, vehicle: res.body, auth: { Authorization: `Bearer ${owner.token}` } };
  }

  it('creates a vehicle with an upper-case plate', async () => {
    const owner = await registerUser(request, 'owner');
    const res = await request.post('/vehicles').set('Authorization', `Bearer ${owner.token}`)
      .send({ plateNumber: 'ce 123 xy', year: 2020 });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ plateNumber: 'CE 123 XY', ownerId: owner.user.id, currentDriverId: null });
  });

  it('rejects duplicate plates, bad years and drivers creating vehicles', async () => {
    const { vehicle, auth } = await ownerWithVehicle();
    expect((await request.post('/vehicles').set(auth).send({ plateNumber: vehicle.plateNumber })).status).toBe(409);
    expect((await request.post('/vehicles').set(auth).send({ plateNumber: nextPlate(), year: 1800 })).status).toBe(400);

    const driver = await registerUser(request, 'driver');
    const res = await request.post('/vehicles').set('Authorization', `Bearer ${driver.token}`).send({ plateNumber: nextPlate() });
    expect(res.status).toBe(403);
  });

  it('lists only the owner\'s vehicles', async () => {
    const { owner, vehicle, auth } = await ownerWithVehicle();
    await ownerWithVehicle(); // someone else's
    const res = await request.get('/vehicles').set(auth);
    expect(res.status).toBe(200);
    expect(res.body.map((v) => v.id)).toEqual([vehicle.id]);
    expect(res.body[0].ownerId).toBe(owner.user.id);
  });

  it('hides a vehicle from other users', async () => {
    const { vehicle, auth } = await ownerWithVehicle();
    expect((await request.get(`/vehicles/${vehicle.id}`).set(auth)).status).toBe(200);

    const stranger = await registerUser(request, 'owner');
    const strangerAuth = { Authorization: `Bearer ${stranger.token}` };
    expect((await request.get(`/vehicles/${vehicle.id}`).set(strangerAuth)).status).toBe(404);
    expect((await request.get('/vehicles/not-a-uuid').set(auth)).status).toBe(404);
  });

  describe('POST /vehicles/:id/assign', () => {
    it('assigns a driver and publishes driver.assigned', async () => {
      const { owner, vehicle, auth } = await ownerWithVehicle();
      const driver = await registerUser(request, 'driver');

      const res = await request.post(`/vehicles/${vehicle.id}/assign`).set(auth).send({ driverId: driver.user.id });
      expect(res.status).toBe(200);
      expect(res.body.currentDriverId).toBe(driver.user.id);
      expect(bus.publish).toHaveBeenCalledWith('driver.assigned', {
        driverId: driver.user.id, ownerId: owner.user.id, vehicleId: vehicle.id,
      });

      // The driver now sees the vehicle.
      const driverAuth = { Authorization: `Bearer ${driver.token}` };
      const list = await request.get('/vehicles').set(driverAuth);
      expect(list.body.map((v) => v.id)).toEqual([vehicle.id]);
      expect((await request.get(`/vehicles/${vehicle.id}`).set(driverAuth)).status).toBe(200);
    });

    it('replaces the previous driver of the same vehicle', async () => {
      const { vehicle, auth } = await ownerWithVehicle();
      const first = await registerUser(request, 'driver');
      const second = await registerUser(request, 'driver');
      await request.post(`/vehicles/${vehicle.id}/assign`).set(auth).send({ driverId: first.user.id });
      const res = await request.post(`/vehicles/${vehicle.id}/assign`).set(auth).send({ driverId: second.user.id });
      expect(res.status).toBe(200);
      expect(res.body.currentDriverId).toBe(second.user.id);
    });

    it('refuses a driver already driving another vehicle', async () => {
      const a = await ownerWithVehicle();
      const b = await ownerWithVehicle();
      const driver = await registerUser(request, 'driver');
      await request.post(`/vehicles/${a.vehicle.id}/assign`).set(a.auth).send({ driverId: driver.user.id });
      const res = await request.post(`/vehicles/${b.vehicle.id}/assign`).set(b.auth).send({ driverId: driver.user.id });
      expect(res.status).toBe(409);
    });

    it('validates the driver and the vehicle owner', async () => {
      const { vehicle, auth } = await ownerWithVehicle();
      const otherOwner = await registerUser(request, 'owner');
      const driver = await registerUser(request, 'driver');

      expect((await request.post(`/vehicles/${vehicle.id}/assign`).set(auth).send({})).status).toBe(400);
      expect((await request.post(`/vehicles/${vehicle.id}/assign`).set(auth).send({ driverId: otherOwner.user.id })).status).toBe(400);
      const notMine = await request.post(`/vehicles/${vehicle.id}/assign`)
        .set('Authorization', `Bearer ${otherOwner.token}`).send({ driverId: driver.user.id });
      expect(notMine.status).toBe(404);
    });

    it('keeps the assignment when publishing fails', async () => {
      const { vehicle, auth } = await ownerWithVehicle();
      const driver = await registerUser(request, 'driver');
      bus.publish.mockRejectedValueOnce(new Error('broker down'));

      const res = await request.post(`/vehicles/${vehicle.id}/assign`).set(auth).send({ driverId: driver.user.id });
      expect(res.status).toBe(200);
      expect(await metrics.registry.metrics()).toMatch(/account_events_published_total\{event="driver.assigned",result="failure"\} 1/);
    });
  });
});
