function toPublicUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    phone: row.phone,
    email: row.email,
    role: row.role,
    fullName: row.full_name,
    licenseNumber: row.license_number,
    nationalId: row.national_id,
    city: row.city,
    createdAt: row.created_at,
  };
}

function usersRepository(db) {
  const one = async (sql, params) => (await db.query(sql, params)).rows[0] || null;

  return {
    create: (u) =>
      one(
        `INSERT INTO users (id, phone, email, password_hash, role, full_name, license_number, national_id, city)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING *`,
        [u.id, u.phone, u.email || null, u.passwordHash, u.role, u.fullName,
          u.licenseNumber || null, u.nationalId || null, u.city || null],
      ),

    findById: (id) => one('SELECT * FROM users WHERE id = $1', [id]),

    findByPhone: (phone) => one('SELECT * FROM users WHERE phone = $1', [phone]),

    findByEmail: (email) => one('SELECT * FROM users WHERE email = $1', [email]),

    // Only the fields given are changed; omitted fields keep their value.
    updateProfile: (id, p) =>
      one(
        `UPDATE users SET
           full_name      = COALESCE($2, full_name),
           email          = COALESCE($3, email),
           license_number = COALESCE($4, license_number),
           national_id    = COALESCE($5, national_id),
           city           = COALESCE($6, city),
           updated_at     = NOW()
         WHERE id = $1 RETURNING *`,
        [id, p.fullName ?? null, p.email ?? null, p.licenseNumber ?? null, p.nationalId ?? null, p.city ?? null],
      ),
  };
}

module.exports = { usersRepository, toPublicUser };
