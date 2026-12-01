const logger = require('../../logger');

const errorHandler = (err, req, res, next) => {
  const statusCode = err.statusCode || 500;
  const orderId = req.params?.orderId || req.body?.orderId || (req.baseUrl?.includes('orders') ? req.params?.id : null) || null;

  logger.error('Request error', {
    event: 'http.request_error',
    requestId: req.requestId || null,
    orderId,
    method: req.method,
    path: req.path,
    statusCode,
    outcome: 'failure',
    error: err.message,
    stack: err.stack
  });

  res.status(statusCode).json({
    success: false,
    message: err.message || 'Internal Server Error',
    ...(process.env.NODE_ENV === 'development' && { stack: err.stack })
  });
};

module.exports = errorHandler;
