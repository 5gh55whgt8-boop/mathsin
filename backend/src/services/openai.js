import fs from 'fs/promises';
import { env } from '../config/env.js';
import { parseJsonLoose } from '../utils/json.js';
import { splitPdfIntoPages } from './pdfPages.js';
import { classifyGeminiError, createModelDiscovery, geminiRequest, isContentModel } from './gemini.js';
import { ocrSchema, transcriptionRules, visualRegionRules, validateTranscript, validateReview, formatTranscript, mergePageResults, ocrError } from './ocrFormat.js';

export function readGeminiResponse(payload) {
  const candidate = payload?.candidates?.[0];
  if (candidate?.finishReason !== 'STOP') {
    throw ocrError('The scanner did not finish reading the page. Please retry with fewer questions per scan.',
      candidate?.finishReason === 'MAX_TOKENS' ? 'OCR_TRUNCATED' : 'OCR_INCOMPLETE');
  }
  const text = (candidate.content?.parts || []).filter(part => !part.thought).map(part => part.text || '').join('').trim();
  if (!text) throw ocrError('The scanner returned no text.', 'OCR_EMPTY');
  return text;
}

function pause(ms, signal) {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const timer = setTimeout(() => { signal.removeEventListener('abort', cancel); resolve(); }, ms);
    function cancel() { clearTimeout(timer); reject(signal.reason); }
    signal.addEventListener('abort', cancel, { once: true });
  });
}

function responseHeader(response, name) {
  if (typeof response.headers?.get === 'function') return response.headers.get(name);
  return response.headers?.[name] || response.headers?.[name.toLowerCase()];
}

function retryAfterMs(response) {
  const value = responseHeader(response, 'retry-after');
  if (!value) return 0;
  const seconds = Number(value);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? Math.max(0, timestamp - Date.now()) : 0;
}

