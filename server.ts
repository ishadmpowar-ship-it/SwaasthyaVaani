import 'dotenv/config';
import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, Type, ThinkingLevel } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

// Load public Firebase client config solely to verify Firebase ID tokens via Identity Toolkit
let firebaseApiKey = '';
try {
  const fbConfigPath = path.resolve(__dirname, 'firebase-applet-config.json');
  if (fs.existsSync(fbConfigPath)) {
    const parsed = JSON.parse(fs.readFileSync(fbConfigPath, 'utf-8'));
    firebaseApiKey = typeof parsed.apiKey === 'string' ? parsed.apiKey : '';
  }
} catch (err) {
  console.warn('Could not read firebase-applet-config.json for token verification:', err);
}

const PLACEHOLDER_API_KEYS = new Set([
  '',
  'MY_GEMINI_API_KEY',
  'your_gemini_api_key_here',
  'YOUR_GEMINI_API_KEY',
]);

function isGeminiConfigured(): boolean {
  const key = (process.env.GEMINI_API_KEY || '').trim();
  return key.length > 0 && !PLACEHOLDER_API_KEYS.has(key);
}

function requireGeminiKey(_req: Request, res: Response, next: NextFunction) {
  if (!isGeminiConfigured()) {
    res.status(503).json({
      error:
        'API key not configured. Please configure your GEMINI_API_KEY environment variable to enable AI voice features.',
      code: 'API_KEY_NOT_CONFIGURED',
      retryable: false,
    });
    return;
  }
  next();
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!isGeminiConfigured()) {
    throw new Error('API key not configured. Please configure your GEMINI_API_KEY to enable this feature.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

interface AuthedRequest extends Request {
  user?: {
    uid: string;
    email: string;
    emailVerified: boolean;
  };
}

// Verify Firebase ID token via Google Identity Toolkit REST endpoint (no Admin SDK IAM needed)
async function verifyFirebaseToken(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Authentication required. Please sign in.' });
      return;
    }
    const idToken = authHeader.slice(7).trim();
    if (!idToken || idToken.length > 4096) {
      res.status(401).json({ error: 'Invalid authentication token.' });
      return;
    }
    if (!firebaseApiKey) {
      res.status(500).json({ error: 'Firebase configuration missing on server.' });
      return;
    }

    const verifyRes = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseApiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      }
    );

    if (!verifyRes.ok) {
      res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
      return;
    }

    const data = (await verifyRes.json()) as {
      users?: Array<{ localId?: string; email?: string; emailVerified?: boolean }>;
    };
    const user = data.users?.[0];
    if (!user?.localId) {
      res.status(401).json({ error: 'Unable to verify user identity.' });
      return;
    }

    req.user = {
      uid: user.localId,
      email: user.email || '',
      emailVerified: Boolean(user.emailVerified),
    };
    next();
  } catch (err) {
    console.error('Auth verification error:', err);
    res.status(401).json({ error: 'Authentication verification failed.' });
  }
}

const VISIT_FIELD_SPEC: Record<string, string> = {
  pregnancy_anc: `
- gestationalWeeks: Pregnancy duration in weeks (number or short text e.g. "28 weeks")
- lmpDate: Last Menstrual Period date (YYYY-MM-DD or clear text if known)
- eddDate: Expected Date of Delivery (YYYY-MM-DD or clear text if known)
- lastAncDate: Date or timing of last ANC check-up
- nextAncDate: Date or timing of next scheduled ANC appointment
- mcpCardStatus: MCP (Mother and Child Protection) card status / number / updated status
- hemoglobin: Hemoglobin value in g/dL (e.g. "9.8 g/dL")
- bloodPressure: Blood pressure reading (e.g. "130/85 mmHg")
- weightKg: Mother's weight in kg (e.g. "54 kg")
- ifaStatus: Iron-Folic Acid (IFA) tablets received, quantity, and adherence
- tdVaccination: Tetanus-Diphtheria (Td-1, Td-2, Td-Booster) status
- reportedSymptoms: Any symptoms or maternal danger signs reported (swelling, severe headache, blurred vision, bleeding, dizziness, fatigue, fever, reduced fetal movements, etc.)
- counsellingGiven: Nutrition, rest, danger signs, iron intake, or hygiene counselling given
- birthPreparedness: Identified delivery hospital, emergency transport, blood donor, savings/JSY readiness
- followUpPlan: Follow-up visit timing or PHC/ANM referral plan
- additionalNotes: Optional catch-all for any extra spoken details, context, or observations that do not fit the fields above`,
  newborn_child: `
- childAge: Age of newborn/child (days or months)
- breastfeedingStatus: Exclusive breastfeeding / feeding frequency / latch issues
- weightKg: Weight measured in kg (e.g. "2.3 kg")
- temperatureC: Temperature measured in °C or °F (e.g. "38.2 °C")
- cordAndSkinCheck: Umbilical cord condition, warmth, skin/eye check, jaundice
- dangerSigns: Poor feeding, fever, hypothermia, fast breathing, chest indrawing, lethargy, convulsions, pus
- counsellingGiven: Thermal care, KMC, exclusive breastfeeding, hygiene, danger sign awareness
- followUpPlan: Next HBNC visit date or referral needed
- additionalNotes: Optional catch-all for any extra spoken details, context, or observations that do not fit the fields above`,
  vaccination: `
- childOrMotherAge: Age of child or pregnancy stage
- vaccinesDue: Vaccines currently due (BCG, OPV, Pentavalent, Rotavirus, PCV, MR, DPT, Td, etc.)
- dosesReceived: Doses received today or recently confirmed
- missedDoses: Any missed or overdue vaccine doses
- missedDoseReason: Reason for missed doses (illness, travel, stock-out, fear of fever, unaware)
- adverseReactions: Any AEFI or post-vaccination fever/swelling reported
- nextAppointmentDate: Next immunization session / VHND date
- mcpCardUpdated: Whether immunization entry was updated in MCP card
- additionalNotes: Optional catch-all for any extra spoken details, context, or observations that do not fit the fields above`,
  general_home: `
- householdObservations: General household health, sanitation, drinking water, nutrition observations
- reportedSymptoms: Any fever, cough, diarrhea, weakness, BP/sugar or other symptoms reported
- counsellingGiven: Health education / preventive counselling provided
- servicesProvided: Services rendered (ORS preparation, BP check referral, family planning info, etc.)
- referralDetails: Whether referral to Sub-Centre / PHC / CHC is advised and reason
- followUpPlan: Next follow-up date and action
- additionalNotes: Optional catch-all for any extra spoken details, context, or observations that do not fit the fields above`,
  birth_death: `
- eventType: Type of vital event ("Live Birth", "Stillbirth", "Neonatal Death", "Maternal Death", or "General Death")
- eventDate: Date (and time if known) of birth or death
- eventPlace: Place of birth or death (Home, Sub-Centre, PHC, CHC, District/Private Hospital, Transit)
- personDetails: Newborn sex & birth weight (for birth) OR deceased person's name, age, gender & relation to household (for death)
- reportedCauseOrDelivery: Delivery type/outcome (Normal/C-section, cried at birth) OR reported symptoms/circumstances of death (never diagnose, document family/record report)
- registrationStatus: Civil registration (CRS) / Gram Panchayat / PHC birth or death registration & certificate status
- followUpPlan: Next action (HBNC home visits for newborn birth, or 24-hour ANM/PHC MO notification for maternal/infant/stillbirth death)
- additionalNotes: Optional catch-all for any extra spoken details, context, or observations that do not fit the fields above`,
};

