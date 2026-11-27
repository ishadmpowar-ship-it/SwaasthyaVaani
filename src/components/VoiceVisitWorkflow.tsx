import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Mic,
  Square,
  Play,
  Pause,
  Sparkles,
  AlertTriangle,
  CheckCircle2,
  ArrowLeft,
  Save,
  Volume2,
  Send,
  SkipForward,
  FileText,
  Package,
  ShieldAlert,
  Loader2,
  Info,
  Plus,
  Trash2,
  WifiOff,
  Check,
  RotateCcw,
  X,
} from 'lucide-react';
import {
  AlertRule,
  Beneficiary,
  ChatTurn,
  ContradictionItem,
  DrugKitItem,
  FollowUpStatus,
  SourceAttribution,
  SupplyDistribution,
  TriggeredAlert,
  UiLanguage,
  UncertainSegment,
  VisitRecord,
  VisitType,
} from '../types';
import {
  getLocalizedFieldLabel,
  getSpeechLocale,
  getVisitTypeLabel,
  SOURCE_ATTRIBUTION_LABELS,
  t,
} from '../i18n';
import { DEMO_GENERAL_STEPS, VISIT_FIELD_DEFINITIONS } from '../data/visitSchemas';
import { evaluateClinicalAlerts } from '../data/alertEngine';
import {
  extractVisitInformation,
  synthesizeAssistantSpeech,
  transcribeAudioClip,
} from '../services/voiceApi';
import {
  analyzeLiveAudioWindow,
  AudioQualityRating,
  AudioQualityReport,
  convertBlobToCleanWav,
  encodeRawPcmToCleanWav,
} from '../utils/audioWav';

const SUPPLY_MATCH_KEYWORDS: Record<string, string[]> = {
  PARACETAMOL: ['paracetamol', 'पॅरासिटामॉल', 'पैरासिटामोल', 'pcm'],
  ORS: ['ors', 'ओआरएस'],
  ZINC: ['zinc', 'झिंक', 'जिंक'],
  IFA_RED: ['ifa', 'iron', 'आयरन', 'लोह'],
  CALCIUM: ['calcium', 'कॅल्शियम', 'कैल्शियम'],
  NISCHAY_KIT: ['nischay', 'pregnancy kit', 'निश्चय'],
};

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function formatSupplyPhrase(supply: SupplyDistribution): string {
  const name = (supply.itemName || supply.code).trim();
  const unit = (supply.unit || '').trim();
  if (!unit || name.toLowerCase().includes(unit.toLowerCase())) {
    return `${supply.quantity} ${name}`;
  }
  return `${supply.quantity} ${name} (${unit})`;
}

function mergeSuppliesIntoServicesProvided(
  existingText: string,
  supplies: SupplyDistribution[]
): string {
  let next = existingText.trim();

  for (const supply of supplies) {
    if (!supply.code || supply.quantity <= 0) continue;
    const phrase = formatSupplyPhrase(supply);
    const name = (supply.itemName || supply.code).trim();

    // If an earlier auto-synced entry for this exact item exists, update its quantity in place
    const exactItemRegex = new RegExp(`\\b\\d+\\s+${escapeRegExp(name)}\\b`, 'i');
    if (exactItemRegex.test(next)) {
      next = next.replace(exactItemRegex, `${supply.quantity} ${name}`);
      continue;
    }

    const keywords =
      SUPPLY_MATCH_KEYWORDS[supply.code] ?? [name.toLowerCase().split(/\s+/)[0]].filter(Boolean);
    const lower = next.toLowerCase();
    const alreadyMentioned = keywords.some((kw) => lower.includes(kw));
    if (alreadyMentioned) continue;

    if (!next) {
      next = `Distributed ${phrase}`;
    } else if (/^distributed\b/i.test(next)) {
      next = `${next}, ${phrase}`;
    } else {
      next = `${next}; Distributed ${phrase}`;
    }
  }

  return next;
}

interface VoiceVisitWorkflowProps {
  lang: UiLanguage;
  visitType: VisitType;
  beneficiary: Beneficiary;
  existingDraft?: VisitRecord | null;
  alertRules: AlertRule[];
  drugKitItems: DrugKitItem[];
  isOnline: boolean;
  isDemoMode?: boolean;
  workerUid: string;
  workerName: string;
  onSaveVisit: (
    visitPayload: Omit<VisitRecord, 'createdAt' | 'updatedAt'>,
    isDraft: boolean
  ) => Promise<void>;
  onCancel: () => void;
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Could not read recorded audio.'));
    reader.readAsDataURL(blob);
  });
}

