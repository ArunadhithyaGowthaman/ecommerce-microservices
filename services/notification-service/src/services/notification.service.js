const { v4: uuidv4 } = require('uuid');
const Notification = require('../models/Notification');
const logger = require('../../logger');

const simulateEmailSend = async ({ userId, orderId, requestId }) => {
  logger.info('Email simulated', {
    event: 'notification.email_sent',
    userId,
    orderId: orderId || null,
    requestId: requestId || null,
    subject: 'E-Commerce Notification',
    outcome: 'success'
  });
  return true;
};

const createNotification = async ({ userId, orderId, message, type, requestId }) => {
  const notificationId = `NOTIF${uuidv4().slice(0, 8).toUpperCase()}`;

  const notification = new Notification({
    notificationId,
    userId,
    orderId,
    message,
    type,
    status: 'PENDING'
  });
  await notification.save();

  try {
    await simulateEmailSend({ userId, orderId, requestId });
    notification.status = 'SENT';
    logger.info('Notification sent', {
      event: 'notification.sent',
      notificationId,
      orderId: orderId || null,
      requestId: requestId || null,
      outcome: 'success'
    });
  } catch (error) {
    notification.status = 'FAILED';
    logger.error('Notification failed', {
      event: 'notification.failed',
      notificationId,
      orderId: orderId || null,
      requestId: requestId || null,
      error: error.message,
      outcome: 'failure'
    });
  }
  await notification.save();

  return notification;
};

const handleOrderCreated = async (event) => {
  const message = `Your order ${event.orderId} has been confirmed successfully. Total amount: $${event.totalAmount.toFixed(2)}.`;
  return createNotification({
    userId: event.userId,
    orderId: event.orderId,
    message,
    type: 'ORDER_CREATED',
    requestId: event.requestId || null
  });
};

const handlePaymentCompleted = async (event) => {
  const message = `Payment of $${event.amount.toFixed(2)} for order ${event.orderId} was successful. Payment ID: ${event.paymentId}.`;
  return createNotification({
    userId: event.userId,
    orderId: event.orderId,
    message,
    type: 'PAYMENT_SUCCESS',
    requestId: event.requestId || null
  });
};

const handleOrderCancelled = async (event) => {
  const message = `Your order ${event.orderId} has been cancelled. Refund of $${event.totalAmount.toFixed(2)} will be processed within 5-7 business days.`;
  return createNotification({
    userId: event.userId,
    orderId: event.orderId,
    message,
    type: 'ORDER_CANCELLED',
    requestId: event.requestId || null
  });
};

const getNotificationsByUserId = async (userId) => {
  return Notification.find({ userId }).sort({ createdAt: -1 });
};

const getAllNotifications = async () => {
  return Notification.find().sort({ createdAt: -1 });
};

module.exports = {
  handleOrderCreated,
  handlePaymentCompleted,
  handleOrderCancelled,
  getNotificationsByUserId,
  getAllNotifications
};