const ALLOWED_AUDIO_MIMES = new Set([
  'audio/webm',
  'audio/mp4',
  'audio/wav',
  'audio/ogg',
  'audio/mpeg',
  'audio/mp3',
  'audio/aac',
]);

interface RetryOptions {
  label: string;
  maxRetries: number;
  baseDelayMs: number;
  maxDelayMs: number;
  timeoutMs: number;
}

// Lightweight in-memory model health cooldown so models experiencing 503/429 spikes
// are temporarily deprioritized behind healthier free-tier fallbacks.
const MODEL_COOLDOWN_MS = 45_000;
const modelCooldownUntil = new Map<string, number>();

function markModelOverloaded(model: string) {
  modelCooldownUntil.set(model, Date.now() + MODEL_COOLDOWN_MS);
}

function markModelHealthy(model: string) {
  modelCooldownUntil.delete(model);
}

function orderModelsByHealth(models: string[]): string[] {
  const now = Date.now();
  const healthy: string[] = [];
  const cooling: string[] = [];
  for (const model of models) {
    const until = modelCooldownUntil.get(model) ?? 0;
    if (until > now) {
      cooling.push(model);
    } else {
      modelCooldownUntil.delete(model);
      healthy.push(model);
    }
  }
  return [...healthy, ...cooling];
}

