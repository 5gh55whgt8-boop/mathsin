import { Router } from 'express';
import { validSignature, razorpay, applyCapturedPayment } from '../services/payments.js';
import { actionLimit } from '../middleware/limits.js';
import Payment from '../models/Payment.js';
import { env } from '../config/env.js';
import { requireAuth } from '../middleware/auth.js';
import { trialState } from '../services/entitlements.js';

const router = Router();
router.use(requireAuth, actionLimit);
router.get('/status', (req, res) => res.json({ plan: req.user.plan, subscription: req.user.subscription, trial: trialState(req.user), checkoutEnabled: Boolean(env.razorpayKeyId && env.razorpayKeySecret), price: { amount: env.proMonthlyAmount, currency: env.proCurrency, interval: 'month' } }));
router.post('/orders', async (req, res, next) => {
  try {
    if (!env.razorpayKeyId || !env.razorpayKeySecret) return res.status(503).json({ error: 'Payments are not configured yet. Contact support.' });
    const receipt = `ml_${req.user._id}_${Date.now()}`.slice(0, 40);
    const order = await razorpay('orders', { method: 'POST', body: JSON.stringify({ amount: env.proMonthlyAmount, currency: env.proCurrency, receipt, notes: { userId: req.user._id.toString(), product: 'MathLens Pro monthly' } }) });
    await Payment.create({ user: req.user._id, razorpayOrderId: order.id, amount: order.amount, currency: order.currency });
    res.status(201).json({ keyId: env.razorpayKeyId, order, name: env.appName, description: 'MathLens Pro — monthly access' });
  } catch (e) { next(e); }
});
router.post('/verify', async (req, res, next) => {
  try {
    const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body;
    if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) return res.status(400).json({ error: 'Incomplete payment details' });
    if (![razorpay_order_id, razorpay_payment_id].every(v => typeof v === 'string' && /^[a-zA-Z0-9_]{5,100}$/.test(v))) return res.status(400).json({ error: 'Invalid payment identifiers.' });
    if (!env.razorpayKeySecret) return res.status(503).json({ error: 'Payments are not configured.' });
    if (!validSignature(razorpay_order_id + '|' + razorpay_payment_id, razorpay_signature, env.razorpayKeySecret)) return res.status(400).json({ error: 'Payment signature is invalid.' });
    const entity = await razorpay('payments/' + encodeURIComponent(razorpay_payment_id));
    if (entity.order_id !== razorpay_order_id) return res.status(400).json({ error: 'Payment order mismatch.' });
    const user = await applyCapturedPayment(entity, req.user._id);
    res.json({ user });
  } catch (e) { next(e); }
});
export default router;
