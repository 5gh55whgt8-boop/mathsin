const endpoint = 'https://generativelanguage.googleapis.com/v1beta/models';

export function isContentModel(model) {
  return !/(?:^|[-/])(?:tts|image|native-audio|live|embedding|transcription|robotics|computer-use)(?:-|$)/i.test(model)
    && !/^(?:imagen|veo|lyria|gemini-nano-banana)/i.test(model);
}

export function modelSupportsContent(metadata) {
  return metadata.supportedGenerationMethods?.includes('generateContent') === true;
}

export async function geminiRequest(fetchImpl, { key, model, parts, generationConfig, signal }) {
  const url = `${endpoint}${model ? `/${encodeURIComponent(model)}` : ''}${parts ? ':generateContent' : ''}`;
  const response = await fetchImpl(url, {
    method: parts ? 'POST' : 'GET',
    redirect: 'error',
    headers: { 'x-goog-api-key': key, ...(parts ? { 'Content-Type': 'application/json' } : {}) },
    ...(parts ? { body: JSON.stringify({ contents: [{ role: 'user', parts }], generationConfig }) } : {}),
    signal
  });
  const payload = await response.json().catch(() => ({}));
  return { response, payload };
}

export function classifyGeminiError(http, error = {}) {
  const details = Array.isArray(error.details) ? error.details : [];
  const message = String(error.message || '');
  if (details.some(detail => /^API_KEY_(INVALID|EXPIRED|BLOCKED)$/.test(detail.reason || ''))
      || /API key (?:not valid|expired|was reported as leaked)/i.test(message)) return 'INVALID_KEY';
  if (http === 401) return 'UNAUTHORIZED';
  if (http === 403) return 'FORBIDDEN';
  if (http === 404) return /new users|prior usage|no longer available/i.test(message) ? 'MODEL_UNAVAILABLE' : 'MODEL_NOT_FOUND';
  if (http === 400 && /(?:model .*does not support|model .*not supported for) (?:image|vision|multimodal)/i.test(message)) return 'MODEL_UNAVAILABLE';
  if (http === 429) {
    const exhausted = details.some(detail => Array.isArray(detail.violations) && detail.violations.some(violation =>
      /perday|daily/i.test(violation.quotaId || '') || String(violation.quotaValue) === '0'));
    return exhausted || /limit:\s*0\b|insufficient credits|billing quota/i.test(message) ? 'QUOTA_EXCEEDED' : 'RATE_LIMITED';
  }
  if (http === 400 || http === 413 || http === 422) return 'INVALID_REQUEST';
  if (http >= 500) return 'SERVER_ERROR';
  return 'UNKNOWN';
}

// Cache definitive model metadata per credential. Catalog failures are left to
// generation so a metadata outage cannot block an otherwise usable key.
export function createModelDiscovery(fetchImpl = globalThis.fetch) {
  const cache = new Map();
  return async ({ key, model }) => {
    const id = JSON.stringify([key, model]);
    const saved = cache.get(id);
    if (saved && saved.expires > Date.now()) return saved.supported;
    try {
      const { response, payload } = await geminiRequest(fetchImpl, { key, model, signal: AbortSignal.timeout(3500) });
      if (!response.ok) return undefined;
      const supported = modelSupportsContent(payload);
      cache.set(id, { supported, expires: Date.now() + 10 * 60 * 1000 });
      return supported;
    } catch {
      return undefined;
    }
  };
}