export const VoiceVisitWorkflow: React.FC<VoiceVisitWorkflowProps> = ({
  lang,
  visitType,
  beneficiary,
  existingDraft,
  alertRules,
  drugKitItems,
  isOnline,
  isDemoMode = false,
  workerUid,
  workerName,
  onSaveVisit,
  onCancel,
}) => {
  const fieldDefs = VISIT_FIELD_DEFINITIONS[visitType];
  const visitIdRef = useRef<string>(
    existingDraft?.id || `vis_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`
  );

  // Transcript & structured clinical state
  const [transcript, setTranscript] = useState<string>(existingDraft?.transcript || '');
  const [detectedLanguages, setDetectedLanguages] = useState<string[]>(
    existingDraft?.detectedLanguages || []
  );
  const [structuredData, setStructuredData] = useState<Record<string, string>>(() => {
    const base: Record<string, string> = { ...(existingDraft?.structuredData || {}) };
    if (visitType === 'pregnancy_anc') {
      if (!base.mcpCardStatus && beneficiary.mcpCardNumber) {
        base.mcpCardStatus = `${beneficiary.mcpCardNumber} (on file)`;
      }
      if (!base.lmpDate && beneficiary.lmpDate) base.lmpDate = beneficiary.lmpDate;
      if (!base.eddDate && beneficiary.eddDate) base.eddDate = beneficiary.eddDate;
    }
    return base;
  });
  const [fieldSources, setFieldSources] = useState<Record<string, SourceAttribution>>(() => {
    const initial: Record<string, SourceAttribution> = {};
    for (const def of fieldDefs) {
      initial[def.key] = existingDraft?.fieldSources?.[def.key] || def.defaultSource;
    }
    return initial;
  });
  const [skippedFields, setSkippedFields] = useState<string[]>([]);
  const [suppliesDistributed, setSuppliesDistributed] = useState<SupplyDistribution[]>(
    existingDraft?.suppliesDistributed || []
  );
  const [followUpStatus, setFollowUpStatus] = useState<FollowUpStatus>(
    existingDraft?.followUpStatus || 'pending'
  );
  const [followUpDate, setFollowUpDate] = useState<string>(existingDraft?.followUpDate || '');
  const [referralRequired, setReferralRequired] = useState<boolean>(
    existingDraft?.referralRequired || false
  );
  const [referralReason, setReferralReason] = useState<string>(
    existingDraft?.referralReason || ''
  );

  // Assistant conversational Q&A, conflicts, uncertainties
  const [conversation, setConversation] = useState<ChatTurn[]>([]);
  const [contradictions, setContradictions] = useState<ContradictionItem[]>([]);
  const [uncertainSegments, setUncertainSegments] = useState<UncertainSegment[]>([]);
  const [nextQuestionFieldKey, setNextQuestionFieldKey] = useState<string>('');
  const [nextQuestionText, setNextQuestionText] = useState<string>('');
  const [quickReplyText, setQuickReplyText] = useState<string>('');
  const [demoStepIndex, setDemoStepIndex] = useState<number>(0);

  // Worker verification state
  const [verifiedAlertsMap, setVerifiedAlertsMap] = useState<Record<string, boolean>>(() => {
    const map: Record<string, boolean> = {};
    for (const a of existingDraft?.alerts || []) {
      map[a.code] = Boolean(a.verifiedByWorker);
    }
    return map;
  });
  const [workerConfirmedAll, setWorkerConfirmedAll] = useState<boolean>(
    existingDraft?.workerVerified || false
  );

  // Voice recording, quality analysis & playback (transient browser memory only!)
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [audioLevel, setAudioLevel] = useState(0);
  const [voiceDetected, setVoiceDetected] = useState(false);
  const [liveQuality, setLiveQuality] = useState<AudioQualityReport | null>(null);
  const [audioQuality, setAudioQuality] = useState<AudioQualityReport | null>(null);
  const [audioDurationSec, setAudioDurationSec] = useState<number>(0);
  const [lastTranscribeModel, setLastTranscribeModel] = useState<string>('');
  const [pendingNoisyConfirm, setPendingNoisyConfirm] = useState(false);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [isPlayingAudio, setIsPlayingAudio] = useState(false);
  const [micFallbackReason, setMicFallbackReason] = useState<string | null>(null);

  // Processing & status indicators
  const [transcribing, setTranscribing] = useState(false);
  const [extracting, setExtracting] = useState(false);
  const [speakingTts, setSpeakingTts] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  // Supply manual adder
  const [selectedSupplyCode, setSelectedSupplyCode] = useState<string>(
    drugKitItems[0]?.code || 'IFA_RED'
  );
  const [selectedSupplyQty, setSelectedSupplyQty] = useState<string>('30');

  // Refs for cleanup & fresh state inside async recorder callbacks
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const streamRef = useRef<MediaStream | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const scriptProcessorRef = useRef<ScriptProcessorNode | null>(null);
  const silentGainRef = useRef<GainNode | null>(null);
  const pcmChunksRef = useRef<Float32Array[]>([]);
  const pcmSampleRateRef = useRef<number>(48000);
  const isRecordingRef = useRef<boolean>(false);
  const rafRef = useRef<number | null>(null);
  const timerRef = useRef<number | null>(null);
  const replayAudioRef = useRef<HTMLAudioElement | null>(null);
  const audioUrlRef = useRef<string | null>(null);
  const lastAudioBlobRef = useRef<{ blob: Blob; mimeType: string } | null>(null);
  const lastClipTranscriptPrefixRef = useRef<string>('');
  const liveRmsWindowRef = useRef<number[]>([]);
  const liveClippedCountRef = useRef<number>(0);
  const recordingStartTsRef = useRef<number>(0);
  const lastQualityUpdateTsRef = useRef<number>(0);
  const transcribeAbortRef = useRef<AbortController | null>(null);

  // Keep fresh refs to avoid stale closures inside recorder.onstop
  const transcriptRef = useRef(transcript);
  const structuredDataRef = useRef(structuredData);
  const skippedFieldsRef = useRef(skippedFields);
  const conversationRef = useRef(conversation);
  transcriptRef.current = transcript;
  structuredDataRef.current = structuredData;
  skippedFieldsRef.current = skippedFields;
  conversationRef.current = conversation;

  // Unmount-only cleanup (never tear down active stream when audioUrl changes!)
  useEffect(() => {
    return () => {
      isRecordingRef.current = false;
      transcribeAbortRef.current?.abort();
      if (audioUrlRef.current) {
        URL.revokeObjectURL(audioUrlRef.current);
        audioUrlRef.current = null;
      }
      if (timerRef.current) window.clearInterval(timerRef.current);
      if (rafRef.current) window.cancelAnimationFrame(rafRef.current);
      if (scriptProcessorRef.current) {
        try {
          scriptProcessorRef.current.disconnect();
        } catch {
          // ignore
        }
      }
      if (silentGainRef.current) {
        try {
          silentGainRef.current.disconnect();
        } catch {
          // ignore
        }
      }
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
      }
      if (audioContextRef.current && audioContextRef.current.state !== 'closed') {
        audioContextRef.current.close().catch(() => {});
      }
      if (replayAudioRef.current) {
        replayAudioRef.current.pause();
      }
    };
  }, []);

  // Live deterministic rule-based alerts evaluated from current structuredData + configurable rules
  const triggeredAlerts: TriggeredAlert[] = useMemo(
    () => evaluateClinicalAlerts(visitType, structuredData, alertRules, verifiedAlertsMap),
    [visitType, structuredData, alertRules, verifiedAlertsMap]
  );

  // Auto-flag referral suggestion when a high severity alert triggers
  useEffect(() => {
    const highAlerts = triggeredAlerts.filter((a) => a.severity === 'high');
    if (highAlerts.length > 0 && !referralRequired && !referralReason) {
      setReferralRequired(true);
      setReferralReason(highAlerts.map((a) => a.title).join('; '));
    }
  }, [triggeredAlerts, referralRequired, referralReason]);

  const missingRequiredCount = useMemo(() => {
    return fieldDefs.filter(
      (def) =>
        def.required &&
        !skippedFields.includes(def.key) &&
        !(structuredData[def.key] || '').trim()
    ).length;
  }, [fieldDefs, structuredData, skippedFields]);

  const unresolvedContradictions = contradictions.filter((c) => !c.resolved);
  const unresolvedUncertainties = uncertainSegments.filter((u) => !u.resolved);

  const clearTransientAudio = () => {
    transcribeAbortRef.current?.abort();
    transcribeAbortRef.current = null;
    if (replayAudioRef.current) {
      replayAudioRef.current.pause();
      replayAudioRef.current = null;
    }
    if (audioUrlRef.current) {
      URL.revokeObjectURL(audioUrlRef.current);
      audioUrlRef.current = null;
    }
    lastAudioBlobRef.current = null;
    setAudioUrl(null);
    setAudioQuality(null);
    setAudioDurationSec(0);
    setLastTranscribeModel('');
    setPendingNoisyConfirm(false);
    setIsPlayingAudio(false);
  };

  const handleCancelTranscription = () => {
    transcribeAbortRef.current?.abort();
    transcribeAbortRef.current = null;
    setTranscribing(false);
    setStatusMsg('Transcription cancelled. Your audio clip is still saved — tap Replay Audio or Retry Transcribe.');
  };

  const transcribeStoredAudio = async (
    blob: Blob,
    mimeType: string,
    opts?: { replaceLast?: boolean; excludeModels?: string[] }
  ) => {
    transcribeAbortRef.current?.abort();
    const controller = new AbortController();
    transcribeAbortRef.current = controller;

    setPendingNoisyConfirm(false);
    setErrorMsg(null);
    setTranscribing(true);
    setStatusMsg(
      opts?.excludeModels?.length
        ? 'Re-transcribing your saved audio clip with an alternate multilingual AI model...'
        : 'Transcribing Hindi, Marathi & English speech via multilingual AI...'
    );
    try {
      const base64 = await blobToBase64(blob);
      const { transcript: aiSpokenText, modelUsed } = await transcribeAudioClip(base64, mimeType, {
        visitType,
        beneficiaryName: beneficiary.name,
        excludeModels: opts?.excludeModels,
        signal: controller.signal,
        onRetry: ({ attempt, maxAttempts, delayMs, reason }) => {
          const sec = Math.max(1, Math.round(delayMs / 1000));
          setStatusMsg(
            `${reason} — retrying automatically (attempt ${attempt} of ${maxAttempts} in ${sec}s)...`
          );
        },
      });
      if (modelUsed) {
        setLastTranscribeModel(modelUsed);
      }
      if (!aiSpokenText.trim()) {
        setErrorMsg(
          'Could not detect clear speech in the recording. Tap Replay Audio to verify mic clarity, or tap Try Alternate AI.'
        );
        setStatusMsg(null);
      } else {
        const basePrefix = opts?.replaceLast
          ? lastClipTranscriptPrefixRef.current
          : transcriptRef.current.trim();
        if (!opts?.replaceLast) {
          lastClipTranscriptPrefixRef.current = basePrefix;
        }
        const combined = basePrefix
          ? `${basePrefix}\n${aiSpokenText.trim()}`
          : aiSpokenText.trim();
        setTranscript(combined);
        setStatusMsg('Multilingual transcript ready — extracting structured clinical details...');
        await runAiExtraction(aiSpokenText.trim(), combined);
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Live speech transcription failed. Your audio is still saved for replay—tap Retry Transcribe or edit the transcript below.'
      );
      setStatusMsg(null);
    } finally {
      if (transcribeAbortRef.current === controller) {
        transcribeAbortRef.current = null;
      }
      setTranscribing(false);
    }
  };

  const cleanupActiveCaptureNodes = () => {
    isRecordingRef.current = false;
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (rafRef.current) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (scriptProcessorRef.current) {
      try {
        scriptProcessorRef.current.onaudioprocess = null;
        scriptProcessorRef.current.disconnect();
      } catch {
        // ignore
      }
      scriptProcessorRef.current = null;
    }
    if (silentGainRef.current) {
      try {
        silentGainRef.current.disconnect();
      } catch {
        // ignore
      }
      silentGainRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((tr) => tr.stop());
      streamRef.current = null;
    }
    if (audioContextRef.current && audioContextRef.current.state !== 'closed') {
      audioContextRef.current.close().catch(() => {});
      audioContextRef.current = null;
    }
    setAudioLevel(0);
  };

  const finalizeCapturedAudio = async (rawBlob: Blob | null) => {
    const capturedPcm = pcmChunksRef.current;
    const capturedRate = pcmSampleRateRef.current;
    pcmChunksRef.current = [];

    let totalPcmSamples = 0;
    for (const chunk of capturedPcm) {
      totalPcmSamples += chunk.length;
    }
    const hasUsablePcm = totalPcmSamples >= Math.round(capturedRate * 0.25);

    if (!hasUsablePcm && (!rawBlob || rawBlob.size < 300)) {
      setErrorMsg('Recording was too short. Hold and speak clearly for at least 2 seconds, then tap Stop.');
      return;
    }

    // Encode clean 16kHz Mono PCM WAV directly from lossless mic PCM (or fallback Blob)
    setTranscribing(true);
    setStatusMsg('Checking recording quality and preparing crisp 16kHz audio...');

    const encoded = hasUsablePcm
      ? await encodeRawPcmToCleanWav(capturedPcm, capturedRate)
      : await convertBlobToCleanWav(rawBlob!);

    clearTransientAudio();
    const url = URL.createObjectURL(encoded.blob);
    audioUrlRef.current = url;
    lastAudioBlobRef.current = { blob: encoded.blob, mimeType: encoded.mimeType };
    lastClipTranscriptPrefixRef.current = transcriptRef.current.trim();
    setAudioUrl(url);
    setAudioDurationSec(encoded.durationSec);
    setAudioQuality(encoded.quality);
    setLiveQuality(null);

    // Honest silence check: if peak amplitude is essentially zero
    if (encoded.peakAmplitude < 0.004) {
      setTranscribing(false);
      setStatusMsg(null);
      setErrorMsg(
        'Your microphone recorded silence. Please check that your mic is not muted or blocked by your browser/OS settings, or use the text box / demo buttons below.'
      );
      return;
    }

    if (!isOnline) {
      setTranscribing(false);
      setMicFallbackReason(
        'You are currently offline. Your audio clip is preserved for replay—type a quick note in the transcript box to save as an offline draft, or tap Retry Transcribe once online.'
      );
      return;
    }

    // Pre-transcription background noise gate: warn the worker BEFORE sending noisy audio!
    if (encoded.quality.rating === 'noisy') {
      setTranscribing(false);
      setPendingNoisyConfirm(true);
      setStatusMsg(null);
      return;
    }

    await transcribeStoredAudio(encoded.blob, encoded.mimeType);
  };

  // Start microphone recording (exclusive lossless Web Audio PCM capture + real-time quality monitor + clean MediaRecorder backup)
  const handleStartRecording = async () => {
    transcribeAbortRef.current?.abort();
    setErrorMsg(null);
    setStatusMsg(null);
    setMicFallbackReason(null);
    setVoiceDetected(false);
    setPendingNoisyConfirm(false);
    setLiveQuality(null);
    pcmChunksRef.current = [];
    liveRmsWindowRef.current = [];
    liveClippedCountRef.current = 0;
    recordingStartTsRef.current = performance.now();
    lastQualityUpdateTsRef.current = 0;

    if (typeof window === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setMicFallbackReason(
        'Live microphone recording is not supported in this browser. You can type or dictate directly into the transcript box below, or test the mixed-language demo.'
      );
      return;
    }

    try {
      // Exclusive microphone capture (no concurrent SpeechRecognition stealing/degrading hardware audio)
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
        },
      });
      streamRef.current = stream;
      isRecordingRef.current = true;

      // Direct lossless PCM capture + real-time RMS & noise-floor analyzer
      try {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const ctx = new AudioCtx();
        if (ctx.state === 'suspended') {
          await ctx.resume();
        }
        audioContextRef.current = ctx;
        pcmSampleRateRef.current = ctx.sampleRate || 48000;

        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 1024;
        analyser.smoothingTimeConstant = 0.5;
        source.connect(analyser);

        // Capture uncompressed Float32 PCM directly (max 180s) through a zero-gain node (no echo)
        const processor = ctx.createScriptProcessor(4096, 1, 1);
        const silentGain = ctx.createGain();
        silentGain.gain.value = 0;
        const maxChunks = Math.ceil((pcmSampleRateRef.current * 180) / 4096);
        processor.onaudioprocess = (ev) => {
          if (!isRecordingRef.current) return;
          if (pcmChunksRef.current.length >= maxChunks) return;
          const input = ev.inputBuffer.getChannelData(0);
          pcmChunksRef.current.push(new Float32Array(input));
        };
        source.connect(processor);
        processor.connect(silentGain);
        silentGain.connect(ctx.destination);
        scriptProcessorRef.current = processor;
        silentGainRef.current = silentGain;

        const timeData = new Uint8Array(analyser.fftSize);
        const updateMeter = () => {
          if (!isRecordingRef.current) return;
          analyser.getByteTimeDomainData(timeData);
          let sumSq = 0;
          let frameClipped = false;
          for (let i = 0; i < timeData.length; i++) {
            const norm = (timeData[i] - 128) / 128;
            if (Math.abs(norm) >= 0.96) frameClipped = true;
            sumSq += norm * norm;
          }
          const rms = Math.sqrt(sumSq / timeData.length);
          const pct = Math.min(100, Math.round(rms * 420));
          setAudioLevel(pct);
          if (pct >= 8) {
            setVoiceDetected(true);
          }

          const win = liveRmsWindowRef.current;
          win.push(rms);
          if (frameClipped) liveClippedCountRef.current += 1;
          if (win.length > 140) {
            win.shift();
            if (liveClippedCountRef.current > 0) {
              liveClippedCountRef.current = Math.max(0, liveClippedCountRef.current - 0.1);
            }
          }

          const now = performance.now();
          if (now - lastQualityUpdateTsRef.current >= 250) {
            lastQualityUpdateTsRef.current = now;
            const elapsedSec = (now - recordingStartTsRef.current) / 1000;
            setLiveQuality(analyzeLiveAudioWindow(win, liveClippedCountRef.current, elapsedSec));
          }

          rafRef.current = window.requestAnimationFrame(updateMeter);
        };
        updateMeter();
      } catch {
        // Fallback solely to MediaRecorder if Web Audio API is unavailable
      }

      // Single-shot clean MediaRecorder backup (no 250ms cluster slicing or requestData race)
      if (typeof window.MediaRecorder !== 'undefined') {
        const preferredMime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
          ? 'audio/webm;codecs=opus'
          : MediaRecorder.isTypeSupported('audio/webm')
            ? 'audio/webm'
            : MediaRecorder.isTypeSupported('audio/mp4')
              ? 'audio/mp4'
              : '';

        const recorder = preferredMime
          ? new MediaRecorder(stream, { mimeType: preferredMime })
          : new MediaRecorder(stream);

        audioChunksRef.current = [];
        recorder.ondataavailable = (ev) => {
          if (ev.data && ev.data.size > 0) {
            audioChunksRef.current.push(ev.data);
          }
        };

        recorder.onstop = async () => {
          const rawMime = recorder.mimeType || 'audio/webm';
          const rawBlob = new Blob(audioChunksRef.current, { type: rawMime });
          cleanupActiveCaptureNodes();
          await finalizeCapturedAudio(rawBlob);
        };

        mediaRecorderRef.current = recorder;
        recorder.start();
      } else {
        mediaRecorderRef.current = null;
      }

      setIsRecording(true);
      setRecordingSeconds(0);
      timerRef.current = window.setInterval(() => {
        setRecordingSeconds((s) => s + 1);
      }, 1000);
    } catch (err) {
      cleanupActiveCaptureNodes();
      const msg = err instanceof Error ? err.message : 'Microphone access denied';
      setMicFallbackReason(
        `Microphone unavailable (${msg}). Honest fallback active: type or paste speech in Hindi, Marathi, or English below, or use the guided Demo Visit buttons.`
      );
    }
  };

  const handleStopRecording = () => {
    isRecordingRef.current = false;
    setIsRecording(false);
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    } else {
      cleanupActiveCaptureNodes();
      void finalizeCapturedAudio(null);
    }
  };

  const handleToggleReplay = () => {
    if (!audioUrl) return;
    if (!replayAudioRef.current || replayAudioRef.current.src !== audioUrl) {
      const audio = new Audio(audioUrl);
      audio.onended = () => setIsPlayingAudio(false);
      replayAudioRef.current = audio;
    }

    if (isPlayingAudio) {
      replayAudioRef.current.pause();
      setIsPlayingAudio(false);
    } else {
      replayAudioRef.current.currentTime = 0;
      replayAudioRef.current
        .play()
        .then(() => setIsPlayingAudio(true))
        .catch(() => setErrorMsg('Audio playback could not start in this browser.'));
    }
  };

  // Run real server-side Gemini extraction + contradiction detection + single follow-up question
  const runAiExtraction = async (latestUtterance: string, fullTranscriptText?: string) => {
    const textToProcess = (latestUtterance || transcriptRef.current).trim();
    if (!textToProcess) {
      setErrorMsg('Please speak or enter visit details before extracting.');
      return;
    }
    if (!isOnline) {
      setErrorMsg('Offline mode: AI extraction requires internet. You can fill fields manually and save as an offline draft.');
      return;
    }

    setErrorMsg(null);
    setExtracting(true);
    setStatusMsg('Analysing Hindi / Marathi / English speech and checking for conflicts...');

    const workerTurn: ChatTurn = {
      id: `turn_w_${Date.now()}`,
      role: 'worker',
      text: textToProcess,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };
    const nextHistory = [...conversationRef.current, workerTurn];
    setConversation(nextHistory);

    try {
      const result = await extractVisitInformation(
        {
          visitType,
          transcript: fullTranscriptText || textToProcess,
          existingFields: structuredDataRef.current,
          skippedFields: skippedFieldsRef.current,
          conversationHistory: nextHistory,
          beneficiaryContext: {
            name: beneficiary.name,
            age: beneficiary.age,
            ageUnit: beneficiary.ageUnit,
            village: beneficiary.village,
            householdId: beneficiary.householdId,
            mcpCardNumber: beneficiary.mcpCardNumber,
            lmpDate: beneficiary.lmpDate,
            eddDate: beneficiary.eddDate,
          },
          uiLanguage: lang,
        },
        {
          onRetry: ({ attempt, maxAttempts, delayMs, reason }) => {
            const sec = Math.max(1, Math.round(delayMs / 1000));
            setStatusMsg(
              `${reason} — retrying clinical extraction (attempt ${attempt} of ${maxAttempts} in ${sec}s)...`
            );
          },
        }
      );

      if (result.detectedLanguages?.length) {
        setDetectedLanguages((prev) =>
          Array.from(new Set([...prev, ...result.detectedLanguages])).slice(0, 5)
        );
      }

      // Merge extracted fields & source attributions
      if (Array.isArray(result.extractedFields) && result.extractedFields.length > 0) {
        setStructuredData((prev) => {
          const updated = { ...prev };
          for (const item of result.extractedFields) {
            if (item.fieldKey && item.value && item.value.trim()) {
              updated[item.fieldKey] = item.value.trim();
            }
          }
          return updated;
        });
        setFieldSources((prev) => {
          const updated = { ...prev };
          for (const item of result.extractedFields) {
            if (item.fieldKey && item.sourceAttribution) {
              updated[item.fieldKey] = item.sourceAttribution;
            }
          }
          return updated;
        });

        // Auto-sync follow-up date if nextAncDate or nextAppointmentDate looks like a date
        const nextDateCandidate = result.extractedFields.find(
          (f) => f.fieldKey === 'nextAncDate' || f.fieldKey === 'nextAppointmentDate'
        );
        if (nextDateCandidate?.value && !followUpDate) {
          const isoMatch = nextDateCandidate.value.match(/\d{4}-\d{2}-\d{2}/);
          if (isoMatch) setFollowUpDate(isoMatch[0]);
        }
      }

      // Contradictions
      if (Array.isArray(result.contradictions)) {
        setContradictions(result.contradictions.map((c) => ({ ...c, resolved: false })));
      }

      // Uncertain / noisy segments
      if (Array.isArray(result.uncertainSegments)) {
        setUncertainSegments(result.uncertainSegments.map((u) => ({ ...u, resolved: false })));
      }

      // Supplies mentioned in voice (also keep general_home servicesProvided in sync)
      const validSupplies = Array.isArray(result.suppliesMentioned)
        ? result.suppliesMentioned.filter((s) => s.code && s.quantity > 0)
        : [];
      if (validSupplies.length > 0) {
        setSuppliesDistributed((prev) => {
          const byCode = new Map<string, SupplyDistribution>();
          prev.forEach((s) => byCode.set(s.code, s));
          for (const s of validSupplies) {
            byCode.set(s.code, s);
          }
          return Array.from(byCode.values()).slice(0, 15);
        });

        if (visitType === 'general_home') {
          setStructuredData((prev) => ({
            ...prev,
            servicesProvided: mergeSuppliesIntoServicesProvided(
              prev.servicesProvided || '',
              validSupplies
            ),
          }));
          setFieldSources((prev) => ({
            ...prev,
            servicesProvided: prev.servicesProvided || 'asha_recorded',
          }));
        }
      }

      setNextQuestionFieldKey(result.nextQuestionFieldKey || '');
      setNextQuestionText(result.nextQuestionText || '');

      const assistantTurn: ChatTurn = {
        id: `turn_a_${Date.now()}`,
        role: 'assistant',
        text: result.conversationalReply || 'Information extracted. Please review the structured fields.',
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        detectedLanguages: result.detectedLanguages,
      };
      setConversation((prev) => [...prev, assistantTurn]);
      setStatusMsg('Structured fields updated. Please check alerts and verify before saving.');
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'AI extraction encountered an error. You can still edit fields manually.'
      );
      setStatusMsg(null);
    } finally {
      setExtracting(false);
    }
  };

  // Speak assistant follow-up question via Gemini TTS (with honest browser speech fallback)
  const handleSpeakQuestion = async (textToSpeak: string) => {
    if (!textToSpeak.trim()) return;
    setSpeakingTts(true);
    try {
      if (isOnline) {
        const wavDataUrl = await synthesizeAssistantSpeech(textToSpeak);
        const audio = new Audio(wavDataUrl);
        audio.onended = () => setSpeakingTts(false);
        audio.onerror = () => setSpeakingTts(false);
        await audio.play();
        return;
      }
      throw new Error('Offline');
    } catch {
      // Honest browser SpeechSynthesis fallback if server TTS unavailable
      if ('speechSynthesis' in window) {
        const utter = new SpeechSynthesisUtterance(textToSpeak);
        utter.lang = getSpeechLocale(lang);
        utter.onend = () => setSpeakingTts(false);
        utter.onerror = () => setSpeakingTts(false);
        window.speechSynthesis.speak(utter);
      } else {
        setSpeakingTts(false);
      }
    }
  };

  const handleQuickReplySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const reply = quickReplyText.trim();
    if (!reply) return;
    setQuickReplyText('');
    const updatedTranscript = transcript.trim() ? `${transcript.trim()}\n${reply}` : reply;
    setTranscript(updatedTranscript);
    await runAiExtraction(reply, updatedTranscript);
  };

  const handleSkipCurrentQuestion = async () => {
    if (!nextQuestionFieldKey) return;
    const updatedSkipped = Array.from(new Set([...skippedFields, nextQuestionFieldKey]));
    setSkippedFields(updatedSkipped);
    setNextQuestionFieldKey('');
    setNextQuestionText('');
    setStatusMsg('Marked unavailable — this question will not be asked again.');
  };

  const handleResolveContradiction = (index: number, chosenValue: string) => {
    const item = contradictions[index];
    if (!item) return;
    setStructuredData((prev) => ({ ...prev, [item.fieldKey]: chosenValue }));
    setContradictions((prev) =>
      prev.map((c, i) => (i === index ? { ...c, resolved: true } : c))
    );
  };

  const handleResolveUncertainty = (index: number, confirmedValue: string) => {
    const item = uncertainSegments[index];
    if (!item) return;
    if (confirmedValue.trim()) {
      setStructuredData((prev) => ({ ...prev, [item.fieldKey]: confirmedValue.trim() }));
    }
    setUncertainSegments((prev) =>
      prev.map((u, i) => (i === index ? { ...u, resolved: true } : u))
    );
  };

  const handleRunDemoStep = async (stepIdx: number) => {
    const step = DEMO_GENERAL_STEPS[stepIdx];
    if (!step) return;
    const nextTranscript = transcript.trim()
      ? `${transcript.trim()}\n${step.transcript}`
      : step.transcript;
    setTranscript(nextTranscript);
    setDemoStepIndex(stepIdx + 1);
    await runAiExtraction(step.transcript, nextTranscript);
  };

  const handleAddSupply = () => {
    const qty = Number(selectedSupplyQty);
    if (!Number.isFinite(qty) || qty <= 0) return;
    const stockItem = drugKitItems.find((i) => i.code === selectedSupplyCode);
    if (!stockItem) return;

    const existingSupply = suppliesDistributed.find((p) => p.code === stockItem.code);
    const updatedSupply: SupplyDistribution = existingSupply
      ? { ...existingSupply, quantity: existingSupply.quantity + qty }
      : {
          code: stockItem.code,
          itemName: stockItem.itemName,
          quantity: qty,
          unit: stockItem.unit,
        };

    setSuppliesDistributed((prev) => {
      const existing = prev.find((p) => p.code === stockItem.code);
      if (existing) {
        return prev.map((p) =>
          p.code === stockItem.code ? { ...p, quantity: p.quantity + qty } : p
        );
      }
      return [...prev, updatedSupply];
    });

    if (visitType === 'general_home') {
      setStructuredData((prev) => ({
        ...prev,
        servicesProvided: mergeSuppliesIntoServicesProvided(
          prev.servicesProvided || '',
          [updatedSupply]
        ),
      }));
      setFieldSources((prev) => ({
        ...prev,
        servicesProvided: prev.servicesProvided || 'asha_recorded',
      }));
    }
  };

  const handleSave = async (isDraft: boolean) => {
    setErrorMsg(null);
    if (!isDraft) {
      if (unresolvedContradictions.length > 0) {
        setErrorMsg('Please resolve highlighted contradictions before confirming and saving.');
        return;
      }
      if (!workerConfirmedAll) {
        setErrorMsg('Please check the worker verification confirmation box before saving.');
        return;
      }
    }

    setSaving(true);
    try {
      // Discard transient voice audio before saving (privacy compliance)
      clearTransientAudio();

      const payload: Omit<VisitRecord, 'createdAt' | 'updatedAt'> = {
        id: visitIdRef.current,
        beneficiaryId: beneficiary.id,
        beneficiaryName: beneficiary.name,
        beneficiaryVillage: beneficiary.village,
        householdId: beneficiary.householdId,
        visitType,
        status: isDraft ? 'draft' : 'confirmed',
        followUpStatus: referralRequired ? 'referred' : followUpStatus,
        followUpDate: followUpDate || '',
        transcript: transcript.slice(0, 12000),
        detectedLanguages: detectedLanguages.length > 0 ? detectedLanguages : ['English'],
        structuredData,
        fieldSources,
        alerts: triggeredAlerts.slice(0, 15),
        hasHighRiskAlert: triggeredAlerts.some((a) => a.severity === 'high'),
        missingFieldCount: missingRequiredCount,
        suppliesDistributed: suppliesDistributed.slice(0, 15),
        referralRequired,
        referralReason: referralReason.slice(0, 500),
        workerUid,
        workerName,
        workerVerified: !isDraft && workerConfirmedAll,
        supervisorNotes: existingDraft?.supervisorNotes || '',
        reviewedByUid: existingDraft?.reviewedByUid || '',
        visitDate: existingDraft?.visitDate || new Date().toISOString().slice(0, 10),
      };

      await onSaveVisit(payload, isDraft);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save visit record.');
    } finally {
      setSaving(false);
    }
  };

  // Group fields by section for clean scannable cards
  const groupedFields = useMemo(() => {
    const groups: Record<string, typeof fieldDefs> = {};
    for (const def of fieldDefs) {
      if (!groups[def.section]) groups[def.section] = [];
      groups[def.section].push(def);
    }
    return Object.entries(groups);
  }, [fieldDefs]);

  const getFieldLabel = (def: (typeof fieldDefs)[number]) =>
    getLocalizedFieldLabel(def, lang);

  return (
    <div className="space-y-6 pb-12">
      {/* Top Visit Context Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div className="space-y-1">
          <button
            type="button"
            onClick={onCancel}
            className="min-h-[40px] inline-flex items-center gap-1.5 text-sm font-medium text-teal-800 hover:text-teal-900 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            Back to Home
          </button>
          <h1 className="font-display text-2xl font-bold text-slate-900">
            {getVisitTypeLabel(visitType, lang)}
          </h1>
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm text-slate-600">
            <span className="font-semibold text-slate-900">{beneficiary.name}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-num">
              {beneficiary.age} {beneficiary.ageUnit}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-num">{beneficiary.householdId}</span>
            <span aria-hidden="true">·</span>
            <span>{beneficiary.village}</span>
            {beneficiary.mcpCardNumber && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono-num text-slate-500">{beneficiary.mcpCardNumber}</span>
              </>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => handleSave(true)}
            disabled={saving}
            className="min-h-[44px] px-4 py-2 bg-white border border-slate-300 hover:bg-slate-50 text-slate-800 text-sm font-semibold rounded-xl inline-flex items-center gap-2 whitespace-nowrap cursor-pointer"
          >
            <Save className="w-4 h-4" />
            {t(lang, 'saveDraft')}
          </button>
        </div>
      </div>

      {/* Offline Honest Banner */}
      {!isOnline && (
        <div className="flex items-start gap-3 p-4 rounded-2xl bg-amber-50 border border-amber-300 text-amber-900 text-sm">
          <WifiOff className="w-5 h-5 shrink-0 mt-0.5 text-amber-700" />
          <div>
            <p className="font-semibold">Offline Mode Active</p>
            <p className="text-xs text-amber-800 mt-0.5">{t(lang, 'offlineBanner')}</p>
          </div>
        </div>
      )}

      {/* Guided Hindi Demo Bar (available on General Home Visits) */}
      {visitType === 'general_home' && (
        <div className="bg-teal-50/70 border border-teal-200 rounded-2xl p-4 sm:p-5 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <p className="text-sm font-semibold text-teal-950">
                {isDemoMode
                  ? 'Guided Hindi General Home Visit Demo Active'
                  : 'Optional: Test Hindi Cough & Cold Speech'}
              </p>
              <p className="text-xs text-teal-800 mt-0.5">
                Speak into your microphone below, OR click a demo turn to feed realistic Hindi cough &amp; cold home visit speech into the live Gemini extractor.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2.5">
            {DEMO_GENERAL_STEPS.map((step, idx) => (
              <button
                key={idx}
                type="button"
                disabled={extracting || !isOnline}
                onClick={() => handleRunDemoStep(idx)}
                className={`min-h-[44px] px-4 py-2 text-xs font-semibold rounded-xl transition-colors inline-flex items-center gap-2 cursor-pointer ${
                  demoStepIndex === idx
                    ? 'bg-teal-700 text-white hover:bg-teal-800'
                    : 'bg-white border border-teal-300 text-teal-900 hover:bg-teal-100/60'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {idx === 0
                    ? 'Run Turn 1 (Hindi Cough & Cold + Conflict)'
                    : 'Run Turn 2 (Clarify Tablets, PHC Referral & Follow-up)'}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Error / Status Messages */}
      {errorMsg && (
        <div className="flex items-start gap-2.5 p-4 rounded-2xl bg-red-50 border border-red-200 text-red-900 text-sm">
          <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5 text-red-700" />
          <span>{errorMsg}</span>
        </div>
      )}
      {statusMsg && !errorMsg && (
        <div className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-slate-100 border border-slate-200 text-slate-800 text-sm">
          <div className="flex items-center gap-2.5 min-w-0">
            {(transcribing || extracting) ? (
              <Loader2 className="w-4 h-4 animate-spin text-teal-700 shrink-0" />
            ) : (
              <Info className="w-4 h-4 text-teal-700 shrink-0" />
            )}
            <span className="leading-snug">{statusMsg}</span>
          </div>
          {transcribing && (
            <button
              type="button"
              onClick={handleCancelTranscription}
              className="min-h-[36px] px-3 py-1 bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-semibold rounded-lg inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              Cancel
            </button>
          )}
        </div>
      )}

      {/* Main 2-Column Responsive Workspace: Left = Voice + Transcript + AI Assistant; Right = Structured Record + Alerts */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* LEFT COLUMN (5 cols on desktop): Voice Capture, Original Transcript & Conversational Assistant */}
        <div className="lg:col-span-5 space-y-5">
          {/* Voice Recorder Card */}
          <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-base font-bold text-slate-900">
                1. Speak Naturally (Hindi · Marathi · English)
              </h2>
              {isRecording && (
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-700 font-mono-num">
                  <span className="w-2 h-2 rounded-full bg-red-600 animate-pulse" />
                  REC {String(Math.floor(recordingSeconds / 60)).padStart(2, '0')}:
                  {String(recordingSeconds % 60).padStart(2, '0')}
                </span>
              )}
            </div>

            <p className="text-xs text-slate-600 leading-relaxed">
              Describe the visit in your own words. No fixed script or language selection needed.
            </p>

            {/* Big Accessible Mic Controls */}
            <div className="flex flex-wrap items-center gap-3">
              {!isRecording ? (
                <button
                  type="button"
                  onClick={handleStartRecording}
                  disabled={transcribing || extracting}
                  className="flex-1 min-h-[56px] px-5 py-3 bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white text-base font-semibold rounded-2xl transition-colors flex items-center justify-center gap-2.5 cursor-pointer"
                >
                  <Mic className="w-5 h-5" />
                  <span>{t(lang, 'startSpeaking')}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleStopRecording}
                  className="flex-1 min-h-[56px] px-5 py-3 bg-red-600 hover:bg-red-700 text-white text-base font-semibold rounded-2xl transition-colors flex items-center justify-center gap-2.5 cursor-pointer"
                >
                  <Square className="w-5 h-5 fill-current" />
                  <span>{t(lang, 'stopRecording')}</span>
                </button>
              )}

              {audioUrl && (
                <>
                  <button
                    type="button"
                    onClick={handleToggleReplay}
                    className="min-h-[56px] px-4 py-3 bg-slate-100 hover:bg-slate-200 text-slate-900 text-sm font-semibold rounded-2xl transition-colors inline-flex items-center gap-2 whitespace-nowrap cursor-pointer"
                  >
                    {isPlayingAudio ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                    <span>
                      {isPlayingAudio
                        ? 'Pause'
                        : audioDurationSec > 0
                          ? `${t(lang, 'replayAudio')} (${audioDurationSec.toFixed(1)}s)`
                          : t(lang, 'replayAudio')}
                    </span>
                  </button>

                  {lastAudioBlobRef.current && !isRecording && !pendingNoisyConfirm && (
                    <button
                      type="button"
                      disabled={transcribing || extracting || !isOnline}
                      onClick={() => {
                        const stored = lastAudioBlobRef.current;
                        if (stored) {
                          transcribeStoredAudio(stored.blob, stored.mimeType, {
                            replaceLast: Boolean(lastTranscribeModel),
                            excludeModels: lastTranscribeModel ? [lastTranscribeModel] : undefined,
                          });
                        }
                      }}
                      className="min-h-[56px] px-4 py-3 bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-50 text-slate-800 text-sm font-semibold rounded-2xl transition-colors inline-flex items-center gap-2 whitespace-nowrap cursor-pointer"
                    >
                      <RotateCcw className="w-4 h-4" />
                      <span>{lastTranscribeModel ? 'Try Alternate AI' : 'Retry Transcribe'}</span>
                    </button>
                  )}
                </>
              )}
            </div>

            {/* Live Microphone Input Level & Real-Time Recording Quality Indicator */}
            {isRecording && (
              <div className="space-y-3 p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className={voiceDetected ? 'font-semibold text-teal-800' : 'text-slate-600'}>
                    {voiceDetected ? 'Voice detected — capturing clean 16kHz audio' : 'Listening for your voice...'}
                  </span>
                  <span className="font-mono-num text-slate-500">{audioLevel}%</span>
                </div>
                <div className="h-2.5 w-full bg-slate-200 rounded-full overflow-hidden">
                  <div
                    className={`h-full transition-all duration-75 ${
                      liveQuality?.rating === 'noisy'
                        ? 'bg-red-500'
                        : liveQuality?.rating === 'moderate'
                          ? 'bg-amber-500'
                          : audioLevel > 12
                            ? 'bg-teal-600'
                            : 'bg-slate-400'
                    }`}
                    style={{ width: `${Math.max(4, audioLevel)}%` }}
                  />
                </div>

                {/* Live Recording Quality & Ambient Noise Readout */}
                {liveQuality && (
                  <RecordingQualityPanel quality={liveQuality} isLive />
                )}
              </div>
            )}

            {/* Post-Recording Quality Indicator + Pre-Transcribe High-Noise Warning Gate */}
            {!isRecording && audioQuality && audioUrl && (
              <RecordingQualityPanel
                quality={audioQuality}
                pendingNoisyConfirm={pendingNoisyConfirm}
                isOnline={isOnline}
                transcribing={transcribing}
                onReRecord={handleStartRecording}
                onTranscribeAnyway={() => {
                  const stored = lastAudioBlobRef.current;
                  if (stored) transcribeStoredAudio(stored.blob, stored.mimeType);
                }}
              />
            )}

            {/* Honest Mic Fallback Banner */}
            {micFallbackReason && (
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 leading-relaxed">
                {micFallbackReason}
              </div>
            )}

            <p className="text-[11px] text-slate-500">{t(lang, 'privacyNotice')}</p>
          </section>

          {/* Editable Preserved Transcript Card */}
          <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <FileText className="w-4 h-4 text-teal-700" />
                <h2 className="font-display text-base font-bold text-slate-900">
                  2. Editable Original Transcript
                </h2>
              </div>
              {detectedLanguages.length > 0 && (
                <span className="text-xs font-medium text-slate-500">
                  Detected: {detectedLanguages.join(' · ')}
                </span>
              )}
            </div>

            <textarea
              rows={5}
              value={transcript}
              onChange={(e) => setTranscript(e.target.value)}
              placeholder="Your spoken Hindi, Marathi, or English transcript appears here. You can also type or correct any misheard word directly..."
              className="w-full p-3.5 bg-slate-50 border border-slate-300 rounded-xl text-sm text-slate-900 leading-relaxed focus:outline-none focus:ring-2 focus:ring-teal-600 focus:bg-white"
            />

            <button
              type="button"
              onClick={() => runAiExtraction(transcript, transcript)}
              disabled={extracting || !transcript.trim() || !isOnline}
              className="w-full min-h-[48px] px-4 py-2.5 bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-sm font-semibold rounded-xl transition-colors flex items-center justify-center gap-2 cursor-pointer"
            >
              {extracting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Sparkles className="w-4 h-4" />
              )}
              <span>{extracting ? 'Extracting...' : t(lang, 'extractNow')}</span>
            </button>
          </section>

          {/* Conversational Follow-Up Assistant Card */}
          <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-base font-bold text-slate-900">
                3. Assistant Follow-up
              </h2>
              <span className="text-xs text-slate-500 font-mono-num">
                {missingRequiredCount} key field{missingRequiredCount === 1 ? '' : 's'} remaining
              </span>
            </div>

            {conversation.length === 0 ? (
              <p className="text-sm text-slate-600 leading-relaxed">
                After you speak or run extraction, SwasthyaVaani will acknowledge what was captured
                and ask one short follow-up question at a time for any missing or unclear details.
              </p>
            ) : (
              <div className="space-y-3 max-h-64 overflow-y-auto pr-1">
                {conversation.map((turn) => (
                  <div
                    key={turn.id}
                    className={`p-3.5 rounded-xl text-sm leading-relaxed ${
                      turn.role === 'assistant'
                        ? 'bg-teal-50/80 border border-teal-200 text-slate-900'
                        : 'bg-slate-100 text-slate-800'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <span className="text-xs font-semibold text-slate-600">
                        {turn.role === 'assistant' ? 'SwasthyaVaani' : 'Worker'} · {turn.timestamp}
                      </span>
                      {turn.role === 'assistant' && (
                        <button
                          type="button"
                          onClick={() => handleSpeakQuestion(turn.text)}
                          disabled={speakingTts}
                          className="min-h-[32px] px-2 py-1 text-xs font-medium text-teal-800 hover:bg-teal-100 rounded-lg inline-flex items-center gap-1 cursor-pointer"
                          title="Read aloud"
                        >
                          <Volume2 className="w-3.5 h-3.5" />
                          <span>{speakingTts ? 'Speaking...' : 'Listen'}</span>
                        </button>
                      )}
                    </div>
                    <p>{turn.text}</p>
                  </div>
                ))}
              </div>
            )}

            {/* Active Single Follow-up Prompt Actions */}
            {nextQuestionText && (
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                <p className="text-xs font-semibold text-teal-800">Next Follow-up Question</p>
                <p className="text-sm font-medium text-slate-900">{nextQuestionText}</p>
                <form onSubmit={handleQuickReplySubmit} className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={quickReplyText}
                    onChange={(e) => setQuickReplyText(e.target.value)}
                    placeholder="Type answer in Hindi, Marathi, or English..."
                    className="flex-1 min-h-[44px] px-3 py-2 bg-white border border-slate-300 rounded-xl text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                  <button
                    type="submit"
                    disabled={extracting || !quickReplyText.trim()}
                    className="min-h-[44px] px-4 py-2 bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white text-sm font-semibold rounded-xl inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                  >
                    <Send className="w-4 h-4" />
                    Reply
                  </button>
                </form>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={handleStartRecording}
                    disabled={isRecording || extracting}
                    className="min-h-[40px] px-3 py-1.5 text-xs font-semibold text-teal-800 hover:bg-teal-50 rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Mic className="w-3.5 h-3.5" />
                    Answer by Voice
                  </button>
                  <button
                    type="button"
                    onClick={handleSkipCurrentQuestion}
                    className="min-h-[40px] px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-200/70 rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <SkipForward className="w-3.5 h-3.5" />
                    {t(lang, 'skipField')}
                  </button>
                </div>
              </div>
            )}
          </section>
        </div>

        {/* RIGHT COLUMN (7 cols on desktop): Contradictions, Alerts, Structured Fields, Supplies, Confirmation */}
        <div className="lg:col-span-7 space-y-5">
          {/* Contradictions & Uncertain Values Clarification Panel */}
          {(unresolvedContradictions.length > 0 || unresolvedUncertainties.length > 0) && (
            <section className="bg-amber-50 border border-amber-300 rounded-2xl p-5 space-y-4">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="w-5 h-5 text-amber-800 shrink-0 mt-0.5" />
                <div>
                  <h2 className="font-display text-base font-bold text-amber-950">
                    Clarification Required Before Saving
                  </h2>
                  <p className="text-xs text-amber-900 mt-0.5">
                    SwasthyaVaani detected conflicting or noisy clinical values. Please confirm the right value instead of guessing.
                  </p>
                </div>
              </div>

              {contradictions.map((c, idx) =>
                c.resolved ? null : (
                  <div
                    key={`con_${idx}`}
                    className="bg-white border border-amber-200 rounded-xl p-4 space-y-3"
                  >
                    <div className="space-y-1">
                      <p className="text-xs font-semibold text-amber-800">
                        Contradiction Detected · {c.fieldLabel}
                      </p>
                      <p className="text-sm text-slate-800">{c.explanation}</p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => handleResolveContradiction(idx, c.previousValue)}
                        className="min-h-[44px] px-4 py-2 bg-slate-100 hover:bg-teal-50 border border-slate-300 hover:border-teal-600 text-slate-900 text-xs font-semibold rounded-xl cursor-pointer"
                      >
                        Keep “{c.previousValue}”
                      </button>
                      <button
                        type="button"
                        onClick={() => handleResolveContradiction(idx, c.newValue)}
                        className="min-h-[44px] px-4 py-2 bg-slate-100 hover:bg-teal-50 border border-slate-300 hover:border-teal-600 text-slate-900 text-xs font-semibold rounded-xl cursor-pointer"
                      >
                        Use “{c.newValue}”
                      </button>
                    </div>
                  </div>
                )
              )}

              {uncertainSegments.map((u, idx) =>
                u.resolved ? null : (
                  <div
                    key={`unc_${idx}`}
                    className="bg-white border border-amber-200 rounded-xl p-4 space-y-2.5"
                  >
                    <p className="text-xs font-semibold text-amber-800">
                      Unclear / Noisy Speech · “{u.text}”
                    </p>
                    <p className="text-sm text-slate-800">{u.clarificationQuestion || u.reason}</p>
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        defaultValue={structuredData[u.fieldKey] || ''}
                        placeholder="Enter confirmed value..."
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleResolveUncertainty(idx, (e.target as HTMLInputElement).value);
                          }
                        }}
                        id={`unc_input_${idx}`}
                        className="flex-1 min-h-[44px] px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-sm text-slate-900"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const el = document.getElementById(`unc_input_${idx}`) as HTMLInputElement | null;
                          handleResolveUncertainty(idx, el?.value || structuredData[u.fieldKey] || '');
                        }}
                        className="min-h-[44px] px-4 py-2 bg-amber-800 hover:bg-amber-900 text-white text-xs font-semibold rounded-xl whitespace-nowrap cursor-pointer"
                      >
                        Confirm Value
                      </button>
                    </div>
                  </div>
                )
              )}
            </section>
          )}

          {/* Configurable Rule-Based Clinical Alerts */}
          <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldAlert className="w-5 h-5 text-red-700" />
                <h2 className="font-display text-base font-bold text-slate-900">
                  Rule-Based Health Safety Alerts
                </h2>
              </div>
              <span className="text-xs text-slate-500">
                Verification &amp; referral guidance only · Never diagnosis
              </span>
            </div>

            {triggeredAlerts.length === 0 ? (
              <p className="text-sm text-slate-600">
                No configurable clinical alert thresholds triggered by the currently recorded values.
              </p>
            ) : (
              <div className="space-y-3">
                {triggeredAlerts.map((alert) => {
                  const isHigh = alert.severity === 'high';
                  return (
                    <div
                      key={alert.code}
                      className={`p-4 rounded-xl border space-y-2.5 ${
                        isHigh
                          ? 'bg-red-50/70 border-red-200'
                          : 'bg-amber-50/70 border-amber-200'
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="space-y-0.5">
                          <p
                            className={`text-sm font-bold ${
                              isHigh ? 'text-red-900' : 'text-amber-950'
                            }`}
                          >
                            {isHigh ? 'High Priority Review: ' : 'Follow-up Advisory: '}
                            {alert.title}
                          </p>
                          <p className="text-xs text-slate-800">
                            <span className="font-semibold">Why triggered:</span> {alert.reason}
                          </p>
                          <p className="text-xs text-slate-700 font-mono-num">
                            <span className="font-sans font-semibold">Supporting record:</span>{' '}
                            {alert.supportingEvidence}
                          </p>
                        </div>
                      </div>

                      <p className="text-xs text-slate-800 bg-white/80 border border-slate-200/80 rounded-lg p-2.5">
                        <span className="font-semibold">Recommended action:</span>{' '}
                        {alert.recommendation}
                      </p>

                      <label className="inline-flex items-center gap-2.5 min-h-[40px] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={Boolean(verifiedAlertsMap[alert.code])}
                          onChange={(e) =>
                            setVerifiedAlertsMap((prev) => ({
                              ...prev,
                              [alert.code]: e.target.checked,
                            }))
                          }
                          className="w-5 h-5 rounded border-slate-400 text-teal-700 focus:ring-teal-600"
                        />
                        <span className="text-xs font-semibold text-slate-800">
                          I verified this value and informed the beneficiary / ANM review plan
                        </span>
                      </label>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Structured Clinical Record with Source Attribution */}
          <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div>
                <h2 className="font-display text-base font-bold text-slate-900">
                  Structured Visit Record
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Review and edit extracted fields. Source attribution clearly tracks who reported or measured each detail.
                </p>
              </div>
            </div>

            {groupedFields.map(([sectionTitle, defs]) => (
              <div key={sectionTitle} className="space-y-3">
                <h3 className="text-xs font-bold tracking-wide text-slate-500 border-b border-slate-100 pb-1.5">
                  {sectionTitle}
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {defs.map((def) => {
                    const isSkipped = skippedFields.includes(def.key);
                    const value = structuredData[def.key] || '';
                    const source = fieldSources[def.key] || def.defaultSource;
                    const hasConflict = unresolvedContradictions.some((c) => c.fieldKey === def.key);

                    return (
                      <div
                        key={def.key}
                        className={`space-y-1.5 p-3 rounded-xl border ${
                          hasConflict
                            ? 'bg-amber-50/50 border-amber-300'
                            : isSkipped
                              ? 'bg-slate-50 border-slate-200 opacity-75'
                              : 'bg-slate-50/50 border-slate-200/80'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <label
                            htmlFor={`field_${def.key}`}
                            className="text-xs font-semibold text-slate-800"
                          >
                            {getFieldLabel(def)}
                            {def.required && <span className="text-teal-700 ml-0.5">*</span>}
                          </label>
                          {!value && !isSkipped && (
                            <button
                              type="button"
                              onClick={() =>
                                setSkippedFields((prev) => Array.from(new Set([...prev, def.key])))
                              }
                              className="text-[11px] font-medium text-slate-500 hover:text-slate-800 cursor-pointer"
                            >
                              Skip
                            </button>
                          )}
                          {isSkipped && (
                            <button
                              type="button"
                              onClick={() =>
                                setSkippedFields((prev) => prev.filter((k) => k !== def.key))
                              }
                              className="text-[11px] font-medium text-teal-700 hover:underline cursor-pointer"
                            >
                              Skipped · Undo
                            </button>
                          )}
                        </div>

                        <input
                          id={`field_${def.key}`}
                          type="text"
                          disabled={isSkipped}
                          value={value}
                          onChange={(e) =>
                            setStructuredData((prev) => ({ ...prev, [def.key]: e.target.value }))
                          }
                          placeholder={isSkipped ? 'Marked unavailable' : def.placeholder}
                          className={`w-full min-h-[42px] px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600 ${
                            def.isClinicalCritical ? 'font-mono-num' : ''
                          }`}
                        />

                        {/* Explicit Source Attribution Selector */}
                        <div className="flex items-center justify-between gap-2 pt-0.5">
                          <span className="text-[11px] text-slate-500">Source:</span>
                          <select
                            aria-label={`Source attribution for ${def.labelEn}`}
                            value={source}
                            onChange={(e) =>
                              setFieldSources((prev) => ({
                                ...prev,
                                [def.key]: e.target.value as SourceAttribution,
                              }))
                            }
                            className="text-[11px] font-medium text-slate-700 bg-transparent border-0 focus:ring-1 focus:ring-teal-600 rounded px-1 py-0.5 cursor-pointer"
                          >
                            {(Object.keys(SOURCE_ATTRIBUTION_LABELS) as SourceAttribution[]).map(
                              (srcKey) => (
                                <option key={srcKey} value={srcKey}>
                                  {SOURCE_ATTRIBUTION_LABELS[srcKey][lang]}
                                </option>
                              )
                            )}
                          </select>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </section>

          {/* Drug-Kit Supplies Distributed During Visit */}
          <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Package className="w-4 h-4 text-teal-700" />
                <h2 className="font-display text-base font-bold text-slate-900">
                  Supplies Distributed (Updates Drug-Kit Stock)
                </h2>
              </div>
            </div>

            {suppliesDistributed.length > 0 && (
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl">
                {suppliesDistributed.map((sup) => (
                  <div
                    key={sup.code}
                    className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-sm"
                  >
                    <div>
                      <span className="font-medium text-slate-900">{sup.itemName}</span>
                      <span className="text-xs text-slate-500 ml-2 font-mono-num">
                        {sup.quantity} {sup.unit}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setSuppliesDistributed((prev) => prev.filter((p) => p.code !== sup.code))
                      }
                      className="min-h-[36px] min-w-[36px] flex items-center justify-center text-slate-500 hover:text-red-700 rounded-lg cursor-pointer"
                      aria-label={`Remove ${sup.itemName}`}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className="flex flex-col sm:flex-row gap-2.5">
              <select
                value={selectedSupplyCode}
                onChange={(e) => setSelectedSupplyCode(e.target.value)}
                className="flex-1 min-h-[44px] px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-sm text-slate-900"
              >
                {drugKitItems.map((item) => (
                  <option key={item.code} value={item.code}>
                    {item.itemName} ({item.remainingQty} {item.unit} left)
                  </option>
                ))}
              </select>
              <input
                type="number"
                min={1}
                max={500}
                value={selectedSupplyQty}
                onChange={(e) => setSelectedSupplyQty(e.target.value)}
                className="w-full sm:w-24 min-h-[44px] px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-sm font-mono-num text-slate-900"
                placeholder="Qty"
              />
              <button
                type="button"
                onClick={handleAddSupply}
                className="min-h-[44px] px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-900 text-sm font-semibold rounded-xl inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                Add
              </button>
            </div>
          </section>

          {/* Follow-up, Referral & Worker Confirmation Gate */}
          <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
            <h2 className="font-display text-base font-bold text-slate-900">
              Follow-up, Referral &amp; Worker Confirmation
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label className="block space-y-1.5">
                <span className="text-xs font-semibold text-slate-700">Follow-up Status</span>
                <select
                  value={followUpStatus}
                  onChange={(e) => setFollowUpStatus(e.target.value as FollowUpStatus)}
                  className="w-full min-h-[44px] px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-sm text-slate-900"
                >
                  <option value="none">No follow-up needed</option>
                  <option value="pending">Pending follow-up</option>
                  <option value="scheduled">Scheduled appointment</option>
                  <option value="referred">Referred to ANM / PHC</option>
                  <option value="completed">Completed</option>
                </select>
              </label>

              <label className="block space-y-1.5">
                <span className="text-xs font-semibold text-slate-700">Next Follow-up Date</span>
                <input
                  type="date"
                  value={followUpDate}
                  onChange={(e) => setFollowUpDate(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-sm font-mono-num text-slate-900"
                />
              </label>
            </div>

            <label className="flex items-center gap-3 min-h-[44px] cursor-pointer">
              <input
                type="checkbox"
                checked={referralRequired}
                onChange={(e) => setReferralRequired(e.target.checked)}
                className="w-5 h-5 rounded border-slate-400 text-teal-700 focus:ring-teal-600"
              />
              <span className="text-sm font-semibold text-slate-900">
                Refer beneficiary for ANM / PHC Medical Officer review
              </span>
            </label>

            {referralRequired && (
              <input
                type="text"
                maxLength={500}
                value={referralReason}
                onChange={(e) => setReferralReason(e.target.value)}
                placeholder="Reason for referral (e.g. elevated BP, low Hb, danger signs)..."
                className="w-full min-h-[44px] px-3.5 py-2 bg-slate-50 border border-slate-300 rounded-xl text-sm text-slate-900"
              />
            )}

            <div className="pt-2 border-t border-slate-100 space-y-4">
              <label className="flex items-start gap-3 p-3.5 rounded-xl bg-teal-50/70 border border-teal-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={workerConfirmedAll}
                  onChange={(e) => setWorkerConfirmedAll(e.target.checked)}
                  className="w-5 h-5 mt-0.5 rounded border-teal-600 text-teal-700 focus:ring-teal-600 shrink-0"
                />
                <span className="text-sm font-medium text-teal-950 leading-snug">
                  {t(lang, 'verificationCheckbox')}
                </span>
              </label>

              <div className="flex flex-col sm:flex-row gap-3">
                <button
                  type="button"
                  onClick={() => handleSave(true)}
                  disabled={saving}
                  className="sm:w-auto min-h-[52px] px-5 py-3 bg-white border border-slate-300 hover:bg-slate-50 text-slate-800 text-sm font-semibold rounded-xl inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
                >
                  <Save className="w-4 h-4" />
                  {t(lang, 'saveDraft')}
                </button>

                <button
                  type="button"
                  onClick={() => handleSave(false)}
                  disabled={saving || !workerConfirmedAll || unresolvedContradictions.length > 0}
                  className="flex-1 min-h-[52px] px-6 py-3 bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white text-base font-semibold rounded-xl transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
                >
                  {saving ? (
                    <Loader2 className="w-5 h-5 animate-spin" />
                  ) : (
                    <Check className="w-5 h-5" />
                  )}
                  <span>{saving ? 'Saving Record...' : t(lang, 'confirmAndSave')}</span>
                </button>
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};

interface RecordingQualityPanelProps {
  quality: AudioQualityReport;
  isLive?: boolean;
  pendingNoisyConfirm?: boolean;
  isOnline?: boolean;
  transcribing?: boolean;
  onReRecord?: () => void;
  onTranscribeAnyway?: () => void;
}

const QUALITY_STYLES: Record<
  AudioQualityRating,
  {
    container: string;
    heading: string;
    detail: string;
    activeBar: string;
    barsFilled: number;
    label: string;
  }
> = {
  good: {
    container: 'bg-teal-50/70 border-teal-200',
    heading: 'text-teal-950',
    detail: 'text-teal-800',
    activeBar: 'bg-teal-600',
    barsFilled: 4,
    label: 'Clear',
  },
  moderate: {
    container: 'bg-amber-50/70 border-amber-200',
    heading: 'text-amber-950',
    detail: 'text-amber-800',
    activeBar: 'bg-amber-500',
    barsFilled: 2,
    label: 'Moderate Noise',
  },
  noisy: {
    container: 'bg-red-50 border-red-200',
    heading: 'text-red-950',
    detail: 'text-red-800',
    activeBar: 'bg-red-600',
    barsFilled: 1,
    label: 'High Background Noise',
  },
  too_quiet: {
    container: 'bg-slate-100/80 border-slate-200',
    heading: 'text-slate-900',
    detail: 'text-slate-600',
    activeBar: 'bg-slate-500',
    barsFilled: 1,
    label: 'Very Quiet',
  },
};

const RecordingQualityPanel: React.FC<RecordingQualityPanelProps> = ({
  quality,
  isLive = false,
  pendingNoisyConfirm = false,
  isOnline = true,
  transcribing = false,
  onReRecord,
  onTranscribeAnyway,
}) => {
  const style = QUALITY_STYLES[quality.rating];
  const barHeights = ['h-2', 'h-3', 'h-4', 'h-5'];

  return (
    <div
      role="status"
      aria-live="polite"
      className={`rounded-xl border p-3.5 space-y-2.5 ${style.container}`}
    >
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          {/* 4-bar visual signal clarity indicator */}
          <div
            className="flex items-end gap-0.5 shrink-0 h-5"
            aria-hidden="true"
            title={`Recording quality: ${style.label}`}
          >
            {barHeights.map((heightClass, idx) => (
              <span
                key={heightClass}
                className={`w-1.5 rounded-sm transition-colors ${heightClass} ${
                  idx < style.barsFilled ? style.activeBar : 'bg-slate-300/80'
                }`}
              />
            ))}
          </div>
          <div className="min-w-0">
            <p className={`text-xs font-bold leading-tight ${style.heading}`}>
              Recording Quality: {style.label}
              {isLive ? ' (Live)' : ''}
            </p>
            <p className={`text-[11px] leading-snug mt-0.5 ${style.detail}`}>
              {quality.summary}
            </p>
          </div>
        </div>

        <div className="text-right shrink-0 font-mono-num text-[11px] text-slate-600">
          <div>Noise {quality.noisePercent}%</div>
          {quality.estimatedSnrDb > 0 && <div>SNR +{quality.estimatedSnrDb} dB</div>}
        </div>
      </div>

      {/* Ambient background noise bar */}
      <div className="space-y-1">
        <div className="flex items-center justify-between text-[11px] text-slate-600">
          <span>Background Noise Level</span>
          <span className="font-mono-num">
            {quality.noisePercent >= 50
              ? 'Too High'
              : quality.noisePercent >= 25
                ? 'Moderate'
                : 'Low'}
          </span>
        </div>
        <div className="h-1.5 w-full bg-white/80 rounded-full overflow-hidden border border-slate-200/70">
          <div
            className={`h-full transition-all duration-150 ${
              quality.noisePercent >= 50
                ? 'bg-red-600'
                : quality.noisePercent >= 25
                  ? 'bg-amber-500'
                  : 'bg-teal-600'
            }`}
            style={{ width: `${Math.max(4, quality.noisePercent)}%` }}
          />
        </div>
      </div>

      {(quality.rating === 'noisy' || quality.rating === 'too_quiet' || pendingNoisyConfirm) && (
        <div className={`flex items-start gap-2 text-xs leading-relaxed ${style.detail}`}>
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{quality.recommendation}</span>
        </div>
      )}

      {pendingNoisyConfirm && onReRecord && onTranscribeAnyway && (
        <div className="pt-1.5 border-t border-red-200/80 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={onReRecord}
            className="flex-1 min-h-[44px] px-3.5 py-2 bg-red-700 hover:bg-red-800 text-white text-xs font-semibold rounded-xl inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <Mic className="w-3.5 h-3.5" />
            <span>Re-record in Quieter Spot</span>
          </button>
          <button
            type="button"
            disabled={!isOnline || transcribing}
            onClick={onTranscribeAnyway}
            className="min-h-[44px] px-3.5 py-2 bg-white border border-red-300 hover:bg-red-50 disabled:opacity-50 text-red-900 text-xs font-semibold rounded-xl inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Transcribe Anyway</span>
          </button>
        </div>
      )}
    </div>
  );
};

