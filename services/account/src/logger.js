// Minimal JSON logger: one line per entry, so Loki can parse it without extra config.
const LEVELS = { debug: 10, info: 20, warn: 30, error: 40, silent: 100 };

function createLogger(level = 'info', out = process.stdout) {
  const threshold = LEVELS[level] ?? LEVELS.info;
  const write = (lvl) => (msg, fields = {}) => {
    if (LEVELS[lvl] < threshold) return;
    out.write(`${JSON.stringify({ level: lvl, time: new Date().toISOString(), service: 'account', msg, ...fields })}\n`);
  };
  return { debug: write('debug'), info: write('info'), warn: write('warn'), error: write('error') };
}

module.exports = { createLogger };
