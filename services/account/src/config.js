const MIN_SECRET_LENGTH = 32;

function loadConfig(env = process.env) {
  const missing = ['DATABASE_URL', 'JWT_SECRET'].filter((name) => !env[name]);
  if (missing.length > 0) {
    throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
  }
  if (env.JWT_SECRET.length < MIN_SECRET_LENGTH) {
    throw new Error(`JWT_SECRET must be at least ${MIN_SECRET_LENGTH} characters`);
  }

  return {
    port: Number(env.PORT || 3001),
    databaseUrl: env.DATABASE_URL,
    rabbitmqUrl: env.RABBITMQ_URL || 'amqp://guest:guest@localhost:5672',
    jwtSecret: env.JWT_SECRET,
    jwtExpiresIn: env.JWT_EXPIRES_IN || '1h',
    bcryptRounds: Number(env.BCRYPT_ROUNDS || 10),
    logLevel: env.LOG_LEVEL || 'info',
  };
}

module.exports = { loadConfig };
