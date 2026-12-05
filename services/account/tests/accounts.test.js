const supertest = require('supertest');
const { buildTestApp, registerUser } = require('./helpers');

describe('account routes', () => {
  let request;

  beforeAll(async () => {
    request = supertest((await buildTestApp()).app);
  });

  it('requires a token', async () => {
    expect((await request.get('/accounts/me')).status).toBe(401);
  });

  it('returns the current profile', async () => {
    const { user, token } = await registerUser(request, 'driver');
    const res = await request.get('/accounts/me').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: user.id, role: 'driver' });
  });

  it('updates only the fields that are sent', async () => {
    const { token } = await registerUser(request, 'driver', { city: 'Douala' });
    const res = await request.patch('/accounts/me').set('Authorization', `Bearer ${token}`)
      .send({ licenseNumber: 'CM-77', fullName: 'New Name' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ licenseNumber: 'CM-77', fullName: 'New Name', city: 'Douala' });
  });

  it('rejects an invalid update and an email used by someone else', async () => {
    await registerUser(request, 'owner', { email: 'taken@example.com' });
    const { token } = await registerUser(request, 'owner');
    const auth = { Authorization: `Bearer ${token}` };
    expect((await request.patch('/accounts/me').set(auth).send({ email: 'bad' })).status).toBe(400);
    expect((await request.patch('/accounts/me').set(auth).send({ email: 'taken@example.com' })).status).toBe(409);
  });

  it('lets a user keep their own email', async () => {
    const { token } = await registerUser(request, 'owner', { email: 'mine@example.com' });
    const res = await request.patch('/accounts/me').set('Authorization', `Bearer ${token}`).send({ email: 'mine@example.com' });
    expect(res.status).toBe(200);
  });

  describe('GET /accounts/drivers', () => {
    it('lets an owner find a driver by phone', async () => {
      const { user: driver } = await registerUser(request, 'driver');
      const { token } = await registerUser(request, 'owner');
      const res = await request.get('/accounts/drivers').query({ phone: driver.phone })
        .set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(200);
      expect(res.body).toEqual(expect.objectContaining({ id: driver.id, phone: driver.phone }));
    });

    it('returns 404 for an owner phone or an unknown phone, 400 without phone', async () => {
      const { user: otherOwner } = await registerUser(request, 'owner');
      const { token } = await registerUser(request, 'owner');
      const auth = { Authorization: `Bearer ${token}` };
      expect((await request.get('/accounts/drivers').query({ phone: otherOwner.phone }).set(auth)).status).toBe(404);
      expect((await request.get('/accounts/drivers').query({ phone: '+237111111111' }).set(auth)).status).toBe(404);
      expect((await request.get('/accounts/drivers').set(auth)).status).toBe(400);
    });

    it('is forbidden to drivers', async () => {
      const { token } = await registerUser(request, 'driver');
      const res = await request.get('/accounts/drivers').query({ phone: '+237111111111' })
        .set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(403);
    });
  });
});
