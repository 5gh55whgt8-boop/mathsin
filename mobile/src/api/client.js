import { getToken, setToken, clearToken } from './tokenStore';

import axios from 'axios';
import AsyncStorage from '@react-native-async-storage/async-storage';

const productionApiUrl = 'https://mathlens-ai-api-bhasker.onrender.com/api';
const configuredApiUrl = typeof process.env.EXPO_PUBLIC_API_URL === 'string'
  ? process.env.EXPO_PUBLIC_API_URL.trim()
  : '';

export function normalizeApiUrl(value) {
  const trimmed = String(value || '').trim().replace(/\/+$/, '');
  if (!trimmed) return productionApiUrl;
  const withoutApiSuffix = trimmed.replace(/(?:\/api)+$/i, '');
  return `${withoutApiSuffix}/api`;
}

export const API_BASE_URL = normalizeApiUrl(configuredApiUrl || productionApiUrl);

// Scan uploads override this timeout to allow for multi-page recognition.
export const api = axios.create({ baseURL: API_BASE_URL, timeout: 120000 });
api.interceptors.request.use(async config => {
  const token = await getToken();
  if (token && !config.headers.Authorization) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

let expiredSessionHandler = () => {};
export function onSessionExpired(handler) { expiredSessionHandler = handler; return () => { expiredSessionHandler = () => {}; }; }
api.interceptors.response.use(response => response, async error => {
  if (error.response?.status === 401 && error.config?.headers?.Authorization) {
    const token = await getToken();
    if (error.config.headers.Authorization === 'Bearer ' + token) {
      await clearToken();
      await AsyncStorage.removeItem('user');
      expiredSessionHandler();
    }
  }
  return Promise.reject(error);
});

export function describeApiFailure(error, operation) {
  const status = error?.response?.status;
  const serverMessage = typeof error?.response?.data?.error === 'string'
    ? error.response.data.error.trim()
    : '';
  if (serverMessage && status >= 400 && (status < 500 || error?.response?.data?.code?.startsWith('VISUAL_'))) return serverMessage;
  if (status === 413) return `${operation} could not continue because this file is too large. Please choose a file smaller than 20 MB.`;
  if (status === 408 || error?.code === 'ECONNABORTED') return `${operation} took too long. Please try a smaller image or try again.`;
  if (status === 404) {
    return operation.toLowerCase().includes('sync')
      ? 'The connected API does not support scan synchronization. Reinstall the latest app build and redeploy the latest MathLens API, then try again.'
      : operation.toLowerCase().includes('pdf')
        ? 'PDF creation is not available on the connected server. Update the app or redeploy the latest MathLens API, then try again.'
      : `${operation} failed because the requested item was not found.`;
  }
  if (status === 401) return 'Your session has expired. Please sign in again.';
  if (status === 403) return `${operation} is not available for this account.`;
  if (status === 402) return `${operation} failed: your scan allowance has ended. Choose a plan to continue.`;
  if (status === 400 || status === 422) return `${operation} could not be completed. Please check the selected file and try again.`;
  if (status >= 500) {
    if (error?.response?.data?.code === 'OCR_PROVIDER_QUOTA') {
      return `${operation} failed because all configured Gemini keys are temporarily out of quota. Try again after the quota window resets.`;
    }
    if (error?.response?.data?.code === 'OCR_PROVIDER_UNAVAILABLE') {
      return `${operation} failed because all configured Gemini models or keys were unavailable. Verify the deployed Gemini configuration and try again.`;
    }
    return `${operation} is temporarily unavailable. Please try again in a moment.`;
  }
  if (!error?.response) return `${operation} failed: backend is unreachable or the network is unavailable`;
  return `${operation} could not be completed. Please try again.`;
}

const PENDING_LOCAL_SCANS_KEY = '@mathlens/pending-local-scans';

function syncId(scan) {
  return scan.localSyncId || `local-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

async function queueKey() {
  const user = JSON.parse(await AsyncStorage.getItem('user') || 'null');
  if (!user?.id) throw new Error('Sign in to sync your local scans.');
  return PENDING_LOCAL_SCANS_KEY + ':' + user.id;
}

let queueWork = Promise.resolve();
function queueTransaction(work) {
  const next = queueWork.catch(() => {}).then(work);
  queueWork = next;
  return next;
}
async function readPendingLocalScans(key) {
  const raw = await AsyncStorage.getItem(key);
  if (!raw) return [];
  try { const scans = JSON.parse(raw); return Array.isArray(scans) ? scans : []; }
  catch { return []; }
}
export async function queueLocalScan(scan) {
  const ownerKey = await queueKey();
  if (scan.ownerKey && scan.ownerKey !== ownerKey) throw new Error('This scan belongs to another account.');
  const queued = { ...scan, ownerKey, localSyncId: syncId(scan) };
  await queueTransaction(async () => {
    const scans = await readPendingLocalScans(ownerKey);
    const next = scans.filter(item => item.localSyncId !== queued.localSyncId);
    next.push(queued);
    if (next.length > 50) throw new Error('Sync your pending scans before adding more.');
    await AsyncStorage.setItem(ownerKey, JSON.stringify(next));
  });
  return queued;
}
async function removeQueuedLocalScan(localSyncId, ownerKey) {
  await queueTransaction(async () => {
    const next = (await readPendingLocalScans(ownerKey)).filter(item => item.localSyncId !== localSyncId);
    if (next.length) await AsyncStorage.setItem(ownerKey, JSON.stringify(next));
    else await AsyncStorage.removeItem(ownerKey);
  });
}

function retryableSyncError(error) {
  const status = error?.response?.status;
  return !error?.response || status === 408 || status === 429 || status >= 500;
}

export async function syncLocalScan(scan, { queueOnFailure = true } = {}) {
  const queued = await queueLocalScan(scan);
  const payload = {
    ownerId: queued.ownerKey.split(':').pop(),
    local: true,
    sourceType: 'image',
    provider: 'ML Kit',
    model: queued.model || 'On-device Text Recognition',
    title: queued.title,
    plainText: queued.plainText,
    markdown: queued.markdown,
    latex: queued.latex,
    blocks: queued.blocks,
    questions: queued.questions,
    warnings: queued.warnings,
    localSyncId: queued.localSyncId,
  };
  const requestToken = await getToken();
  let lastError;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const { data } = await api.post('/scans/local', payload, { headers: { Authorization: 'Bearer ' + requestToken } });
      await removeQueuedLocalScan(queued.localSyncId, queued.ownerKey);
      return data.scan;
    } catch (error) {
      lastError = error;
      if (!retryableSyncError(error) || attempt === 2) break;
      await new Promise(resolve => setTimeout(resolve, 750 * (attempt + 1)));
    }
  }
  lastError.localSyncId = queued.localSyncId;
  throw lastError;
}

let flushing = false;
export async function flushPendingLocalScans() {
  if (flushing) return;
  flushing = true;
  try {
  const key = await queueKey();
  const pending = await readPendingLocalScans(key);
  for (const scan of pending) {
    if (await queueKey() !== key) break;
    try {
      await syncLocalScan(scan, { queueOnFailure: false });
    } catch (error) {
      if (!retryableSyncError(error)) break;
      break;
    }
  }
  } finally { flushing = false; }
}