function extractRetryAfterMs(err: unknown): number | null {
  const raw = err instanceof Error ? err.message : String(err);
  const retryDelayMatch = raw.match(/retryDelay["']?\s*[:=]\s*["']?(\d+(?:\.\d+)?)s/i);
  if (retryDelayMatch) {
    const sec = Number(retryDelayMatch[1]);
    if (Number.isFinite(sec) && sec > 0) return Math.min(15_000, Math.round(sec * 1000));
  }
  const retryAfterMatch = raw.match(/retry[- ]?after["']?\s*[:=]\s*["']?(\d+)/i);
  if (retryAfterMatch) {
    const sec = Number(retryAfterMatch[1]);
    if (Number.isFinite(sec) && sec > 0) return Math.min(15_000, sec * 1000);
  }
  return null;
}

function isAuthOrConfigError(err: unknown): boolean {
  const status = (err as { status?: number; code?: number })?.status ?? (err as { code?: number })?.code;
  if (status === 401 || status === 403) return true;
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return (
    msg.includes('api_key') ||
    msg.includes('api key') ||
    msg.includes('permission_denied') ||
    msg.includes('unauthenticated') ||
    msg.includes('403')
  );
}

function isTransientGeminiError(err: unknown): boolean {
  const status = (err as { status?: number; code?: number })?.status ?? (err as { code?: number })?.code;
  if (status === 503 || status === 429 || status === 500 || status === 502 || status === 504) {
    return true;
  }
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return (
    msg.includes('503') ||
    msg.includes('502') ||
    msg.includes('504') ||
    msg.includes('unavailable') ||
    msg.includes('high demand') ||
    msg.includes('overloaded') ||
    msg.includes('temporarily') ||
    msg.includes('429') ||
    msg.includes('resource_exhausted') ||
    msg.includes('deadline_exceeded') ||
    msg.includes('internal') ||
    msg.includes('econnreset') ||
    msg.includes('etimedout') ||
    msg.includes('timeout') ||
    msg.includes('fetch failed') ||
    msg.includes('socket hang up')
  );
}

function formatFriendlyGeminiError(
  err: unknown,
  fallbackMessage: string
): { status: number; message: string; retryable: boolean; retryAfterSec?: number } {
  const raw = err instanceof Error ? err.message : String(err);
  if (isAuthOrConfigError(err)) {
    return {
      status: 403,
      message: 'AI API key error. Please verify GEMINI_API_KEY in Settings > Secrets.',
      retryable: false,
    };
  }
  if (isTransientGeminiError(err)) {
    const suggestedMs = extractRetryAfterMs(err);
    const retryAfterSec = suggestedMs ? Math.max(2, Math.ceil(suggestedMs / 1000)) : 4;
    return {
      status: 503,
      message:
        'The AI service is currently experiencing high demand. Your recording is preserved—automatic retries ran and you can tap Retry Transcribe in a moment.',
      retryable: true,
      retryAfterSec,
    };
  }
  return { status: 500, message: raw || fallbackMessage, retryable: false };
}

async function runWithTimeout<T>(fn: () => Promise<T>, timeoutMs: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    return await Promise.race([
      fn(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error(`${label} timed out after ${Math.round(timeoutMs / 1000)}s (504 DEADLINE_EXCEEDED)`));
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function executeWithExponentialBackoff<T>(
  fn: () => Promise<T>,
  options: RetryOptions
): Promise<{ result: T; attempts: number }> {
  let lastErr: unknown;
  const totalAttempts = options.maxRetries + 1;

  for (let attempt = 0; attempt < totalAttempts; attempt++) {
    try {
      const result = await runWithTimeout(fn, options.timeoutMs, options.label);
      return { result, attempts: attempt + 1 };
    } catch (err) {
      lastErr = err;
      const transient = isTransientGeminiError(err);
      if (!transient || attempt === totalAttempts - 1) {
        throw err;
      }

      const serverRetryAfter = extractRetryAfterMs(err);
      const exponentialCap = Math.min(options.maxDelayMs, options.baseDelayMs * Math.pow(2, attempt));
      // Decorrelated jitter between 60% and 100% of exponential cap to avoid thundering herd
      const jitteredDelay = Math.round(exponentialCap * 0.6 + Math.random() * exponentialCap * 0.4);
      const delayMs = serverRetryAfter ? Math.max(jitteredDelay, serverRetryAfter) : jitteredDelay;

      console.warn(
        `[${options.label}] Transient error on attempt ${attempt + 1}/${totalAttempts}; backing off ${delayMs}ms:`,
        err instanceof Error ? err.message : String(err)
      );
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }

  throw lastErr;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '12mb' }));

  // Health check (reports optional AI availability without exposing secrets)
  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'SwasthyaVaani',
      aiConfigured: isGeminiConfigured(),
    });
  });

  function cleanAndValidateTranscript(raw: string): string {
    let text = raw
      .replace(/^```(?:text|txt)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
    if (
      (text.startsWith('"') && text.endsWith('"')) ||
      (text.startsWith("'") && text.endsWith("'"))
    ) {
      text = text.slice(1, -1).trim();
    }
    const lower = text.toLowerCase();
    // Reject silence-only placeholders or accidental prompt-echo responses
    if (
      !text ||
      /^[\[\(\s._\-–—…]*((silence|no speech|inaudible|unintelligible|music|noise|blank_audio|none|empty)[\]\)\s._\-–—…]*)+$/i.test(
        text
      ) ||
      lower.includes('transcribe this audio verbatim') ||
      lower.includes('output only the spoken transcript') ||
      lower.includes('write marathi and hindi words in devanagari')
    ) {
      return '';
    }
    return text;
  }

  // 1. Server-Side Audio Transcription with exponential backoff, per-attempt timeout, tailored multilingual prompts & adaptive model health ordering
  app.post('/api/voice/transcribe', requireGeminiKey, verifyFirebaseToken, async (req: AuthedRequest, res: Response) => {
    try {
      const { audioBase64, mimeType, beneficiaryName, visitType, excludeModels } = req.body ?? {};
      if (typeof audioBase64 !== 'string' || audioBase64.length < 20 || audioBase64.length > 10_500_000) {
        res.status(400).json({ error: 'Valid audio recording is required (max ~7MB).' });
        return;
      }

      const rawMime = typeof mimeType === 'string' ? mimeType.split(';')[0].trim().toLowerCase() : 'audio/wav';
      const cleanMime = ALLOWED_AUDIO_MIMES.has(rawMime) ? rawMime : 'audio/wav';

      const safeBeneficiaryName =
        typeof beneficiaryName === 'string'
          ? beneficiaryName.replace(/[\r\n<>`"]/g, '').trim().slice(0, 60)
          : '';
      const safeVisitType = typeof visitType === 'string' && VISIT_FIELD_SPEC[visitType] ? visitType : '';
      const excludedSet = new Set<string>(
        Array.isArray(excludeModels)
          ? excludeModels.filter((m): m is string => typeof m === 'string')
          : []
      );

      const ai = getGeminiClient();
      const audioPart = {
        inlineData: {
          mimeType: cleanMime,
          data: audioBase64,
        },
      };

      const nameHint = safeBeneficiaryName
        ? ` The beneficiary on screen is "${safeBeneficiaryName}" (use only if actually spoken).`
        : '';
      const visitHint = safeVisitType ? ` Context: ${safeVisitType.replace('_', ' ')} home visit in India.` : '';

      // Concise, ASR-optimized prompt for dedicated gemini-3.5-transcribe
      const asrPrompt = `Transcribe this audio verbatim in the exact languages spoken (Hindi, Marathi, Tamil, Telugu, Malayalam, Punjabi, Gujarati, and English naturally mixed). Write each Indian language in its native script (Devanagari for Hindi/Marathi, Tamil, Telugu, Malayalam, Gurmukhi for Punjabi, Gujarati); keep English words, numbers, and medical abbreviations (ANC, IFA, Td, MCP, Hb, BP, LMP, EDD, ORS, BCG, OPV, Pentavalent, PHC, ANM, ASHA, KMC, HBNC, VHND) in English.${visitHint}${nameHint} Output only the spoken words.`;

      // Rich multimodal system instruction for gemini-4-hydrogen & gemini-3.1-flash-lite
      const multimodalSystemInstruction = [
        'You are an accurate verbatim speech-to-text transcriber for Indian ASHA and ANM frontline health workers.',
        'Speakers naturally switch between Hindi, Marathi, Tamil, Telugu, Malayalam, Punjabi, Gujarati, and English within the same sentence.',
        'STRICT RULES:',
        '1. Transcribe EVERY spoken word verbatim in the exact language spoken. NEVER translate between Indian languages or into English.',
        '2. Write each Indian language in its native script (Devanagari for Hindi/Marathi, Tamil script for Tamil, Telugu script for Telugu, Malayalam script for Malayalam, Gurmukhi script for Punjabi, Gujarati script for Gujarati). Write English words, numbers (e.g. 28, 9.8, 130/85, 30), and clinical abbreviations (ANC, IFA, Td, MCP, Hb, BP, LMP, EDD, ORS, BCG, OPV, Pentavalent, Rotavirus, PHC, ANM, ASHA, KMC, HBNC, VHND) in standard English/digits.',
        '3. Pay close attention to Indian names, villages, pregnancy weeks, dates, blood pressure, hemoglobin, temperature, weight, and tablet counts.',
        '4. If the audio is silent or has no intelligible speech, output an empty string. Never invent words or repeat instructions.',
        '5. Output ONLY the plain transcript text with no labels, quotes, or markdown.',
      ].join('\n');

      // Order: multimodal gemini-4-hydrogen first for mixed Marathi/Hindi/English medical terminology,
      // with dedicated gemini-3.5-transcribe and high-throughput gemini-3.1-flash-lite as automatic failover & alternate models.
      const baseModels = ['gemini-4-hydrogen', 'gemini-3.5-transcribe', 'gemini-3.1-flash-lite'];
      const preferredModels = baseModels.filter((m) => !excludedSet.has(m));
      const deprioritizedModels = baseModels.filter((m) => excludedSet.has(m));
      const candidateModels = [
        ...orderModelsByHealth(preferredModels),
        ...orderModelsByHealth(deprioritizedModels),
      ];

      let transcript = '';
      let modelUsed = '';
      let totalAttempts = 0;
      const modelsAttempted: string[] = [];
      let lastError: unknown = null;

      for (const modelName of candidateModels) {
        modelsAttempted.push(modelName);
        try {
          const isDedicatedAsr = modelName === 'gemini-3.5-transcribe';
          const { result, attempts } = await executeWithExponentialBackoff(
            () =>
              isDedicatedAsr
                ? ai.models.generateContent({
                    model: modelName,
                    contents: { parts: [audioPart, { text: asrPrompt }] },
                  })
                : ai.models.generateContent({
                    model: modelName,
                    contents: [
                      {
                        role: 'user',
                        parts: [
                          audioPart,
                          {
                            text: `Transcribe the spoken audio verbatim.${visitHint}${nameHint}`,
                          },
                        ],
                      },
                    ],
                    config: {
                      systemInstruction: multimodalSystemInstruction,
                      temperature: 0,
                    },
                  }),
            {
              label: `transcribe:${modelName}`,
              maxRetries: 2,
              baseDelayMs: 900,
              maxDelayMs: 5000,
              timeoutMs: 25_000,
            }
          );
          totalAttempts += attempts;
          const cleaned = cleanAndValidateTranscript(result.text ?? '');
          markModelHealthy(modelName);
          if (cleaned) {
            transcript = cleaned;
            modelUsed = modelName;
            break;
          }
          console.warn(`[transcribe:${modelName}] Returned empty or invalid transcript; trying next model.`);
        } catch (err) {
          lastError = err;
          if (isAuthOrConfigError(err)) {
            throw err;
          }
          if (isTransientGeminiError(err)) {
            markModelOverloaded(modelName);
          }
          console.warn(
            `[transcribe:${modelName}] Exhausted retries; failing over to next model:`,
            err instanceof Error ? err.message : String(err)
          );
        }
      }

      if (!transcript && lastError) {
        const formatted = formatFriendlyGeminiError(lastError, 'Audio transcription failed.');
        if (formatted.retryable && formatted.retryAfterSec) {
          res.setHeader('Retry-After', String(formatted.retryAfterSec));
        }
        res.status(formatted.status).json({
          error: formatted.message,
          retryable: formatted.retryable,
          retryAfterSec: formatted.retryAfterSec,
          modelsAttempted,
          totalAttempts,
        });
        return;
      }

      res.json({ transcript, modelUsed, attemptsUsed: totalAttempts });
    } catch (err: unknown) {
      console.error('Transcription error:', err);
      const formatted = formatFriendlyGeminiError(err, 'Audio transcription failed.');
      if (formatted.retryable && formatted.retryAfterSec) {
        res.setHeader('Retry-After', String(formatted.retryAfterSec));
      }
      res.status(formatted.status).json({
        error: formatted.message,
        retryable: formatted.retryable,
        retryAfterSec: formatted.retryAfterSec,
      });
    }
  });

  // 2. Structured Extraction, Contradiction Detection & Single Follow-Up Question (exponential backoff + model failover)
  app.post('/api/voice/extract', requireGeminiKey, verifyFirebaseToken, async (req: AuthedRequest, res: Response) => {
    try {
      const {
        visitType,
        transcript,
        existingFields = {},
        skippedFields = [],
        conversationHistory = [],
        beneficiaryContext = {},
        uiLanguage = 'en',
      } = req.body ?? {};

      if (typeof visitType !== 'string' || !VISIT_FIELD_SPEC[visitType]) {
        res.status(400).json({ error: 'Invalid visitType.' });
        return;
      }
      if (typeof transcript !== 'string' || transcript.trim().length < 2 || transcript.length > 12000) {
        res.status(400).json({ error: 'Transcript must be between 2 and 12000 characters.' });
        return;
      }

      const ai = getGeminiClient();

      const langInstructionMap: Record<string, string> = {
        hi: 'Respond in simple, polite Hindi (Devanagari) mixed with familiar medical terms (e.g. ANC, IFA, MCP).',
        mr: 'Respond in simple, polite Marathi (Devanagari) mixed with familiar medical terms (e.g. ANC, IFA, MCP).',
        ta: 'Respond in simple, polite Tamil (தமிழ்) mixed with familiar medical terms (e.g. ANC, IFA, MCP).',
        te: 'Respond in simple, polite Telugu (తెలుగు) mixed with familiar medical terms (e.g. ANC, IFA, MCP).',
        ml: 'Respond in simple, polite Malayalam (മലയാളം) mixed with familiar medical terms (e.g. ANC, IFA, MCP).',
        pa: 'Respond in simple, polite Punjabi (Gurmukhi / ਪੰਜਾਬੀ) mixed with familiar medical terms (e.g. ANC, IFA, MCP).',
        gu: 'Respond in simple, polite Gujarati (ગુજરાતી) mixed with familiar medical terms (e.g. ANC, IFA, MCP).',
      };
      const langInstruction =
        langInstructionMap[String(uiLanguage)] ||
        'Respond in clear, simple English (mirroring local terms gently if helpful).';

      const systemInstruction = `You are SwasthyaVaani, a warm, careful AI documentation assistant for ASHA and ANM frontline health workers in India.

CORE RULES:
1. AUTOMATIC MULTILINGUAL UNDERSTANDING: Understand Hindi, Marathi, Tamil, Telugu, Malayalam, Punjabi, Gujarati, English, and natural mid-sentence code-switching automatically. Preserve medical terminology (ANC, IFA, Td, MCP, Hb, BP, EDD, LMP, ORS, BCG, OPV, Pentavalent, VHND, HBNC, PHC) accurately.
2. NEVER INVENT OR GUESS DATA: Extract ONLY information explicitly stated in the transcript or conversation. If a clinical number, date, name, pregnancy duration, or medicine quantity is unclear, ambiguous, or marked [unclear: ...], put it in uncertainSegments and ask the worker to confirm/repeat instead of guessing.
3. DETECT CONTRADICTIONS: Carefully compare new statements against existingFields, beneficiaryContext, AND within the transcript itself (for example: two different pregnancy week counts, LMP vs weeks mismatch, conflicting IFA tablet quantities, conflicting dates or weights). Report every conflict in contradictions[] and ask the worker which value is correct!
4. SOURCE ATTRIBUTION: For every extracted field, assign the most accurate sourceAttribution:
   - "beneficiary_reported" (symptom, adherence, history told by beneficiary/family)
   - "asha_recorded" (observation, counselling, supplies given, or follow-up planned by ASHA worker)
   - "clinician_measured" (BP, Hb, weight, temperature, or clinical exam done by ANM/doctor/PHC)
   - "health_record_copied" (details read from MCP card, immunization register, or hospital slip)
5. ONE FOLLOW-UP QUESTION AT A TIME: Identify missing important fields for the visit type, excluding any already captured in existingFields OR listed in skippedFields. Never ask repeatedly for information already provided or skipped! In conversationalReply, warmly acknowledge what was recorded in 1 short sentence, then ask AT MOST ONE short, practical follow-up question (prioritizing resolving contradictions or uncertain values first, then the single most important missing clinical detail).
6. NO DIAGNOSIS OR TREATMENT: Never diagnose conditions or prescribe medicines/dosages. Only document observations and recommend ANM/PHC medical officer verification when needed.
7. SUPPLIES TRACKING: If the worker mentions distributing supplies from their ASHA drug kit (IFA Red tablets, Calcium tablets, ORS packets, Zinc tablets, Paracetamol, Nischay pregnancy kit), include them in suppliesMentioned using codes: IFA_RED, CALCIUM, ORS, ZINC, PARACETAMOL, NISCHAY_KIT. On general_home visits, ALWAYS ALSO include those distributed medicines/supplies in extractedFields under "servicesProvided" (e.g. "Distributed 6 Paracetamol 500mg tablets").
8. UNMAPPED DETAILS: If the worker dictates useful information that does not fit any specific field above (such as family context, migration/travel notes, financial/transport constraints, or other observations), capture it concisely under "additionalNotes" so nothing is missed. Never ask a follow-up question for "additionalNotes" since it is optional.
9. LANGUAGE FOR ASSISTANT REPLY: ${langInstruction}

FIELDS FOR VISIT TYPE "${visitType}":
${VISIT_FIELD_SPEC[visitType]}`;

      const userPrompt = JSON.stringify({
        beneficiaryContext,
        existingFields,
        skippedFields,
        recentConversation: Array.isArray(conversationHistory) ? conversationHistory.slice(-6) : [],
        latestTranscript: transcript,
      });

      const extractionSchema = {
        type: Type.OBJECT,
        properties: {
          detectedLanguages: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: 'Languages detected in the worker speech, e.g. Marathi, Hindi, English.',
          },
          extractedFields: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                fieldKey: { type: Type.STRING },
                value: { type: Type.STRING },
                sourceAttribution: {
                  type: Type.STRING,
                  enum: [
                    'beneficiary_reported',
                    'asha_recorded',
                    'clinician_measured',
                    'health_record_copied',
                  ],
                },
                confidence: {
                  type: Type.STRING,
                  enum: ['high', 'medium', 'low'],
                },
                evidenceSnippet: { type: Type.STRING },
                uncertainReason: { type: Type.STRING },
              },
              required: ['fieldKey', 'value', 'sourceAttribution', 'confidence'],
            },
          },
          contradictions: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                fieldKey: { type: Type.STRING },
                fieldLabel: { type: Type.STRING },
                previousValue: { type: Type.STRING },
                newValue: { type: Type.STRING },
                explanation: { type: Type.STRING },
              },
              required: ['fieldKey', 'fieldLabel', 'previousValue', 'newValue', 'explanation'],
            },
          },
          uncertainSegments: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                text: { type: Type.STRING },
                fieldKey: { type: Type.STRING },
                reason: { type: Type.STRING },
                clarificationQuestion: { type: Type.STRING },
              },
              required: ['text', 'fieldKey', 'reason', 'clarificationQuestion'],
            },
          },
          missingRequiredFields: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          suppliesMentioned: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                code: { type: Type.STRING },
                itemName: { type: Type.STRING },
                quantity: { type: Type.NUMBER },
                unit: { type: Type.STRING },
              },
              required: ['code', 'itemName', 'quantity', 'unit'],
            },
          },
          conversationalReply: {
            type: Type.STRING,
            description: 'Natural, brief acknowledgement plus at most one short follow-up question.',
          },
          nextQuestionFieldKey: {
            type: Type.STRING,
            description: 'The field key of the single follow-up question, or empty string if complete.',
          },
          nextQuestionText: {
            type: Type.STRING,
            description: 'The short standalone follow-up question, or empty string if complete.',
          },
        },
        required: [
          'detectedLanguages',
          'extractedFields',
          'contradictions',
          'uncertainSegments',
          'missingRequiredFields',
          'suppliesMentioned',
          'conversationalReply',
          'nextQuestionFieldKey',
          'nextQuestionText',
        ],
      };

      const extractModels = orderModelsByHealth(['gemini-4-hydrogen', 'gemini-3.1-flash-lite']);
      let responseText = '';
      let lastError: unknown = null;

      for (const modelName of extractModels) {
        try {
          const { result } = await executeWithExponentialBackoff(
            () =>
              ai.models.generateContent({
                model: modelName,
                contents: userPrompt,
                config: {
                  systemInstruction,
                  ...(modelName === 'gemini-4-hydrogen'
                    ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
                    : {}),
                  responseMimeType: 'application/json',
                  responseSchema: extractionSchema,
                },
              }),
            {
              label: `extract:${modelName}`,
              maxRetries: 2,
              baseDelayMs: 900,
              maxDelayMs: 5000,
              timeoutMs: 25_000,
            }
          );
          responseText = (result.text ?? '').trim();
          markModelHealthy(modelName);
          if (responseText) break;
        } catch (err) {
          lastError = err;
          if (isAuthOrConfigError(err)) {
            throw err;
          }
          if (isTransientGeminiError(err)) {
            markModelOverloaded(modelName);
          }
          console.warn(
            `[extract:${modelName}] Unavailable; trying next model:`,
            err instanceof Error ? err.message : String(err)
          );
        }
      }

      if (!responseText) {
        throw lastError || new Error('Structured extraction returned an empty response.');
      }

      const parsed = JSON.parse(responseText);
      res.json(parsed);
    } catch (err: unknown) {
      console.error('Extraction error:', err);
      const formatted = formatFriendlyGeminiError(err, 'Structured extraction failed.');
      if (formatted.retryable && formatted.retryAfterSec) {
        res.setHeader('Retry-After', String(formatted.retryAfterSec));
      }
      res.status(formatted.status).json({
        error: formatted.message,
        retryable: formatted.retryable,
        retryAfterSec: formatted.retryAfterSec,
      });
    }
  });

  // 2b. Multi-Beneficiary Household Visit Extraction (One Recording -> One Household Visit -> Multiple Separate Beneficiary Records)
  app.post('/api/voice/extract-household', requireGeminiKey, verifyFirebaseToken, async (req: AuthedRequest, res: Response) => {
    try {
      const { transcript, uiLanguage = 'en' } = req.body ?? {};
      if (typeof transcript !== 'string' || transcript.trim().length < 5 || transcript.length > 12000) {
        res.status(400).json({ error: 'Household visit narration must be between 5 and 12000 characters.' });
        return;
      }

      const ai = getGeminiClient();

      const systemInstruction = `You are SwasthyaVaani's clinical structuring engine for Indian ASHA and ANM frontline health workers.
Your task is to analyse ONE household visit narration (which may be in English, Hindi, Marathi, Tamil, Telugu, Malayalam, Punjabi, Gujarati, or mixed languages) and separate it cleanly into individual beneficiary records belonging to the SAME household visit.

STRICT RULES:
1. IDENTIFY THE HOUSEHOLD: Extract the exact household number/identifier (e.g. "125" for "house number 125"). If no house number is mentioned, set householdNumber to "".
2. SEPARATE EVERY BENEFICIARY STRICTLY: Identify every distinct person mentioned in the visit (for example: a pregnant woman, each child, each infant, postnatal mother, or other household member). NEVER merge two people into one record, and NEVER mix one person's weight, age, blood pressure, pregnancy status, or vaccination into another person's record.
3. ACCURATE CATEGORIZATION:
   - Pregnant woman -> displayCategory: "Pregnant Woman", beneficiaryCategory: "pregnant", visitType: "pregnancy_anc"
   - Infant (under 1 year / 12 months) -> displayCategory: "Infant", beneficiaryCategory: "child", visitType: "vaccination" if vaccination is mentioned else "newborn_child"
   - Child (1 year or older) -> displayCategory: "Child", beneficiaryCategory: "child", visitType: "vaccination" if vaccination is mentioned else "newborn_child"
   - Postnatal / recently delivered mother -> displayCategory: "Postnatal Mother", beneficiaryCategory: "postnatal", visitType: "pregnancy_anc"
   - Other adult / general household member -> displayCategory: "Household Member", beneficiaryCategory: "general", visitType: "general_home"
4. EXTRACT ONLY SPOKEN FACTS (NEVER INVENT DATA):
   - In each beneficiary's "details" array, list ONLY health facts explicitly spoken for THAT person with concise, clean labels and values:
     * Pregnancy duration: key "gestationalWeeks", label "Pregnancy", value e.g. "7 months"
     * Age (for children/infants or adults when stated): key "childAge" (or "childOrMotherAge" for vaccination visits), label "Age", value e.g. "3 years" or "6 months"
     * Weight: key "weightKg", label "Weight", value e.g. "55 kg" or "13 kg" or "6.5 kg"
     * Blood pressure: key "bloodPressure", label "Blood pressure", value e.g. "120/80"
     * Hemoglobin: key "hemoglobin", label "Hemoglobin", value e.g. "10.2 g/dL"
     * Temperature: key "temperatureC", label "Temperature", value e.g. "38.2 °C"
     * Vaccination received: key "dosesReceived", label "Vaccination", value e.g. "Received today" (or exact vaccine name if spoken)
     * Missed vaccination: key "missedDoses", label "Missed vaccination", value e.g. "BCG"
     * Symptoms / danger signs: key "reportedSymptoms" (or "dangerSigns" for infant/newborn), label "Symptoms", value e.g. "Cough and mild fever"
     * IFA tablets / counselling / other spoken facts: use clean keys like "ifaStatus", "counsellingGiven", "additionalNotes".
   - Standardize spoken blood pressure like "120 by 80" to "120/80". Standardize "55 kilograms" to "55 kg".
   - If age is NOT explicitly spoken for a person (e.g. a pregnant mother whose age wasn't stated), set numeric age to 0 (meaning not stated) and do NOT fabricate an age in details!
5. MISSING OR UNCERTAIN DETAILS:
   - In "missingOrUncertain", list at most 1-2 short, factual notes ONLY when an important detail was omitted or unclear (for example, "Age not mentioned" or "Specific vaccine name not stated"). Never diagnose or generate medical risk alerts.
6. PRESERVE SEPARATION & EVIDENCE:
   - Include a short verbatim "evidenceSnippet" from the original narration supporting that specific beneficiary.
   - Keep output clean, concise, and faithful to the narration (output language for labels/summary: English unless uiLanguage requires mirroring local names).`;

      const householdSchema = {
        type: Type.OBJECT,
        properties: {
          householdNumber: {
            type: Type.STRING,
            description: 'House number or household identifier spoken in the narration, e.g. "125". Empty string if none.',
          },
          village: {
            type: Type.STRING,
            description: 'Village or locality name if spoken, otherwise empty string.',
          },
          detectedLanguages: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: 'Languages detected in the narration, e.g. ["English"] or ["Hindi", "English"].',
          },
          visitSummary: {
            type: Type.STRING,
            description: 'One concise plain-language summary sentence of the household visit.',
          },
          beneficiaries: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                name: { type: Type.STRING },
                displayCategory: {
                  type: Type.STRING,
                  enum: ['Pregnant Woman', 'Child', 'Infant', 'Postnatal Mother', 'Household Member'],
                },
                beneficiaryCategory: {
                  type: Type.STRING,
                  enum: ['pregnant', 'postnatal', 'child', 'general'],
                },
                visitType: {
                  type: Type.STRING,
                  enum: ['pregnancy_anc', 'newborn_child', 'vaccination', 'general_home', 'birth_death'],
                },
                age: {
                  type: Type.NUMBER,
                  description: 'Numeric age if explicitly spoken, or 0 if not mentioned.',
                },
                ageUnit: {
                  type: Type.STRING,
                  enum: ['years', 'months', 'days'],
                },
                gender: {
                  type: Type.STRING,
                  enum: ['female', 'male', 'other'],
                },
                details: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      key: { type: Type.STRING },
                      label: { type: Type.STRING },
                      value: { type: Type.STRING },
                    },
                    required: ['key', 'label', 'value'],
                  },
                },
                missingOrUncertain: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
                evidenceSnippet: { type: Type.STRING },
              },
              required: [
                'name',
                'displayCategory',
                'beneficiaryCategory',
                'visitType',
                'age',
                'ageUnit',
                'gender',
                'details',
                'missingOrUncertain',
                'evidenceSnippet',
              ],
            },
          },
        },
        required: ['householdNumber', 'village', 'detectedLanguages', 'visitSummary', 'beneficiaries'],
      };

      const extractModels = orderModelsByHealth(['gemini-4-hydrogen', 'gemini-3.1-flash-lite']);
      let responseText = '';
      let modelUsed = '';
      let lastError: unknown = null;

      for (const modelName of extractModels) {
        try {
          const { result } = await executeWithExponentialBackoff(
            () =>
              ai.models.generateContent({
                model: modelName,
                contents: JSON.stringify({
                  uiLanguage: String(uiLanguage || 'en'),
                  narration: transcript.trim(),
                }),
                config: {
                  systemInstruction,
                  ...(modelName === 'gemini-4-hydrogen'
                    ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
                    : {}),
                  responseMimeType: 'application/json',
                  responseSchema: householdSchema,
                },
              }),
            {
              label: `extract-household:${modelName}`,
              maxRetries: 2,
              baseDelayMs: 900,
              maxDelayMs: 5000,
              timeoutMs: 25_000,
            }
          );
          responseText = (result.text ?? '').trim();
          modelUsed = modelName;
          markModelHealthy(modelName);
          if (responseText) break;
        } catch (err) {
          lastError = err;
          if (isAuthOrConfigError(err)) {
            throw err;
          }
          if (isTransientGeminiError(err)) {
            markModelOverloaded(modelName);
          }
          console.warn(
            `[extract-household:${modelName}] Unavailable; trying next model:`,
            err instanceof Error ? err.message : String(err)
          );
        }
      }

      if (!responseText) {
        throw lastError || new Error('Household extraction returned an empty response.');
      }

      const parsed = JSON.parse(responseText);
      res.json({
        ...parsed,
        modelUsed,
      });
    } catch (err: unknown) {
      console.error('Household extraction error:', err);
      const formatted = formatFriendlyGeminiError(err, 'Household AI analysis failed.');
      if (formatted.retryable && formatted.retryAfterSec) {
        res.setHeader('Retry-After', String(formatted.retryAfterSec));
      }
      res.status(formatted.status).json({
        error: formatted.message,
        retryable: formatted.retryable,
        retryAfterSec: formatted.retryAfterSec,
      });
    }
  });

  // 3. Text-to-Speech for Follow-Up Questions via gemini-3.8-flash-lite-tts
  app.post('/api/voice/tts', requireGeminiKey, verifyFirebaseToken, async (req: AuthedRequest, res: Response) => {
    try {
      const { text } = req.body ?? {};
      if (typeof text !== 'string' || text.trim().length < 2 || text.length > 500) {
        res.status(400).json({ error: 'Text must be between 2 and 500 characters.' });
        return;
      }

      const ai = getGeminiClient();
      const { result: response } = await executeWithExponentialBackoff(
        () =>
          ai.models.generateContent({
            model: 'gemini-3.8-flash-lite-tts',
            contents: [
              {
                role: 'user',
                parts: [
                  {
                    text: text.trim(),
                    speechMetadata: {
                      style: 'Warm, calm, clear Indian female health assistant speaking gently and clearly',
                    },
                  },
                ],
              },
            ],
            config: {
              responseModalities: ['AUDIO'],
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: { voiceName: 'Kore' },
                },
              },
            },
          }),
        {
          label: 'tts:gemini-3.8-flash-lite-tts',
          maxRetries: 2,
          baseDelayMs: 800,
          maxDelayMs: 4000,
          timeoutMs: 20_000,
        }
      );

      const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
      if (!base64Audio) {
        res.status(502).json({ error: 'TTS audio was not returned by the model.' });
        return;
      }

      res.json({ audioBase64: base64Audio, mimeType: 'audio/wav' });
    } catch (err: unknown) {
      console.error('TTS error:', err);
      const formatted = formatFriendlyGeminiError(err, 'Speech synthesis failed.');
      if (formatted.retryable && formatted.retryAfterSec) {
        res.setHeader('Retry-After', String(formatted.retryAfterSec));
      }
      res.status(formatted.status).json({
        error: formatted.message,
        retryable: formatted.retryable,
        retryAfterSec: formatted.retryAfterSec,
      });
    }
  });

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SwasthyaVaani server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
