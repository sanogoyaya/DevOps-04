const { HttpError } = require('./errors');

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// International format, e.g. +237670000000. Spaces are stripped before checking.
const PHONE_RE = /^\+?[0-9]{8,15}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const isUuid = (value) => typeof value === 'string' && UUID_RE.test(value);

function normalisePhone(value) {
  return typeof value === 'string' ? value.replace(/[\s-]/g, '') : value;
}

/**
 * Checks `body` against a small schema: { field: { required, type, check, message } }.
 * Collects every problem and throws one 400 error listing them.
 */
function validateBody(body, schema) {
  const problems = [];
  const data = body && typeof body === 'object' ? body : {};
  for (const [field, rule] of Object.entries(schema)) {
    const value = data[field];
    if (value === undefined || value === null || value === '') {
      if (rule.required) problems.push(`${field} is required`);
      continue;
    }
    if (rule.type && typeof value !== rule.type) {
      problems.push(`${field} must be a ${rule.type}`);
      continue;
    }
    if (rule.check && !rule.check(value)) {
      problems.push(rule.message || `${field} is invalid`);
    }
  }
  if (problems.length > 0) throw new HttpError(400, 'Validation failed', problems);
  return data;
}

module.exports = { isUuid, normalisePhone, validateBody, PHONE_RE, EMAIL_RE };
