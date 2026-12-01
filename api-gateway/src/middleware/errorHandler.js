const logger = require('../../logger');

const getDependencyName = (url) => {
  if (!url) return undefined;
  if (url.includes('3001') || url.includes('order')) return 'order-service';
  if (url.includes('3002') || url.includes('payment')) return 'payment-service';
  if (url.includes('3003') || url.includes('inventory')) return 'inventory-service';
  if (url.includes('3004') || url.includes('notification')) return 'notification-service';
  return url;
};

const errorHandler = (err, req, res, next) => {
  const statusCode = err.response?.status || err.statusCode || 500;
  const dependency = err.config ? getDependencyName(err.config.url || err.config.baseURL) : undefined;

  logger.error('Request error', {
    event: 'http.request_error',
    requestId: req.requestId || null,
    method: req.method,
    path: req.path,
    statusCode,
    outcome: 'failure',
    error: err.message,
    ...(dependency && {
      dependency,
      downstreamStatus: err.response?.status,
      downstreamError: err.response?.data?.message || undefined
    })
  });

  if (err.response) {
    return res.status(err.response.status).json(err.response.data);
  }

  res.status(statusCode).json({
    success: false,
    message: err.message || 'Internal Server Error'
  });
};

module.exports = errorHandler;
