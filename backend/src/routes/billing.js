import { Router } from 'express';
import { createHmac, randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import jwt from 'jsonwebtoken';
import { validSignature, razorpay, applyCapturedPayment } from '../services/payments.js';
import { actionLimit, authLimit } from '../middleware/limits.js';
import Payment from '../models/Payment.js';
import User from '../models/User.js';
import { env } from '../config/env.js';
import { requireAuth } from '../middleware/auth.js';
import { hasUnlimitedAccess, trialState } from '../services/entitlements.js';

const router = Router();
const checkoutSecret = () => createHmac('sha256', env.jwtSecret).update('mathlens/razorpay-checkout').digest();
const checkoutAudience = 'mathlens-razorpay-checkout';

function checkoutPage(res, file) {
  res.set({
    'Cache-Control': 'no-store',
    'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': "default-src 'none'; script-src 'self' https://checkout.razorpay.com; frame-src https://api.razorpay.com https://checkout.razorpay.com; connect-src 'self' https://api.razorpay.com https://checkout.razorpay.com https://lumberjack.razorpay.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: https://cdn.razorpay.com; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"
  }).sendFile(fileURLToPath(new URL(`../checkout/${file}`, import.meta.url)));
}

router.get('/checkout', (_req, res) => checkoutPage(res, 'index.html'));
router.get('/checkout/script', (_req, res) => checkoutPage(res, 'checkout.js'));
router.post('/checkout/session', authLimit, async (req, res, next) => {
  try {
    const { sub, orderId } = readCheckoutToken(req.body?.token);
    const payment = await Payment.findOne({ user: sub, razorpayOrderId: orderId, providerKeyId: env.razorpayKeyId });
    if (!payment) return res.status(404).json({ error: 'Checkout order not found.' });
    res.set('Cache-Control', 'no-store').json({
      keyId: env.razorpayKeyId, name: env.appName, paid: payment.status === 'paid',
      order: { id: orderId, amount: payment.amount, currency: payment.currency }
    });
  } catch (error) { next(error); }
});
router.post('/checkout/verify', authLimit, async (req, res, next) => {
  try {
    const { sub, orderId } = readCheckoutToken(req.body?.token);
    if (req.body.razorpay_order_id !== orderId) return res.status(400).json({ error: 'Payment order mismatch.' });
    await verifyPayment(req.body, sub);
    res.set('Cache-Control', 'no-store').json({ paid: true });
  } catch (error) { next(error); }
});

function readCheckoutToken(token) {
  try {
    return jwt.verify(token, checkoutSecret(), { algorithms: ['HS256'], audience: checkoutAudience });
  } catch {
    throw Object.assign(new Error('Checkout expired. Return to MathLens and start again.'), { status: 401 });
  }
}

router.use(requireAuth, actionLimit);
router.get('/status', (req, res) => res.json({
  plan: req.user.plan, subscription: req.user.subscription, trial: trialState(req.user),
  unlimitedAccess: hasUnlimitedAccess(req.user), freeScanLimit: env.freeScanLimit, usage: req.user.usage,
  checkoutEnabled: Boolean(env.razorpayKeyId && env.razorpayKeySecret),
  price: { amount: env.proMonthlyAmount, currency: env.proCurrency, interval: 'month' }
}));
router.post('/orders', async (req, res, next) => {
  try {
    if (!env.razorpayKeyId || !env.razorpayKeySecret) return res.status(503).json({ error: 'Payments are not configured yet. Contact support.' });
    const order = await checkoutOrder(req.user._id, req.body?.mobileCheckout === true);
    const checkoutToken = jwt.sign({ orderId: order.id }, checkoutSecret(), {
      subject: String(req.user._id), audience: checkoutAudience, expiresIn: '15m'
    });
    res.status(201).json({ keyId: env.razorpayKeyId, order, name: env.appName, description: 'MathLens Pro — monthly access', checkoutPath: `/api/billing/checkout#${checkoutToken}` });
  } catch (e) { next(e); }
});

async function checkoutOrder(userId, rejectActive) {
  const now = new Date();
  const id = randomUUID();
  const user = await User.findOneAndUpdate({ _id: userId, $or: [
    { 'checkoutLease.expiresAt': { $exists: false } }, { 'checkoutLease.expiresAt': { $lte: now } }
  ] }, { $set: { checkoutLease: { id, expiresAt: new Date(+now + 60000) } } }, { returnDocument: 'after' });
  if (!user) throw Object.assign(new Error('Checkout is already opening. Wait a moment and try again.'), { status: 409 });
  try {
    if (rejectActive && hasUnlimitedAccess(user)) {
      throw Object.assign(new Error('Your account already has unlimited access.'), { status: 409 });
    }
    const quote = { amount: env.proMonthlyAmount, currency: env.proCurrency };
    const providerKeyId = env.razorpayKeyId;
    const pending = await Payment.findOne({ user: userId, status: 'created', providerKeyId, ...quote,
      createdAt: { $gte: new Date(+now - 24 * 60 * 60 * 1000) }
    }).sort({ createdAt: -1 });
    if (pending) return { id: pending.razorpayOrderId, amount: pending.amount, currency: pending.currency };
    const receipt = `ml_${userId}_${+now}`.slice(0, 40);
    const order = await razorpay('orders', { method: 'POST', body: JSON.stringify({
      ...quote, receipt, notes: { userId: String(userId), product: 'MathLens Pro monthly' }
    }) });
    await Payment.create({ user: userId, razorpayOrderId: order.id, providerKeyId, amount: order.amount, currency: order.currency });
    return order;
  } finally {
    await User.updateOne({ _id: userId, 'checkoutLease.id': id }, { $unset: { checkoutLease: '' } });
  }
}
router.post('/verify', async (req, res, next) => {
  try {
    res.json({ user: await verifyPayment(req.body, req.user._id) });
  } catch (e) { next(e); }
});

async function verifyPayment(body, owner) {
  const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = body || {};
  if (![razorpay_order_id, razorpay_payment_id].every(v => typeof v === 'string' && /^[a-zA-Z0-9_]{5,100}$/.test(v))) {
    throw Object.assign(new Error('Invalid payment identifiers.'), { status: 400 });
  }
  if (!env.razorpayKeySecret) throw Object.assign(new Error('Payments are not configured.'), { status: 503 });
  if (!validSignature(razorpay_order_id + '|' + razorpay_payment_id, razorpay_signature, env.razorpayKeySecret)) {
    throw Object.assign(new Error('Payment signature is invalid.'), { status: 400 });
  }
  const entity = await razorpay('payments/' + encodeURIComponent(razorpay_payment_id));
  if (entity.order_id !== razorpay_order_id) throw Object.assign(new Error('Payment order mismatch.'), { status: 400 });
  return applyCapturedPayment(entity, owner);
}
export default router;
