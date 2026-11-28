import { auth } from '../firebase';
import {
  ChatTurn,
  ExtractionResponse,
  HouseholdExtractionResponse,
  UiLanguage,
  VisitType,
} from '../types';

export interface RetryProgressInfo {
  attempt: number; // Next attempt number (e.g. 2)
  maxAttempts: number; // Total attempts (e.g. 4)
  delayMs: number;
  reason: string;
}

export interface RetryRequestOptions {
  maxRetries?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  signal?: AbortSignal;
  onRetry?: (info: RetryProgressInfo) => void;
}

export async function fetchServerAiStatus(): Promise<{ aiConfigured: boolean }> {
  try {
    const res = await fetch('/api/health');
    if (!res.ok) return { aiConfigured: false };
    const data = (await res.json()) as { aiConfigured?: boolean };
    return { aiConfigured: Boolean(data.aiConfigured) };
  } catch {
    return { aiConfigured: false };
  }
}

async function getAuthHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  const user = auth.currentUser;
  if (user) {
    const token = await user.getIdToken();
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

function sleepWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Request cancelled.', 'AbortError'));
      return;
    }
    const timer = window.setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      window.clearTimeout(timer);
      reject(new DOMException('Request cancelled.', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function isRetryableStatus(status: number, bodyRetryable?: boolean): boolean {
  return Boolean(bodyRetryable) || status === 429 || status === 502 || status === 503 || status === 504;
}

async function postJsonWithBackoff<T>(
  url: string,
  body: unknown,
  fallbackErrorLabel: string,
  options: RetryRequestOptions = {}
): Promise<T> {
  const maxRetries = options.maxRetries ?? 3;
  const baseDelayMs = options.baseDelayMs ?? 2000;
  const maxDelayMs = options.maxDelayMs ?? 12000;
  const maxAttempts = maxRetries + 1;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    if (options.signal?.aborted) {
      throw new DOMException('Request cancelled.', 'AbortError');
    }

    const headers = await getAuthHeaders();
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
        signal: options.signal,
      });

      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        return data as T;
      }

      if (data?.code === 'API_KEY_NOT_CONFIGURED') {
        throw new Error(
          data.error ||
            'API key not configured. Please configure your GEMINI_API_KEY to enable this feature.'
        );
      }

      if (res.status === 401 && !auth.currentUser) {
        throw new Error(
          'Please sign in with Google to use cloud AI voice features, or continue with manual entry in Local Demo Mode.'
        );
      }

      const retryable = isRetryableStatus(res.status, data?.retryable);
      if (!retryable || attempt === maxAttempts - 1) {
        throw new Error(data.error || `${fallbackErrorLabel} (HTTP ${res.status})`);
      }

      const headerRetryAfterSec = Number(res.headers.get('Retry-After'));
      const bodyRetryAfterSec = Number(data?.retryAfterSec);
      const suggestedSec =
        Number.isFinite(bodyRetryAfterSec) && bodyRetryAfterSec > 0
          ? bodyRetryAfterSec
          : Number.isFinite(headerRetryAfterSec) && headerRetryAfterSec > 0
            ? headerRetryAfterSec
            : 0;

      const expCap = Math.min(maxDelayMs, baseDelayMs * Math.pow(2, attempt));
      const jittered = Math.round(expCap * 0.7 + Math.random() * expCap * 0.3);
      const delayMs = suggestedSec > 0 ? Math.max(jittered, suggestedSec * 1000) : jittered;

      options.onRetry?.({
        attempt: attempt + 2,
        maxAttempts,
        delayMs,
        reason: res.status === 429 ? 'Rate limit reached' : 'High AI API demand',
      });

      await sleepWithAbort(delayMs, options.signal);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw err;
      }
      // Retry genuine network glitches (TypeError: Failed to fetch) with exponential backoff
      const isNetworkErr = err instanceof TypeError;
      if (!isNetworkErr || attempt === maxAttempts - 1) {
        throw err;
      }
      const expCap = Math.min(maxDelayMs, baseDelayMs * Math.pow(2, attempt));
      const delayMs = Math.round(expCap * 0.7 + Math.random() * expCap * 0.3);
      options.onRetry?.({
        attempt: attempt + 2,
        maxAttempts,
        delayMs,
        reason: 'Temporary network interruption',
      });
      await sleepWithAbort(delayMs, options.signal);
    }
  }

  throw new Error(fallbackErrorLabel);
}

export interface TranscribeContextOptions extends RetryRequestOptions {
  visitType?: VisitType;
  beneficiaryName?: string;
  excludeModels?: string[];
}

export async function transcribeAudioClip(
  audioBase64: string,
  mimeType: string,
  options?: TranscribeContextOptions
): Promise<{ transcript: string; modelUsed?: string; attemptsUsed?: number }> {
  const { visitType, beneficiaryName, excludeModels, ...retryOpts } = options || {};
  const data = await postJsonWithBackoff<{
    transcript?: string;
    modelUsed?: string;
    attemptsUsed?: number;
  }>(
    '/api/voice/transcribe',
    {
      audioBase64,
      mimeType,
      ...(visitType ? { visitType } : {}),
      ...(beneficiaryName ? { beneficiaryName } : {}),
      ...(excludeModels && excludeModels.length > 0 ? { excludeModels } : {}),
    },
    'Transcription failed',
    {
      maxRetries: 3,
      baseDelayMs: 2000,
      maxDelayMs: 12000,
      ...retryOpts,
    }
  );
  return {
    transcript: typeof data.transcript === 'string' ? data.transcript : '',
    modelUsed: data.modelUsed,
    attemptsUsed: data.attemptsUsed,
  };
}

export async function extractVisitInformation(
  payload: {
    visitType: VisitType;
    transcript: string;
    existingFields: Record<string, string>;
    skippedFields: string[];
    conversationHistory: ChatTurn[];
    beneficiaryContext: {
      name: string;
      age: number;
      ageUnit: string;
      village: string;
      householdId: string;
      mcpCardNumber?: string;
      lmpDate?: string;
      eddDate?: string;
    };
    uiLanguage: UiLanguage;
  },
  options?: RetryRequestOptions
): Promise<ExtractionResponse> {
  return postJsonWithBackoff<ExtractionResponse>(
    '/api/voice/extract',
    payload,
    'AI extraction failed',
    {
      maxRetries: 2,
      baseDelayMs: 2000,
      maxDelayMs: 10000,
      ...options,
    }
  );
}

export async function extractHouseholdMultiBeneficiaries(
  payload: {
    transcript: string;
    uiLanguage: UiLanguage;
  },
  options?: RetryRequestOptions
): Promise<HouseholdExtractionResponse> {
  return postJsonWithBackoff<HouseholdExtractionResponse>(
    '/api/voice/extract-household',
    payload,
    'Household AI analysis failed',
    {
      maxRetries: 2,
      baseDelayMs: 2000,
      maxDelayMs: 10000,
      ...options,
    }
  );
}

export async function synthesizeAssistantSpeech(text: string): Promise<string> {
  const data = await postJsonWithBackoff<{ audioBase64: string; mimeType?: string }>(
    '/api/voice/tts',
    { text },
    'Speech synthesis failed',
    {
      maxRetries: 1,
      baseDelayMs: 1500,
      maxDelayMs: 4000,
    }
  );
  return `data:${data.mimeType || 'audio/wav'};base64,${data.audioBase64}`;
}

