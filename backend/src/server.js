
import express from 'express';
import mongoose from 'mongoose';
import { ensureScanIndexes } from './services/scanIndexes.js';
import { pathToFileURL } from 'node:url';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';

import { env, validateProductionConfig } from './config/env.js';
import { connectDb } from './config/db.js';
import { ensureAdmin } from './services/admin.js';

import authRoutes from './routes/auth.js';
import scanRoutes from './routes/scans.js';
import aiRoutes from './routes/ai.js';
import exportRoutes from './routes/exports.js';
import workspaceRoutes from './routes/workspace.js';
import billingRoutes from './routes/billing.js';

import { paymentWebhook } from './services/payments.js';
import { authLimit } from './middleware/limits.js';

export const app = express();
app.set('trust proxy', Number(process.env.TRUST_PROXY_HOPS || 0));
app.disable('x-powered-by');

// Security and middleware
app.use(
  helmet({
    crossOriginResourcePolicy: false
  })
);

app.use(cors({ origin(origin, done) {
  if (!origin || env.corsOrigins.includes(origin) || (env.nodeEnv !== 'production' && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin))) return done(null, true);
  return done(Object.assign(new Error('This origin is not allowed.'), { status: 403 }));
} }));
app.post('/api/billing/webhook', express.raw({ type: 'application/json', limit: '256kb' }), paymentWebhook);
app.use(express.json({ limit: '2mb' }));
morgan.token('safe-path', req => req.path);
app.use(morgan(':method :safe-path :status :response-time ms', { skip: () => env.nodeEnv === 'test' }));

// Health check
app.get('/health', (req, res) => {
  res.json({
    ok: true,
    app: env.appName,
    features: { visualDocuments: 2 },
    gemini: {
      configuredKeys: env.geminiKeys.length,
      preferredTextModel: env.geminiTextModels[0],
      preferredVisionModel: env.geminiVisionModels[0]
    },
    env: env.nodeEnv,
    time: new Date().toISOString()
  });
});

// API routes
app.use('/api/auth', (req, res, next) => req.method === 'POST' ? authLimit(req, res, next) : next(), authRoutes);
app.use('/api/scans', scanRoutes);
app.use('/api/ai', aiRoutes);
app.use('/api/exports', exportRoutes);
app.use('/api/workspace', workspaceRoutes);
app.use('/api/billing', billingRoutes);

// Global error handler
app.use((err, req, res, next) => {
  console.error('[api]', { name: err.name, code: err.code || 'REQUEST_ERROR', status: err.status || 500 });
  if (res.headersSent) return next(err);
  if (err.name === 'CastError' || err.name === 'ValidationError') return res.status(400).json({ error: 'Invalid request data.' });
  if (err.code === 11000) return res.status(409).json({ error: 'This record already exists. Refresh and try again.' });

  const code = String(err?.code || '');

  // File upload size error
  if (code === 'LIMIT_FILE_SIZE') {
    return res.status(413).json({
      error:
        'This file is too large. Please choose a file smaller than 20 MB and try again.'
    });
  }

  const status = err.statusCode || err.status || 500;

  // Handle visual document processing errors
  const isVisualError = code.startsWith('VISUAL_');
  const isOcrError = code.startsWith('OCR_');

  const message =
    status >= 500 && !isVisualError
      ? 'We could not complete the scan right now. Please try again.'
      : err.message ||
        'The request could not be completed.';

  return res.status(status).json({
    error: message,
    ...(isOcrError || isVisualError
      ? { code }
      : {})
  });
});

// Initialize database and start server
async function startServer() {
  try {
    validateProductionConfig();
    await connectDb();
    await ensureScanIndexes(mongoose.connection.db);
    await ensureAdmin();

    app.listen(env.port, '0.0.0.0', () => {
      console.log(
        `[api] http://0.0.0.0:${env.port}`
      );
    });
  } catch (error) {
    console.error(
      '[api] Failed to start server:',
      error
    );

    process.exit(1);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) startServer();
