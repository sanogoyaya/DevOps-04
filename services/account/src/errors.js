class HttpError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

function notFound(_req, _res, next) {
  next(new HttpError(404, 'Not found'));
}

function errorHandler(logger) {
  // Express recognises an error handler by its 4 arguments, so _next must stay.
  return (err, req, res, _next) => {
    if (err.type === 'entity.parse.failed') {
      return res.status(400).json({ error: 'Request body is not valid JSON' });
    }
    if (err instanceof HttpError) {
      const body = { error: err.message };
      if (err.details) body.details = err.details;
      return res.status(err.status).json(body);
    }
    logger.error('Unhandled error', { error: err.message, stack: err.stack, path: req.path });
    return res.status(500).json({ error: 'Internal server error' });
  };
}

module.exports = { HttpError, notFound, errorHandler };
