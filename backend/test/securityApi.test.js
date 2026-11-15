import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { env, validateProductionConfig } from '../src/config/env.js';
import { validSignature } from '../src/services/payments.js';
import User from '../src/models/User.js';
import Payment from '../src/models/Payment.js';
import { reserveScan, commitScan, refundScan } from '../src/middleware/limits.js';

test('production rejects default secrets and unrestricted CORS; signatures fail closed', () => {
  assert.throws(() => validateProductionConfig({ nodeEnv: 'production', jwtSecret: 'dev-only-secret' }));
  assert.throws(() => validateProductionConfig({ nodeEnv: 'production', jwtSecret: 'a'.repeat(40), mongoUri: 'mongodb://test', corsOrigins: ['*'] }));
  assert.equal(validSignature('payload', '0'.repeat(64), ''), false);
  assert.equal(validSignature('payload', 'invalid', 'secret'), false);
});

test('real API auth, atomic quotas, signed payment retries and failure recovery', { timeout: 90000 }, async () => {
  const mongo = await MongoMemoryServer.create({ binary: { version: '8.2.6', downloadDir: fileURLToPath(new URL('../node_modules/.cache/mongodb-memory-server/', import.meta.url)) } });
  const originalFetch = globalThis.fetch;
  const old = { razorpayWebhookSecret: env.razorpayWebhookSecret, brevoApiKey: env.brevoApiKey, emailFrom: env.emailFrom, nodeEnv: env.nodeEnv };
  let server, otpCode;
  try {
    await mongoose.connect(mongo.getUri());
    env.nodeEnv = 'test'; env.razorpayWebhookSecret = 'test-only-webhook-secret'; env.brevoApiKey = 'test'; env.emailFrom = 'test@example.test';
    const { app } = await import('../src/server.js');
    globalThis.fetch = async (url, opts) => {
      if (String(url).startsWith('https://api.brevo.com/')) {
        otpCode = JSON.parse(opts.body).textContent.match(/\b\d{6}\b/)[0];
        return { ok: true, json: async () => ({}) };
      }
      return originalFetch(url, opts);
    };
    server = app.listen(0, '127.0.0.1'); await once(server, 'listening');
    const base = 'http://127.0.0.1:' + server.address().port;
    const post = (path, data, headers = {}) => originalFetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(data) });
    assert.equal((await post('/api/auth/register', { email: {}, password: 'password1', name: 'Test' })).status, 400);
    assert.equal((await post('/api/auth/register', { email: 'auth@example.test', password: 'password123', name: 'Test' })).status, 201);
    assert.equal((await post('/api/auth/login', { email: 'auth@example.test', password: 'password123' })).status, 403);
    const verified = await post('/api/auth/otp/verify', { email: 'auth@example.test', code: otpCode });
    assert.equal(verified.status, 200);
    assert.equal((await post('/api/auth/otp/verify', { email: 'auth@example.test', code: otpCode })).status, 400, 'OTP is single use');
    assert.equal((await post('/api/auth/login', { email: ' AUTH@example.test ', password: 'password123' })).status, 200);
    const owner = await User.create({ name: 'Quota', email: 'quota@example.test', passwordHash: 'test', trial: { scanLimit: 1, expiresAt: new Date(Date.now() + 100000) } });
    const makeRequest = () => ({ user: owner });
    const attempts = Array.from({ length: 8 }, makeRequest);
    await Promise.all(attempts.map(req => reserveScan(req, { status() { return this; }, json() {} }, e => { if (e) throw e; })));
    assert.equal(attempts.filter(req => req.scanReserved).length, 1, 'concurrent requests cannot overspend the last trial scan');
    const admitted = attempts.find(req => req.scanReserved);
    await refundScan(admitted);
    const retry = makeRequest();
    await reserveScan(retry, { status() { assert.fail('refunded quota must be reusable'); } }, e => { if (e) throw e; });
    await commitScan(retry); await commitScan(retry);
    assert.equal((await User.findById(owner._id)).usage.scans, 1);
    const auth = { Authorization: 'Bearer ' + jwt.sign({ sub: String(owner._id) }, env.jwtSecret) };
    assert.equal((await post('/api/scans/local', { plainText: 'x=2', localSyncId: 'over-quota' }, auth)).status, 402);
    const invalid = await originalFetch(base + '/api/scans/not-an-id', { headers: auth }); assert.equal(invalid.status, 400);
    const search = await originalFetch(base + '/api/scans?search=%5B&page=bad&limit=NaN', { headers: auth }); assert.equal(search.status, 200);
    assert.equal((await originalFetch(base + '/api/workspace/admin/overview', { headers: auth })).status, 403);
    await Payment.create({ user: owner._id, razorpayOrderId: 'order_Test123', amount: 29900, currency: 'INR' });
    const entity = { id: 'pay_Test123', order_id: 'order_Test123', amount: 29900, currency: 'INR', status: 'captured' };
    const webhook = async (payment = entity, valid = true) => {
      const body = JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: payment } } });
      return originalFetch(base + '/api/billing/webhook', { method: 'POST', headers: { 'Content-Type': 'application/json',
        'x-razorpay-signature': valid ? crypto.createHmac('sha256', env.razorpayWebhookSecret).update(body).digest('hex') : '0'.repeat(64) }, body });
    };
    assert.equal((await webhook(entity, false)).status, 400);
    assert.equal((await webhook({ ...entity, amount: 1 })).status, 409);
    assert.equal((await webhook({ ...entity, status: 'authorized' })).status, 409);
    const update = Payment.updateOne;
    try {
      Payment.updateOne = async () => { throw new Error('Simulated payment write outage'); };
      assert.equal((await webhook()).status, 500);
    } finally { Payment.updateOne = update; }
    const end = +(await User.findById(owner._id)).subscription.currentPeriodEnd;
    assert.ok(end > Date.now());
    const responses = await Promise.all(Array.from({ length: 6 }, () => webhook()));
    assert.ok(responses.every(r => r.status === 200));
    assert.equal(+(await User.findById(owner._id)).subscription.currentPeriodEnd, end, 'retries must not extend access twice');
    assert.equal((await Payment.findOne({ razorpayOrderId: entity.order_id })).status, 'paid');
    await Payment.create({ user: owner._id, razorpayOrderId: 'order_Renewal', amount: 29900, currency: 'INR' });
    assert.equal((await webhook({ ...entity, id: 'pay_Renewal', order_id: 'order_Renewal' })).status, 200);
    assert.ok(+(await User.findById(owner._id)).subscription.currentPeriodEnd > end, 'renewal preserves the unused paid period');
  } finally {
    globalThis.fetch = originalFetch; Object.assign(env, old);
    if (server) await new Promise(resolve => server.close(resolve));
    await mongoose.disconnect(); await mongo.stop();
  }
});
