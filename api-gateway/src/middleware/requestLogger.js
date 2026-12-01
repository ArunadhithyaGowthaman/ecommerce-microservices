'use strict';

const logger = require('../../logger');

module.exports = (req, res, next) => {
  const start = Date.now();

  logger.info('Request received', {
    event: 'http.request_received',
    requestId: req.requestId || null,
    method: req.method,
    path: req.path,
  });

  res.on('finish', () => {
    const durationMs = Date.now() - start;
    const level = res.statusCode >= 500 ? 'error'
                : res.statusCode >= 400 ? 'warn'
                : 'info';
    logger[level]('Request completed', {
      event: 'http.request_completed',
      requestId: req.requestId || null,
      method: req.method,
      path: req.path,
      statusCode: res.statusCode,
      durationMs,
      outcome: res.statusCode >= 400 ? 'failure' : 'success',
    });
  });

  next();
};
