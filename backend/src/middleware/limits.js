import { rateLimit } from 'express-rate-limit';
import { randomUUID } from 'node:crypto';
import User from '../models/User.js';
import { env } from '../config/env.js';

export const authLimit = rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: 'draft-8', legacyHeaders: false,
  message: { error: 'Too many sign-in attempts. Try again in 15 minutes.' } });
export const actionLimit = rateLimit({ windowMs: 60 * 1000, limit: 20, standardHeaders: 'draft-8', legacyHeaders: false,
  keyGenerator: req => String(req.user._id), message: { error: 'Too many requests. Wait a minute and try again.' } });

export function processingCapacity(max = 2) {
  let active = 0;
  return (req, res, next) => {
    if (active >= max) return res.set('Retry-After', '15').status(503).json({ error: 'Document processing is busy. Try again in a moment.' });
    active++;
    let released = false;
    const release = () => { if (!released) { active--; released = true; } };
    req.releaseProcessing = release;
    res.once('finish', release);
    res.once('close', () => { if (!req.processingStarted) release(); });
    next();
  };
}

export function requireAiAccess(req, res, next) {
  // A user can still solve an already saved scan after using the last trial scan.
  const unlimited = req.user.role === 'admin' || req.user.plan === 'institution' ||
    (req.user.subscription?.status === 'active' && req.user.subscription.currentPeriodEnd > new Date());
  if (!unlimited && req.user.trial?.expiresAt <= new Date()) return res.status(402).json({ error: 'Your trial has ended. Choose a plan to continue.' });
  next();
}

export async function reserveScan(req, res, next) {
  try {
    const now = new Date();
    const id = randomUUID();
    const pending = { $filter: { input: { $ifNull: ['$scanReservations', []] }, as: 'r', cond: { $gt: ['$$r.expiresAt', now] } } };
    const user = await User.findOneAndUpdate({ _id: req.user._id, $or: [
      { role: 'admin' }, { plan: 'institution' },
      { 'subscription.status': 'active', 'subscription.currentPeriodEnd': { $gt: now } },
      { $and: [
        { $or: [{ 'trial.expiresAt': { $exists: false } }, { 'trial.expiresAt': null }, { 'trial.expiresAt': { $gt: now } }] },
        { $expr: { $lt: [{ $add: [{ $ifNull: ['$usage.scans', 0] }, { $size: pending }] }, { $ifNull: ['$trial.scanLimit', env.freeScanLimit] }] } }
      ] }
    ] }, [{ $set: { scanReservations: { $concatArrays: [pending, [{ id, expiresAt: new Date(Date.now() + 15 * 60 * 1000) }]] } } }], { new: true });
    if (!user) return res.status(402).json({ error: 'Your scan allowance has ended. Choose a plan to continue.', code: 'SCAN_LIMIT_REACHED' });
    req.scanReserved = id;
    next();
  } catch (cause) { next(cause); }
}
export async function refundScan(req) {
  if (!req.scanReserved || req.scanSaved) return;
  const id = req.scanReserved;
  req.scanReserved = false;
  await User.updateOne({ _id: req.user._id }, { $pull: { scanReservations: { id } } });
}
export async function commitScan(req) {
  await User.updateOne({ _id: req.user._id, 'scanReservations.id': req.scanReserved },
    { $inc: { 'usage.scans': 1 }, $pull: { scanReservations: { id: req.scanReserved } } });
  req.scanSaved = true;
}
