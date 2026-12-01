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

    const queue = await channel.assertQueue('inventory.payment.completed', { durable: true });
    await channel.bindQueue(queue.queue, EXCHANGE, 'payment.completed');

    channel.consume(queue.queue, async (msg) => {
      if (!msg) return;
      let event = null;
      try {
        event = JSON.parse(msg.content.toString());
        logger.info('Event received', {
          event: event.event || event.eventType || 'payment.completed',
          routingKey: 'payment.completed',
          orderId: event.orderId || null,
          requestId: event.requestId || null
        });
        const { handlePaymentCompleted } = require('../services/inventory.service');
        await handlePaymentCompleted(event);
        channel.ack(msg);
      } catch (error) {
        logger.error('Error processing message', {
          event: 'inventory.processing_failed',
          routingKey: 'payment.completed',
          orderId: event?.orderId || null,
          requestId: event?.requestId || null,
          error: error.message,
          outcome: 'failure'
        });
        channel.nack(msg, false, false);
      }
    });

    logger.info('RabbitMQ connected', { event: 'rabbitmq.connected', listening: 'payment.completed', outcome: 'success' });
  } catch (error) {
    logger.error('RabbitMQ connection error', {
      event: 'rabbitmq.connection_error',
      error: error.message,
      outcome: 'failure'
    });
  }
};

const getChannel = () => channel;

module.exports = { connectRabbitMQ, getChannel, EXCHANGE };
