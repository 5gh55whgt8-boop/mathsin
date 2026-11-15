import { Router } from 'express';
import User from '../models/User.js';
import { requireAuth } from '../middleware/auth.js';
import { aiAction } from '../services/openai.js';

import { actionLimit, requireAiAccess } from '../middleware/limits.js';
const router = Router();
router.use(requireAuth);
router.post('/action', actionLimit, requireAiAccess, async (req, res, next) => {
  try {
    if (!req.body || typeof req.body.content !== 'string' || !req.body.content.trim() || req.body.content.length > 50000) return res.status(400).json({ error: 'Enter mathematics between 1 and 50,000 characters.' });
    if (!['solve', 'explain', 'simplify', 'check', 'similar'].includes(req.body.action)) return res.status(400).json({ error: 'Choose a supported AI action.' });
    const result = await aiAction(req.body);
    await User.updateOne({ _id: req.user._id }, { $inc: { 'usage.aiActions': 1 } });
    res.json(result);
  } catch (e) { next(e); }
});
export default router;
