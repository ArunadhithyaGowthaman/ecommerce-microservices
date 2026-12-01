const amqp = require('amqplib');
const notificationService = require('../services/notification.service');
const logger = require('../../logger');

const EXCHANGE = 'ecommerce.events';

const connectRabbitMQ = async () => {
  try {
    const connection = await amqp.connect(process.env.RABBITMQ_URL);
    const channel = await connection.createChannel();
    await channel.assertExchange(EXCHANGE, 'topic', { durable: true });

    const events = [
      { queue: 'notification.order.created', routingKey: 'order.created', handler: notificationService.handleOrderCreated },
      { queue: 'notification.payment.completed', routingKey: 'payment.completed', handler: notificationService.handlePaymentCompleted },
      { queue: 'notification.order.cancelled', routingKey: 'order.cancelled', handler: notificationService.handleOrderCancelled }
    ];

    for (const event of events) {
      const q = await channel.assertQueue(event.queue, { durable: true });
      await channel.bindQueue(q.queue, EXCHANGE, event.routingKey);

      channel.consume(q.queue, async (msg) => {
        if (!msg) return;
        let data = null;
        try {
          data = JSON.parse(msg.content.toString());
          logger.info('Event received', {
            event: data.event || data.eventType || event.routingKey,
            routingKey: event.routingKey,
            orderId: data.orderId || null,
            requestId: data.requestId || null
          });
          await event.handler(data);
          channel.ack(msg);
        } catch (error) {
          logger.error('Event processing failed', {
            event: 'notification.processing_failed',
            routingKey: event.routingKey,
            orderId: data?.orderId || null,
            requestId: data?.requestId || null,
            error: error.message,
            outcome: 'failure'
          });
          channel.nack(msg, false, false);
        }
      });
    }

    logger.info('RabbitMQ consumer started', { event: 'rabbitmq.consumer_started', outcome: 'success' });
  } catch (error) {
    logger.error('RabbitMQ connection error', {
      event: 'rabbitmq.connection_error',
      error: error.message,
      outcome: 'failure'
    });
  }
};

module.exports = { connectRabbitMQ };
