const { HttpError } = require('../errors');
const { verifyToken } = require('./tokens');

/** Reads "Authorization: Bearer <jwt>" and returns the decoded claims, or throws 401. */
function readBearer(req, secret) {
  const [scheme, token] = (req.get('authorization') || '').split(' ');
  if (scheme !== 'Bearer' || !token) throw new HttpError(401, 'Missing bearer token');
  try {
    return verifyToken(token, secret);
  } catch {
    throw new HttpError(401, 'Invalid or expired token');
  }
}

function requireAuth(secret) {
  return (req, _res, next) => {
    const claims = readBearer(req, secret);
    req.user = { id: claims.sub, role: claims.role };
    next();
  };
}

function requireRole(...roles) {
  return (req, _res, next) => {
    if (!roles.includes(req.user.role)) {
      throw new HttpError(403, `Only ${roles.join(' or ')} accounts can do this`);
    }
    next();
  };
}

module.exports = { readBearer, requireAuth, requireRole };