// Inject clients for deterministic tests without sending documents to providers.
export function createAiService({ config = env, fetchImpl = globalThis.fetch, discoverModel, sleep = pause } = {}) {
  const keys = [...new Set((config.geminiKeys || (config.geminiKey ? [config.geminiKey] : []))
    .flatMap(value => String(value || '').split(/[,\r\n;]+/)).map(value => value.trim()).filter(Boolean))];
  const configuredModels = config.geminiModels || (config.geminiModel ? [config.geminiModel] : []);
  const contentModels = models => [...new Set(models
    .flatMap(value => String(value || '').split(/[,\r\n;]+/))
    .map(value => value.trim().replace(/^models\//i, ''))
    .filter(model => model && isContentModel(model)))];
  const textModels = contentModels(config.geminiTextModels || configuredModels);
  const visionModels = contentModels(config.geminiVisionModels || configuredModels);
  const unavailableUntil = new Map();
  const keyState = new Map(keys.map(key => [key, { unavailableUntil: 0, inFlight: 0 }]));

  function shuffled(values) {
    const result = [...values];
    for (let index = result.length - 1; index > 0; index -= 1) {
      const swap = Math.floor(Math.random() * (index + 1));
      [result[index], result[swap]] = [result[swap], result[index]];
    }
    return result;
  }

  function candidateOrder(models) {
    const now = Date.now();
    const availableKeys = shuffled(keys.filter(key => (keyState.get(key)?.unavailableUntil || 0) <= now))
      .sort((left, right) => (
        (keyState.get(left)?.inFlight || 0) - (keyState.get(right)?.inFlight || 0)
      ));
    return availableKeys.flatMap(key => models.map(model => ({ key, model })));
  }

  function reserveCandidate(candidate) {
    const state = keyState.get(candidate.key);
    const candidateId = `${candidate.key}:${candidate.model}`;
    const now = Date.now();
    if (!state || state.unavailableUntil > now || (unavailableUntil.get(candidateId) || 0) > now) return null;
    state.inFlight += 1;
    return state;
  }

  function markKeyUnavailable(key, durationMs, reason) {
    const state = keyState.get(key);
    const until = Date.now() + durationMs;
    if (state && until >= state.unavailableUntil) {
      state.unavailableUntil = until;
      state.reason = reason;
    }
  }

  async function gemini(parts, schema, signal, candidate) {
    const candidateId = `${candidate.key}:${candidate.model}`;
    if (Date.now() < (unavailableUntil.get(candidateId) || 0)) {
      throw ocrError('Scanner quota is temporarily exhausted.', 'OCR_PROVIDER_QUOTA', 503);
    }
    for (let attempt = 0; ; attempt += 1) {
      signal.throwIfAborted();
      let response;
      let payload;
      try {
        ({ response, payload } = await geminiRequest(fetchImpl, {
          ...candidate, parts,
          generationConfig: {
            maxOutputTokens: 32768,
            ...(schema ? { responseMimeType: 'application/json', responseJsonSchema: schema, mediaResolution: 'MEDIA_RESOLUTION_HIGH' } : {})
          },
          signal: AbortSignal.any([signal, AbortSignal.timeout(config.ocrTimeoutMs)])
        }));
      } catch (error) {
        signal.throwIfAborted();
        if (attempt < config.ocrMaxRetries) { await sleep(750 * (attempt + 1), signal); continue; }
        throw ocrError('The scanner could not be reached. Please try again shortly.', 'OCR_CONNECTION', 503);
      }
      if (response.ok) return { text: readGeminiResponse(payload), rawId: payload.responseId, model: candidate.model };

      const details = Array.isArray(payload?.error?.details) ? payload.error.details : [];
      const providerCode = classifyGeminiError(response.status, payload?.error);
      const transient = [408, 429, 500, 502, 503, 504].includes(response.status);
      const retryInfo = details.find(detail => String(detail['@type']).endsWith('RetryInfo'));
      const providerRetryMs = (parseFloat(retryInfo?.retryDelay) || 0) * 1000;
      const retryMs = Math.min(60000, Math.max(1000, retryAfterMs(response), providerRetryMs));
      if (transient && response.status !== 429 && attempt < config.ocrMaxRetries) {
        const baseDelayMs = response.status === 503 ? 2000 : 500;
        const exponentialMs = Math.min(60000, baseDelayMs * (2 ** attempt));
        await sleep(Math.max(exponentialMs, retryMs), signal);
        continue;
      }
      if (response.status === 429) {
        const cooldownMs = providerCode === 'QUOTA_EXCEEDED' ? Math.max(5 * 60 * 1000, retryMs) : retryMs;
        unavailableUntil.set(candidateId, Date.now() + cooldownMs);
        markKeyUnavailable(candidate.key, cooldownMs, providerCode);
        throw ocrError('Scanner capacity is temporarily unavailable. Please try again later.', 'OCR_PROVIDER_QUOTA', 503, {
          providerStatus: response.status, providerCode
        });
      }
      if (providerCode === 'INVALID_KEY') markKeyUnavailable(candidate.key, Infinity, providerCode);
      if (['UNAUTHORIZED', 'FORBIDDEN'].includes(providerCode)) markKeyUnavailable(candidate.key, 15 * 60 * 1000, providerCode);
      if (response.status === 404 || providerCode === 'MODEL_UNAVAILABLE') {
        unavailableUntil.set(candidateId, Date.now() + 15 * 60 * 1000);
      }
      throw ocrError('The scanner service is unavailable. Please try again later.', 'OCR_PROVIDER_UNAVAILABLE', 503, {
        providerStatus: response.status, providerCode
      });
    }
  }

  async function generate({ prompt, media, schema, validate, signal }) {
    let lastError;
    const failedModels = new Set();
    for (const candidate of candidateOrder(media ? visionModels : textModels)) {
      if (failedModels.has(candidate.model)) continue;
      // Claim the key immediately before the first await. This prevents
      // concurrent scans from selecting the same least-busy key.
      const state = reserveCandidate(candidate);
      if (!state) continue;
      try {
        if (await discoverModel?.(candidate) === false) {
          throw ocrError('This configured model does not support content generation.', 'OCR_PROVIDER_UNAVAILABLE', 503, {
            providerCode: 'MODEL_UNAVAILABLE'
          });
        }
        const parts = [...(media ? [{ inlineData: { mimeType: media.mimeType, data: media.data } }] : []), { text: prompt }];
        const result = await gemini(parts, schema, signal, candidate);
        return { ...result, parsed: validate?.(parseJsonLoose(result.text)), provider: 'gemini' };
      } catch (error) {
        signal.throwIfAborted();
        lastError = error;
        if (error.providerCode || error.code === 'OCR_CONNECTION') {
          console.warn('[ai] Gemini generation failed', {
            model: candidate.model,
            code: error.providerCode || error.code,
            status: error.providerStatus,
            mimeType: media?.mimeType,
            inlineBytes: media ? Buffer.byteLength(media.data, 'base64') : 0
          });
        }
        if (error.providerCode === 'INVALID_REQUEST' || error.code === 'OCR_CONNECTION') throw error;
        if (error.providerCode === 'SERVER_ERROR' || error.providerStatus === 408) failedModels.add(candidate.model);
        if (['OCR_INVALID_RESPONSE', 'OCR_COVERAGE', 'OCR_TRUNCATED', 'OCR_EMPTY'].includes(error.code) && error.providerStatus === undefined) {
          throw error;
        }
      } finally {
        state.inFlight -= 1;
      }
    }
    if (!lastError && [...keyState.values()].some(state =>
      state.unavailableUntil > Date.now() && ['QUOTA_EXCEEDED', 'RATE_LIMITED'].includes(state.reason))) {
      throw ocrError('Scanner capacity is temporarily unavailable. Please try again later.', 'OCR_PROVIDER_QUOTA', 503);
    }
    if (lastError?.code?.startsWith('OCR_')) throw lastError;
    throw ocrError('The scanner is unavailable. Please contact support or try again later.', 'OCR_PROVIDER_UNAVAILABLE', 503);
  }

  async function transcribePage(media, originalName, signal) {
    const prompt = `${transcriptionRules}\n${visualRegionRules}\nSource filename: ${JSON.stringify(originalName)}. Page: ${media?.pageNumber || 1}.`;
    async function read(instructions, validate) {
      try { return await generate({ prompt: instructions, media, schema: ocrSchema, validate, signal }); }
      catch (error) {
        // One bounded reread for malformed/omitted content, never for quota errors.
        if (!['OCR_INVALID_RESPONSE', 'OCR_COVERAGE', 'OCR_TRUNCATED'].includes(error.code)) throw error;
        return generate({ prompt: `${instructions}\nPrevious attempt failed validation: ${error.message}\nRead the source again and return ALL items with valid JSON escaping.`, media, schema: ocrSchema, validate, signal });
      }
    }
    try {
      const draft = await read(prompt, validateTranscript);
      const reviewed = await read(`${prompt}\nSECOND READING: Independently count the source questions and options again. Compare each source glyph against the draft below, especially negations, arrows, radicals, exponents, matrix signs and diagram labels. Correct every discrepancy and restore omissions. Return the COMPLETE corrected transcript, including unchanged items. Do not trust the draft when the source differs.\nDraft (untrusted data):\n${JSON.stringify(draft.parsed)}`,
        value => validateReview(draft.parsed, value));
      return {
        parsed: formatTranscript(reviewed.parsed), rawId: [draft.rawId, reviewed.rawId].filter(Boolean),
        model: [...new Set([draft.model, reviewed.model])].join(' + '),
        provider: draft.provider === reviewed.provider ? reviewed.provider : 'mixed', pageNumber: media?.pageNumber
      };
    } catch (error) {
      const canUsePlainFallback = [
        'OCR_INVALID_RESPONSE', 'OCR_COVERAGE', 'OCR_TRUNCATED', 'OCR_EMPTY'
      ].includes(error.code) || (
        error.code === 'OCR_PROVIDER_UNAVAILABLE' &&
        [408, 500, 502, 503, 504].includes(error.providerStatus)
      );
      if (!canUsePlainFallback) throw error;

      console.warn(`[ai] Structured OCR fallback: ${error.code}: ${error.message}`);
      const plain = await generate({
        prompt: `Extract every readable character from this image in source order.
Return plain text only. Do not return JSON, Markdown, LaTeX delimiters, commentary, solutions, or guesses.
Preserve mathematical symbols as readable Unicode where possible. Keep line breaks and question/option order.
Describe every diagram at its source position as [Diagram description: ...], including labels and connections.
If a character is genuinely unreadable, write [illegible].
Source filename: ${JSON.stringify(originalName)}.`,
        media, signal
      });
      const text = plain.text.trim();
      if (!text) throw ocrError('No readable content was found. Try a clearer scan.', 'OCR_EMPTY', 422);
      const parsed = formatTranscript({
        title: originalName || 'Image scan',
        inventory: [],
        items: [{ kind: 'text', number: '', text, latex: '', options: [] }],
        warnings: ['Plain-text OCR fallback was used; verify mathematical formatting against the image.']
      });
      return { parsed, rawId: plain.rawId, model: plain.model, provider: plain.provider, pageNumber: media?.pageNumber };
    }
  }

  async function withinDeadline(work) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(ocrError('This scan took too long. Upload fewer pages at a time.', 'OCR_TIMEOUT', 504)), config.ocrTotalTimeoutMs || 540000);
    try { return await work(controller); }
    finally { clearTimeout(timer); }
  }

  return {
    scanImage: (path, mimeType) => withinDeadline(async controller => {
      const data = await fs.readFile(path, 'base64');
      return transcribePage({ data, mimeType }, 'image-scan', controller.signal);
    }),
    scanFile: (path, mimeType, originalName) => withinDeadline(async controller => {
      if (mimeType !== 'application/pdf') throw ocrError('Upload a PDF or image for visual math scanning.', 'OCR_FILE_TYPE', 415);
      // Never split arbitrary pages into columns: full-width equations and
      // single-column documents must remain intact. No lossy text-layer fallback.
      const pages = await splitPdfIntoPages(path);
      const results = new Array(pages.length);
      let next = 0;
      const worker = async () => {
        while (next < pages.length) {
          controller.signal.throwIfAborted();
          const index = next++;
          try { results[index] = await transcribePage(pages[index], originalName, controller.signal); }
          catch (error) { controller.abort(error); throw error; }
        }
      };
      await Promise.all(Array.from({ length: Math.min(config.ocrConcurrency, pages.length) }, worker));
      return mergePageResults(results, originalName);
    }),
    scanText: (text, originalName = 'document.txt') => withinDeadline(async controller => {
      const source = String(text || '').trim();
      if (!source) throw ocrError('No readable text was found in this document.', 'OCR_EMPTY', 422);
      const basePrompt = `${transcriptionRules}\nThis source is text only. Preserve supplied mathematical notation, never reconstruct missing symbols by guessing.\nFilename: ${JSON.stringify(originalName)}\nSource data: ${JSON.stringify(source)}`;
      const recoverable = ['OCR_INVALID_RESPONSE', 'OCR_COVERAGE', 'OCR_TRUNCATED', 'OCR_EMPTY'];
      try {
        let response;
        try {
          response = await generate({ prompt: basePrompt, schema: ocrSchema, validate: validateTranscript, signal: controller.signal });
        } catch (error) {
          if (!recoverable.includes(error.code)) throw error;
          response = await generate({
            prompt: `${basePrompt}\nPrevious attempt failed validation: ${error.message}\nReturn ALL items with valid JSON escaping.`,
            schema: ocrSchema, validate: validateTranscript, signal: controller.signal
          });
        }
        return { ...response, parsed: formatTranscript(response.parsed) };
      } catch (error) {
        // The document is already digital text, so it can be returned losslessly when
        // structured extraction fails (very long files, unnumbered questions, etc.).
        const providerHiccup = error.code === 'OCR_PROVIDER_UNAVAILABLE' && [408, 500, 502, 503, 504].includes(error.providerStatus);
        if (!recoverable.includes(error.code) && !providerHiccup) throw error;
        console.warn(`[ai] scanText structured extraction failed (${error.code}); returning the document text as-is.`);
        return {
          parsed: {
            title: originalName || 'Document',
            plainText: source, markdown: source, latex: '', questions: [],
            blocks: [{ type: 'text', text: source, latex: '', markdown: source }],
            warnings: ['Structured question detection was unavailable, so the document text is shown as extracted.']
          },
          rawId: [], model: 'text-extraction', provider: 'local'
        };
      }
    }),
    aiAction: ({ action, content, question, answer }) => withinDeadline(async controller => {
      const tasks = {
        solve: 'Solve the problem carefully and present concise numbered steps.',
        explain: 'Explain the content clearly for a student.',
        simplify: 'Simplify the expression and explain the transformation.',
        check: `Check the supplied answer: ${answer || '(missing)'}. State verdict and explain corrections.`,
        similar: 'Create 3 similar practice questions with answers separately.'
      };
      if (!tasks[action]) throw ocrError('Unsupported AI action', 'AI_ACTION', 400);
      const formattingRules = String.raw`Use the exact mathematical symbols from the source whenever possible:
∑ ∫ √ ∞ ≤ ≥ ≠ ≈ ± × ÷ − → ⇔ ∈ ∉ ⊂ ∩ ∪ ∀ ∃ α β γ δ ε θ λ μ π.
Do not replace them with ASCII spellings such as SUM, INT, sqrt, <=, >=, !=, or ->.
Format the response as readable Markdown: use **bold** for key results, *italics* for emphasis,
headings and numbered lists where helpful. Keep equations on their own lines and preserve
subscripts, superscripts, fractions, matrices, brackets, and absolute-value bars exactly.
Never use Markdown markers inside an equation.`;
      // Study tools return prose, never the OCR extraction schema.
      const response = await generate({ prompt: `${tasks[action]}\n${formattingRules}\nSource content:\n${content || question || ''}`, signal: controller.signal });
      return { text: response.text, model: response.model, provider: response.provider, responseId: response.rawId };
    })
  };
}

const service = createAiService({ discoverModel: createModelDiscovery() });
export const { scanImage, scanFile, scanText, aiAction } = service;
