const axios = require('axios');
const { v4: uuidv4 } = require('uuid');
const Order = require('../models/Order');
const { publishEvent } = require('../config/rabbitmq');
const logger = require('../../logger');

const INVENTORY_URL = process.env.INVENTORY_SERVICE_URL || 'http://localhost:3003';
const PAYMENT_URL = process.env.PAYMENT_SERVICE_URL || 'http://localhost:3002';

const checkInventory = async (products, requestId) => {
  try {
    const items = products.map((p) => ({ productId: p.productId, quantity: p.quantity }));
    const response = await axios.post(`${INVENTORY_URL}/api/inventory/check-batch`, { items }, {
      headers: { 'x-request-id': requestId || '' }
    });
    return response.data.data;
  } catch (error) {
    logger.error('Inventory check failed', {
      event: 'inventory.check_failed',
      dependency: 'inventory-service',
      outcome: 'failure',
      requestId: requestId || null,
      error: error.message,
      downstreamStatus: error.response?.status
    });
    throw error;
  }
};

const processPayment = async (orderData, requestId) => {
  const response = await axios.post(`${PAYMENT_URL}/api/payment/process`, {
    orderId: orderData.orderId,
    userId: orderData.userId,
    amount: orderData.totalAmount,
    paymentMethod: orderData.paymentMethod,
    products: orderData.products,
    requestId: requestId || null
  }, {
    headers: { 'x-request-id': requestId || '' }
  });
  return response.data.data;
};

const createOrder = async ({ userId, products, paymentMethod, requestId }) => {
  const inventoryCheck = await checkInventory(products, requestId);

  if (!inventoryCheck.allAvailable) {
    const unavailable = inventoryCheck.items.filter((i) => !i.available);
    logger.warn('Insufficient inventory for order', {
      event: 'inventory.insufficient_stock',
      dependency: 'inventory-service',
      outcome: 'failure',
      requestId: requestId || null
    });
    throw Object.assign(
      new Error(`Insufficient stock for: ${unavailable.map((i) => i.productId).join(', ')}`),
      { statusCode: 400 }
    );
  }

  const enrichedProducts = products.map((item) => {
    const invItem = inventoryCheck.items.find((i) => i.productId === item.productId);
    return {
      productId: item.productId,
      quantity: item.quantity,
      price: invItem.price
    };
  });

  const totalAmount = enrichedProducts.reduce((sum, p) => sum + p.price * p.quantity, 0);
  const orderId = `ORD${uuidv4().slice(0, 8).toUpperCase()}`;

  const order = new Order({
    orderId,
    userId,
    products: enrichedProducts,
    totalAmount,
    orderStatus: 'PENDING'
  });
  await order.save();

  logger.info('Order created', {
    event: 'order.created',
    orderId,
    userId,
    requestId: requestId || null,
    outcome: 'success'
  });

  await publishEvent('order.created', {
    event: 'order.created',
    eventType: 'order.created',
    orderId,
    userId,
    products: enrichedProducts,
    totalAmount,
    requestId: requestId || null,
    timestamp: new Date().toISOString()
  });

  try {
    const paymentResult = await processPayment({
      orderId,
      userId,
      totalAmount,
      paymentMethod,
      products: enrichedProducts
    }, requestId);

    if (paymentResult.status === 'SUCCESS') {
      order.orderStatus = 'CONFIRMED';
      order.paymentId = paymentResult.paymentId;
      await order.save();

      logger.info('Order confirmed', {
        event: 'order.confirmed',
        orderId,
        userId,
        paymentId: paymentResult.paymentId,
        requestId: requestId || null,
        outcome: 'success'
      });
    } else {
      order.orderStatus = 'PAYMENT_FAILED';
      await order.save();

      logger.warn('Order payment declined', {
        event: 'order.payment_failed',
        orderId,
        userId,
        dependency: 'payment-service',
        outcome: 'declined',
        requestId: requestId || null
      });
    }

    return { order, payment: paymentResult };
  } catch (paymentError) {
    order.orderStatus = 'PAYMENT_FAILED';
    await order.save();

    logger.error('Order payment failed', {
      event: 'order.payment_failed',
      orderId,
      userId,
      dependency: 'payment-service',
      outcome: 'failure',
      requestId: requestId || null,
      error: paymentError.message,
      downstreamStatus: paymentError.response?.status
    });

    throw Object.assign(
      new Error(paymentError.response?.data?.message || 'Payment processing failed'),
      { statusCode: 402 }
    );
  }
};

const getOrderById = async (orderId) => {
  return Order.findOne({ orderId });
};

const getOrdersByUserId = async (userId) => {
  return Order.find({ userId }).sort({ createdAt: -1 });
};

const getAllOrders = async () => {
  return Order.find().sort({ createdAt: -1 });
};

const updateOrderStatus = async (orderId, status, requestId) => {
  const order = await Order.findOne({ orderId });
  if (!order) throw Object.assign(new Error('Order not found'), { statusCode: 404 });

  const validTransitions = {
    PENDING: ['CONFIRMED', 'CANCELLED', 'PAYMENT_FAILED'],
    CONFIRMED: ['SHIPPED', 'CANCELLED'],
    SHIPPED: ['DELIVERED'],
    DELIVERED: [],
    CANCELLED: [],
    PAYMENT_FAILED: ['PENDING']
  };

  if (!validTransitions[order.orderStatus]?.includes(status)) {
    throw Object.assign(
      new Error(`Cannot transition from ${order.orderStatus} to ${status}`),
      { statusCode: 400 }
    );
  }

  order.orderStatus = status;
  await order.save();

  logger.info('Order status updated', {
    event: 'order.status_updated',
    orderId,
    status,
    requestId: requestId || null,
    outcome: 'success'
  });

  if (status === 'CANCELLED') {
    await publishEvent('order.cancelled', {
      event: 'order.cancelled',
      eventType: 'order.cancelled',
      orderId: order.orderId,
      userId: order.userId,
      totalAmount: order.totalAmount,
      requestId: requestId || null,
      timestamp: new Date().toISOString()
    });
  }

  return order;
};

const cancelOrder = async (orderId, userId, requestId) => {
  const order = await Order.findOne({ orderId });
  if (!order) throw Object.assign(new Error('Order not found'), { statusCode: 404 });

  if (order.userId !== userId) {
    throw Object.assign(new Error('Unauthorized to cancel this order'), { statusCode: 403 });
  }

  if (!['PENDING', 'CONFIRMED'].includes(order.orderStatus)) {
    throw Object.assign(
      new Error(`Cannot cancel order with status ${order.orderStatus}`),
      { statusCode: 400 }
    );
  }

  logger.info('Order cancellation requested', {
    event: 'order.cancellation_requested',
    orderId,
    userId,
    requestId: requestId || null
  });

  return updateOrderStatus(orderId, 'CANCELLED', requestId);
};

module.exports = {
  createOrder,
  getOrderById,
  getOrdersByUserId,
  getAllOrders,
  updateOrderStatus,
  cancelOrder
};
