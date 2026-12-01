'use strict';

const HEADER = 'x-request-id';
const SAFE_ID = /^[a-zA-Z0-9\-_]{1,64}$/;

module.exports = (req, res, next) => {
  const incoming = req.headers[HEADER];
  req.requestId = (typeof incoming === 'string' && SAFE_ID.test(incoming)) ? incoming : null;
  if (req.requestId) {
    res.setHeader(HEADER, req.requestId);
  }
  next();
};
