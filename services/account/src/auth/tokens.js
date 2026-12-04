const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');

// JWT contract shared by every RecettePay service (see docs/jwt.md):
// HS256, signed with JWT_SECRET, claims { sub: userId, role: 'driver' | 'owner', iat, exp }.
const ALGORITHM = 'HS256';

function signToken(user, { secret, expiresIn }) {
  return jwt.sign({ role: user.role }, secret, {
    subject: user.id,
    expiresIn,
    algorithm: ALGORITHM,
  });
}

function verifyToken(token, secret) {
  return jwt.verify(token, secret, { algorithms: [ALGORITHM] });
}

const hashPassword = (password, rounds) => bcrypt.hash(password, rounds);
const checkPassword = (password, hash) => bcrypt.compare(password, hash);

module.exports = { signToken, verifyToken, hashPassword, checkPassword };
