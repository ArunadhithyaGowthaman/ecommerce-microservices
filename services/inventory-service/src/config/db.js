const mongoose = require('mongoose');
const logger = require('../../logger');

const connectDB = async () => {
  try {
    const conn = await mongoose.connect(process.env.MONGODB_URI);
    logger.info('MongoDB connected', { event: 'db.connected', host: conn.connection.host, outcome: 'success' });
  } catch (error) {
    logger.error('MongoDB connection error', { event: 'db.connection_error', error: error.message, outcome: 'failure' });
    process.exit(1);
  }
};

module.exports = connectDB;
