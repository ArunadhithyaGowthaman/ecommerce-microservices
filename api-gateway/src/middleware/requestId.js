'use strict';

const { v4: uuidv4 } = require('uuid');

const HEADER = 'x-request-id';
const SAFE_ID = /^[a-zA-Z0-9\-_]{1,64}$/;

module.exports = (req, res, next) => {
  const incoming = req.headers[HEADER];
  req.requestId = (incoming && SAFE_ID.test(incoming)) ? incoming : uuidv4();
  res.setHeader(HEADER, req.requestId);
  next();
};
