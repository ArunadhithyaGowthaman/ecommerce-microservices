require('dotenv').config();
const express = require('express');
const cors = require('cors');
const connectDB = require('./src/config/db');
const { connectRabbitMQ } = require('./src/config/rabbitmq');
const notificationRoutes = require('./src/routes/notification.routes');
const errorHandler = require('./src/middleware/errorHandler');
const requestContext = require('./src/middleware/requestContext');
const { register, metricsMiddleware } = require('./metrics');   // â† NEW
const logger = require('./logger');                              // â† NEW

const app = express();
const PORT = process.env.PORT || 3004;

app.use(cors());
app.use(express.json());
app.use(requestContext);
app.use(metricsMiddleware);   // â† NEW

app.get('/health', (req, res) => {
  res.json({ service: 'notification-service', status: 'healthy', timestamp: new Date().toISOString() });
});

app.get('/metrics', async (req, res) => {   // â† NEW
  res.set('Content-Type', register.contentType);
  res.end(await register.metrics());
});

app.use('/api/notifications', notificationRoutes);
app.use(errorHandler);

const start = async () => {
  await connectDB();
  await connectRabbitMQ();
  app.listen(PORT, () => {
    logger.info('Service started', { event: 'service.started', port: PORT, outcome: 'success' });   // â† CHANGED
  });
};

start();