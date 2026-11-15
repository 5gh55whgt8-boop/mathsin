import crypto from 'node:crypto';
import Payment from '../models/Payment.js';
import User from '../models/User.js';
import { env } from '../config/env.js';

export function validSignature(payload, signature, secret) {
  if (!secret || typeof signature !== 'string' || !/^[a-f0-9]{64}$/i.test(signature)) return false;
  return crypto.timingSafeEqual(crypto.createHmac('sha256', secret).update(payload).digest(), Buffer.from(signature, 'hex'));
}
export async function razorpay(path, options = {}) {
  if (!env.razorpayKeyId || !env.razorpayKeySecret) throw Object.assign(new Error('Payments are not configured.'), { status: 503 });
  const response = await fetch('https://api.razorpay.com/v1/' + path, { ...options,
    signal: AbortSignal.timeout(20000),
    headers: { Authorization: 'Basic ' + Buffer.from(env.razorpayKeyId + ':' + env.razorpayKeySecret).toString('base64'), 'Content-Type': 'application/json' } });
  if (!response.ok) throw Object.assign(new Error('The payment provider is unavailable. Please try again.'), { status: 502 });
  return response.json();
}

// User entitlement and its idempotency key are updated in ONE atomic document.
// A crash before Payment.status is written is repaired by any signed retry.
export async function applyCapturedPayment(entity, owner) {
  const payment = await Payment.findOne({ razorpayOrderId: entity.order_id, ...(owner ? { user: owner } : {}) });
  if (!payment) throw Object.assign(new Error('Payment order not found.'), { status: 404 });
  if (entity.status !== 'captured' || entity.amount !== payment.amount || entity.currency !== payment.currency ||
    typeof entity.id !== 'string' || !/^pay_[a-zA-Z0-9]+$/.test(entity.id)) {
    throw Object.assign(new Error('Payment is not captured or does not match this order.'), { status: 409 });
  }
  if (payment.razorpayPaymentId && payment.razorpayPaymentId !== entity.id) throw Object.assign(new Error('Payment order was already settled.'), { status: 409 });
  const now = new Date();
  await User.updateOne({ _id: payment.user, creditedPaymentOrders: { $ne: entity.order_id } }, [{
    $set: {
      plan: 'pro',
      creditedPaymentOrders: { $concatArrays: [{ $ifNull: ['$creditedPaymentOrders', []] }, [entity.order_id]] },
      subscription: { status: 'active', provider: 'razorpay', paymentId: entity.id, orderId: entity.order_id,
        currentPeriodEnd: { $dateAdd: { startDate: { $max: [now, { $ifNull: ['$subscription.currentPeriodEnd', now] }] }, unit: 'month', amount: 1 } } }
    }
  }]);
  const user = await User.findById(payment.user).select('_id plan subscription creditedPaymentOrders');
  if (!user) throw Object.assign(new Error('Account for this payment is unavailable. Contact support.'), { status: 409 });
  await Payment.updateOne({ _id: payment._id }, { $set: { status: 'paid', razorpayPaymentId: entity.id } });
  return { id: user._id, plan: user.plan, subscription: user.subscription };
}

export async function paymentWebhook(req, res, next) {
  try {
    if (!env.razorpayWebhookSecret) return res.status(503).json({ error: 'Payment webhook is not configured.' });
    if (!Buffer.isBuffer(req.body) || !validSignature(req.body, req.get('x-razorpay-signature'), env.razorpayWebhookSecret)) return res.status(400).json({ error: 'Invalid webhook signature.' });
    let event;
    try { event = JSON.parse(req.body.toString('utf8')); } catch { return res.status(400).json({ error: 'Invalid event.' }); }
    if (['payment.captured', 'order.paid'].includes(event.event)) {
      const entity = event.payload?.payment?.entity;
      if (!entity?.order_id) return res.status(400).json({ error: 'Payment entity missing.' });
      await applyCapturedPayment(entity);
    }
    return res.json({ received: true });
  } catch (cause) { next(cause); }
}
