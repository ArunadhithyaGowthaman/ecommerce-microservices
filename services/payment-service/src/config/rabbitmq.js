const amqp = require('amqplib');
const logger = require('../../logger');

let channel = null;
let connection = null;

const EXCHANGE = 'ecommerce.events';

const connectRabbitMQ = async () => {
  try {
    connection = await amqp.connect(process.env.RABBITMQ_URL);
    channel = await connection.createChannel();
    await channel.assertExchange(EXCHANGE, 'topic', { durable: true });
    logger.info('RabbitMQ connected', { event: 'rabbitmq.connected', outcome: 'success' });
  } catch (error) {
    logger.error('RabbitMQ connection error', {
      event: 'rabbitmq.connection_error',
      error: error.message,
      outcome: 'failure'
    });
  }
};

const publishEvent = async (routingKey, event) => {
  if (!channel) {
    logger.warn('RabbitMQ channel unavailable, skipping publish', {
      event: 'rabbitmq.channel_unavailable',
      routingKey,
      outcome: 'failure'
    });
    return;
  }
  channel.publish(
    EXCHANGE,
    routingKey,
    Buffer.from(JSON.stringify(event)),
    { persistent: true }
  );
  logger.info('Event published', {
    event: event.event || event.eventType || routingKey,
    routingKey,
    paymentId: event.paymentId || null,
    orderId: event.orderId || null,
    requestId: event.requestId || null,
    outcome: 'success'
  });
};

module.exports = { connectRabbitMQ, publishEvent, EXCHANGE };
