import sharp from 'sharp';
import { env } from './config/env.js';
import { classifyGeminiError, geminiRequest, isContentModel, modelSupportsContent } from './services/gemini.js';

const messages = {
  INVALID_KEY: 'Google rejected the API key as invalid, expired, or blocked.',
  UNAUTHORIZED: 'Google requires valid authentication.',
  FORBIDDEN: 'Google denied permission for this operation.',
  QUOTA_EXCEEDED: 'Google reported exhausted or zero quota.',
  RATE_LIMITED: 'Google temporarily rate-limited the request.',
  MODEL_NOT_FOUND: 'Google could not resolve the model for this operation.',
  MODEL_UNAVAILABLE: 'The model is unavailable to this credential or operation.',
  INVALID_REQUEST: 'Google rejected the request arguments.',
  SERVER_ERROR: 'Google reported a server error.',
  UNKNOWN: 'The probe failed, timed out, or returned an unexpected response.'
};
const timeoutMs = 25000;
const normalize = models => [...new Set(models.map(name => name.replace(/^models\//i, '')))];
const textModels = normalize(env.geminiTextModels);
const visionModels = normalize(env.geminiVisionModels);
const modelNames = normalize([...textModels, ...visionModels]);
const image = await sharp({
  create: { width: 64, height: 64, channels: 3, background: '#ff0000' }
}).png().toBuffer();

const result = (status, http = null) => ({
  status, http, errorCode: status === 'WORKING' ? null : status, errorMessage: messages[status] || null
});

async function probe(key, options = {}) {
  try {
    const { response, payload } = await geminiRequest(fetch, { key, ...options, signal: AbortSignal.timeout(timeoutMs) });
    return {
      check: result(response.ok ? 'WORKING' : classifyGeminiError(response.status, payload.error), response.status),
      payload
    };
  } catch {
    return { check: result('UNKNOWN'), payload: {} };
  }
}

async function generation(key, model, parts, expected) {
  const { check, payload } = await probe(key, { model, parts, generationConfig: { maxOutputTokens: 1024 } });
  if (check.status !== 'WORKING') return check;
  const candidate = payload.candidates?.[0];
  const answer = candidate?.content?.parts?.filter(part => !part.thought).map(part => part.text || '').join('').trim();
  return candidate?.finishReason === 'STOP' && answer?.replace(/[.`]/g, '').trim().toUpperCase() === expected
    ? check : { ...result('UNKNOWN', check.http), errorMessage: 'Generation did not return the expected probe answer.' };
}

async function diagnoseKey(key, index) {
  const { check: authentication, payload } = await probe(key);
  const models = [];
  const authenticated = authentication.status === 'WORKING' && Array.isArray(payload.models);
  for (const model of authenticated ? modelNames : []) {
    const { check, payload: metadata } = await probe(key, { model });
    const compatible = check.status === 'WORKING' && modelSupportsContent(metadata) && isContentModel(model);
    const availability = check.status === 'WORKING' && !compatible ? result('MODEL_UNAVAILABLE', check.http) : check;
    const visionParts = [
      { inlineData: { mimeType: 'image/png', data: image.toString('base64') } },
      { text: 'What is the main color of this image? Reply with one English color word only.' }
    ];
    models.push({
      name: model,
      version: metadata.version || null,
      displayName: metadata.displayName || null,
      supportedGenerationMethods: metadata.supportedGenerationMethods || [],
      modelAvailability: availability,
      textGeneration: compatible && textModels.includes(model)
        ? await generation(key, model, [{ text: 'What is two plus two? Reply with a single digit only.' }], '4') : null,
      visionGeneration: compatible && visionModels.includes(model)
        ? await generation(key, model, visionParts, 'RED') : null
    });
  }
  const outcomes = models.flatMap(model => [model.modelAvailability, model.textGeneration, model.visionGeneration]).filter(Boolean);
  const textGeneration = models.find(model => model.textGeneration?.status === 'WORKING')?.name || null;
  const visionGeneration = models.find(model => model.visionGeneration?.status === 'WORKING')?.name || null;
  const error = outcomes.find(check => ['INVALID_KEY', 'UNAUTHORIZED', 'FORBIDDEN'].includes(check.status))
    || outcomes.find(check => check.status !== 'WORKING');
  const status = authenticated && textGeneration && visionGeneration ? result('WORKING')
    : authenticated ? error || result('UNKNOWN')
      : authentication.status === 'WORKING' ? result('UNKNOWN', authentication.http) : authentication;
  return {
    key: `key_${index + 1}`, ...status,
    authentication: authenticated ? authentication : authentication.status === 'WORKING' ? result('UNKNOWN', authentication.http) : authentication,
    textGeneration, visionGeneration,
    quota: outcomes.some(check => check.status === 'QUOTA_EXCEEDED'),
    rateLimited: outcomes.some(check => check.status === 'RATE_LIMITED'),
    models
  };
}

const keys = [];
for (const [index, key] of env.geminiKeys.entries()) keys.push(await diagnoseKey(key, index));
console.log(JSON.stringify({ textModels, visionModels, keys }, null, 2));
if (!keys.some(key => key.textGeneration) || !keys.some(key => key.visionGeneration)) process.exitCode = 1;
