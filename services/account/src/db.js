const { Pool } = require('pg');

// Idempotent schema: safe to run at every start-up.
const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id              UUID PRIMARY KEY,
  phone           TEXT NOT NULL UNIQUE,
  email           TEXT UNIQUE,
  password_hash   TEXT NOT NULL,
  role            TEXT NOT NULL CHECK (role IN ('driver', 'owner')),
  full_name       TEXT NOT NULL,
  license_number  TEXT,
  national_id     TEXT,
  city            TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS vehicles (
  id                 UUID PRIMARY KEY,
  owner_id           UUID NOT NULL REFERENCES users(id),
  plate_number       TEXT NOT NULL UNIQUE,
  make               TEXT,
  model              TEXT,
  year               INTEGER,
  current_driver_id  UUID REFERENCES users(id),
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS driver_assignments (
  id           UUID PRIMARY KEY,
  vehicle_id   UUID NOT NULL REFERENCES vehicles(id),
  driver_id    UUID NOT NULL REFERENCES users(id),
  owner_id     UUID NOT NULL REFERENCES users(id),
  assigned_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ended_at     TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS ownership_transfers (
  id              UUID PRIMARY KEY,
  vehicle_id      UUID NOT NULL REFERENCES vehicles(id),
  from_owner_id   UUID NOT NULL REFERENCES users(id),
  to_owner_id     UUID NOT NULL REFERENCES users(id),
  contract_id     TEXT NOT NULL UNIQUE,
  transferred_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
`;

function createPool(databaseUrl) {
  return new Pool({ connectionString: databaseUrl, max: 10 });
}

async function migrate(db) {
  await db.query(SCHEMA);
}

/** Runs `fn(client)` inside BEGIN/COMMIT, rolling back on any error. */
async function withTransaction(db, fn) {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

module.exports = { createPool, migrate, withTransaction, SCHEMA };
