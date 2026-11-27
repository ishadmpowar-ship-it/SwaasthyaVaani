import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Baby,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  Edit3,
  FileText,
  HeartPulse,
  Home,
  Info,
  Loader2,
  Mic,
  Pause,
  Play,
  Plus,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
  User,
  Users,
  WifiOff,
} from 'lucide-react';
import {
  AlertRule,
  Beneficiary,
  HouseholdBeneficiaryDraft,
  HouseholdDetailItem,
  HouseholdDisplayCategory,
  HouseholdMultiVisitSavePayload,
  HouseholdSavedRecordSummary,
  TriggeredAlert,
  UiLanguage,
  VisitType,
} from '../types';
import { evaluateClinicalAlerts } from '../data/alertEngine';
import {
  extractHouseholdMultiBeneficiaries,
  transcribeAudioClip,
} from '../services/voiceApi';
import {
  analyzeLiveAudioWindow,
  AudioQualityReport,
  convertBlobToCleanWav,
  encodeRawPcmToCleanWav,
} from '../utils/audioWav';

export const HOUSEHOLD_DEMO_NARRATION =
  'Today I visited house number 125. There is a pregnant woman named Sunita Devi. She is seven months pregnant. Her weight is 55 kilograms and her blood pressure is 120 by 80. She has two children. Her first child Rahul is three years old and weighs 13 kilograms. Her second child Priya is six months old, weighs 6.5 kilograms, and received her scheduled vaccination today.';

interface HouseholdMultiVisitWorkflowProps {
  lang: UiLanguage;
  alertRules: AlertRule[];
  isOnline: boolean;
  defaultVillage: string;
  autoRunSample?: boolean;
  onSaveHouseholdRecords: (
    payload: HouseholdMultiVisitSavePayload
  ) => Promise<HouseholdSavedRecordSummary[]>;
  onBackToHome: () => void;
  onViewBeneficiaries: () => void;
  onOpenSupervisor: () => void;
  onInspectBeneficiary: (beneficiary: Beneficiary) => void;
}

type WorkflowStage = 'capture' | 'analyzing' | 'review' | 'saved';

const WORKFLOW_STAGES: Array<{ id: number; label: string }> = [
  { id: 1, label: 'Record household visit' },
  { id: 2, label: 'AI analyses narration' },
  { id: 3, label: 'Multiple beneficiaries identified' },
  { id: 4, label: 'Review separate records' },
  { id: 5, label: 'Confirm and save' },
];

const DISPLAY_CATEGORY_OPTIONS: Array<{
  displayCategory: HouseholdDisplayCategory;
  beneficiaryCategory: 'pregnant' | 'postnatal' | 'child' | 'general';
  defaultVisitType: VisitType;
}> = [
  {
    displayCategory: 'Pregnant Woman',
    beneficiaryCategory: 'pregnant',
    defaultVisitType: 'pregnancy_anc',
  },
  {
    displayCategory: 'Child',
    beneficiaryCategory: 'child',
    defaultVisitType: 'newborn_child',
  },
  {
    displayCategory: 'Infant',
    beneficiaryCategory: 'child',
    defaultVisitType: 'vaccination',
  },
  {
    displayCategory: 'Postnatal Mother',
    beneficiaryCategory: 'postnatal',
    defaultVisitType: 'pregnancy_anc',
  },
  {
    displayCategory: 'Household Member',
    beneficiaryCategory: 'general',
    defaultVisitType: 'general_home',
  },
];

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

function buildStructuredDataFromDraft(
  draft: HouseholdBeneficiaryDraft,
  householdVisitId: string,
  householdNumber: string
): Record<string, string> {
  const data: Record<string, string> = {
    householdVisitId,
    householdNumber: householdNumber || 'Unspecified',
    beneficiaryCategoryLabel: draft.displayCategory,
  };

  for (const item of draft.details) {
    const cleanVal = item.value.trim();
    if (!cleanVal) continue;
    const key = (item.key || item.label)
      .trim()
      .replace(/[^a-zA-Z0-9]+(.)/g, (_, chr: string) => chr.toUpperCase())
      .replace(/[^a-zA-Z0-9]/g, '');
    if (!key) continue;

    // Normalize common clinical labels to canonical alert-engine keys while preserving exact value
    const lowerLabel = item.label.toLowerCase();
    if (lowerLabel.includes('blood pressure') || lowerLabel === 'bp') {
      data.bloodPressure = cleanVal;
    } else if (lowerLabel.includes('hemoglobin') || lowerLabel === 'hb') {
      data.hemoglobin = cleanVal;
    } else if (lowerLabel.includes('weight')) {
      data.weightKg = cleanVal;
    } else if (lowerLabel.includes('pregnan') || lowerLabel.includes('gestation')) {
      data.gestationalWeeks = cleanVal;
    } else if (lowerLabel.includes('temp')) {
      data.temperatureC = cleanVal;
    } else if (lowerLabel.includes('missed') && lowerLabel.includes('vaccin')) {
      data.missedDoses = cleanVal;
    } else if (lowerLabel.includes('vaccin') || lowerLabel.includes('immuniz')) {
      data.dosesReceived = cleanVal;
    } else if (lowerLabel.includes('symptom') || lowerLabel.includes('danger')) {
      if (draft.visitType === 'newborn_child') {
        data.dangerSigns = cleanVal;
      } else {
        data.reportedSymptoms = cleanVal;
      }
    } else if (lowerLabel === 'age') {
      if (draft.visitType === 'vaccination') {
        data.childOrMotherAge = cleanVal;
      } else {
        data.childAge = cleanVal;
      }
    } else {
      data[key] = cleanVal;
    }
  }

  return data;
}

function getCategoryIcon(displayCategory: HouseholdDisplayCategory) {
  switch (displayCategory) {
    case 'Pregnant Woman':
    case 'Postnatal Mother':
      return { Icon: HeartPulse, boxClass: 'bg-teal-50 text-teal-700' };
    case 'Infant':
      return { Icon: Baby, boxClass: 'bg-indigo-50 text-indigo-700' };
    case 'Child':
      return { Icon: User, boxClass: 'bg-sky-50 text-sky-700' };
    default:
      return { Icon: Home, boxClass: 'bg-slate-100 text-slate-700' };
  }
}

export const HouseholdMultiVisitWorkflow: React.FC<HouseholdMultiVisitWorkflowProps> = ({
  lang,
  alertRules,
  isOnline,
  defaultVillage,
  autoRunSample = false,
  onSaveHouseholdRecords,
  onBackToHome,
  onViewBeneficiaries,
  onOpenSupervisor,
  onInspectBeneficiary,
}) => {
  const [stage, setStage] = useState<WorkflowStage>('capture');
  const [narrationText, setNarrationText] = useState<string>('');
  const [isSampleDemo, setIsSampleDemo] = useState<boolean>(false);
  const [showSampleScriptHelper, setShowSampleScriptHelper] = useState<boolean>(false);
  const [showTranscriptDetails, setShowTranscriptDetails] = useState<boolean>(true);

  // Extracted household state
  const [householdNumber, setHouseholdNumber] = useState<string>('');
  const [editingHouseholdNumber, setEditingHouseholdNumber] = useState<boolean>(false);
  const [village, setVillage] = useState<string>(defaultVillage);
  const [householdVisitId, setHouseholdVisitId] = useState<string>('');
  const [detectedLanguages, setDetectedLanguages] = useState<string[]>(['English']);
  const [visitSummary, setVisitSummary] = useState<string>('');
  const [cards, setCards] = useState<HouseholdBeneficiaryDraft[]>([]);
  const [editingCardId, setEditingCardId] = useState<string | null>(null);

  // Saved state
  const [saving, setSaving] = useState<boolean>(false);
  const [savedSummaries, setSavedSummaries] = useState<HouseholdSavedRecordSummary[]>([]);

  // Processing & error feedback
  const [processingLabel, setProcessingLabel] = useState<string>('');
  const [processingSubtext, setProcessingSubtext] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Voice recording state (lossless Web Audio PCM -> 16kHz WAV, matching VoiceVisitWorkflow)
  const [isRecording, setIsRecording] = useState<boolean>(false);
  const [recordingSeconds, setRecordingSeconds] = useState<number>(0);
  const [audioLevel, setAudioLevel] = useState<number>(0);
  const [liveQuality, setLiveQuality] = useState<AudioQualityReport | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [isPlayingAudio, setIsPlayingAudio] = useState<boolean>(false);

  const abortControllerRef = useRef<AbortController | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const scriptProcessorRef = useRef<ScriptProcessorNode | null>(null);
  const pcmChunksRef = useRef<Float32Array[]>([]);
  const sampleRateRef = useRef<number>(48000);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaChunksRef = useRef<Blob[]>([]);
  const liveRmsWindowRef = useRef<number[]>([]);
  const liveClippedFramesRef = useRef<number>(0);
  const recordingStartedAtRef = useRef<number>(0);
  const timerRef = useRef<number | null>(null);
  const playbackAudioRef = useRef<HTMLAudioElement | null>(null);
  const autoRanRef = useRef<boolean>(false);

  const cleanupAudioCapture = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (scriptProcessorRef.current) {
      try {
        scriptProcessorRef.current.disconnect();
      } catch {
        // Ignore
      }
      scriptProcessorRef.current = null;
    }
    if (audioContextRef.current) {
      audioContextRef.current.close().catch(() => {});
      audioContextRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      mediaStreamRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      cleanupAudioCapture();
      abortControllerRef.current?.abort();
      if (audioUrl) URL.revokeObjectURL(audioUrl);
    };
  }, [cleanupAudioCapture, audioUrl]);

  // Real AI analysis of narration (used by BOTH live mic recordings and "Try Sample Demo")
  const runHouseholdAiAnalysis = useCallback(
    async (textToAnalyse: string, sampleDemoFlag: boolean) => {
      const cleaned = textToAnalyse.trim();
      if (cleaned.length < 5) {
        setErrorMsg('Please record or enter a household visit narration before analysing.');
        return;
      }
      if (!isOnline) {
        setErrorMsg('Internet connection is required for AI multi-beneficiary analysis.');
        return;
      }

      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;

      setErrorMsg(null);
      setEditingCardId(null);
      setEditingHouseholdNumber(false);
      setNarrationText(cleaned);
      setIsSampleDemo(sampleDemoFlag);
      setStage('analyzing');
      setProcessingLabel('AI is analysing the household narration...');
      setProcessingSubtext(
        'Identifying the household number, separating each person, and structuring individual health details.'
      );

      try {
        const result = await extractHouseholdMultiBeneficiaries(
          {
            transcript: cleaned,
            uiLanguage: lang,
          },
          {
            signal: controller.signal,
            onRetry: (info) => {
              setProcessingSubtext(
                `${info.reason}. Retrying automatically (attempt ${info.attempt}/${info.maxAttempts})...`
              );
            },
          }
        );

        const extractedBeneficiaries = Array.isArray(result.beneficiaries)
          ? result.beneficiaries
          : [];
        if (extractedBeneficiaries.length === 0) {
          setStage('capture');
          setErrorMsg(
            'No individual beneficiaries could be identified from this narration. Please mention each person and their details clearly and try again.'
          );
          return;
        }

        const cleanHouse = (result.householdNumber || '').trim();
        const hhSlug = cleanHouse.replace(/[^a-zA-Z0-9]/g, '') || 'UNSPEC';
        const visitId = sampleDemoFlag
          ? `HV-${hhSlug}-DEMO`
          : `HV-${hhSlug}-${Date.now().toString(36).slice(-4).toUpperCase()}`;

        const mappedCards: HouseholdBeneficiaryDraft[] = extractedBeneficiaries.map((b, idx) => ({
          tempId: `card_${idx}_${Date.now()}`,
          name: (b.name || `Beneficiary ${idx + 1}`).trim(),
          displayCategory: b.displayCategory || 'Household Member',
          beneficiaryCategory: b.beneficiaryCategory || 'general',
          visitType: b.visitType || 'general_home',
          age: Number.isFinite(Number(b.age)) ? Number(b.age) : 0,
          ageUnit: b.ageUnit || 'years',
          gender: b.gender || 'female',
          details: Array.isArray(b.details)
            ? b.details.map((d) => ({
                key: d.key || d.label,
                label: d.label || d.key,
                value: d.value || '',
              }))
            : [],
          missingOrUncertain: Array.isArray(b.missingOrUncertain)
            ? b.missingOrUncertain.filter((m) => typeof m === 'string' && m.trim().length > 0)
            : [],
          evidenceSnippet: b.evidenceSnippet || '',
        }));

        setHouseholdNumber(cleanHouse);
        setVillage((result.village || '').trim() || defaultVillage);
        setHouseholdVisitId(visitId);
        setDetectedLanguages(
          Array.isArray(result.detectedLanguages) && result.detectedLanguages.length > 0
            ? result.detectedLanguages
            : ['English']
        );
        setVisitSummary(result.visitSummary || '');
        setCards(mappedCards);
        setStage('review');
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          setStage('capture');
          return;
        }
        setStage('capture');
        setErrorMsg(
          err instanceof Error
            ? err.message
            : 'Unable to analyse narration right now. Please try again.'
        );
      }
    },
    [defaultVillage, isOnline, lang]
  );

  // Trigger sample demo automatically if launched from the Home "Try Sample Demo" CTA
  useEffect(() => {
    if (autoRunSample && !autoRanRef.current) {
      autoRanRef.current = true;
      void runHouseholdAiAnalysis(HOUSEHOLD_DEMO_NARRATION, true);
    }
  }, [autoRunSample, runHouseholdAiAnalysis]);

  const handleTrySampleDemo = () => {
    void runHouseholdAiAnalysis(HOUSEHOLD_DEMO_NARRATION, true);
  };

  // Start real microphone recording
  const handleStartRecording = async () => {
    setErrorMsg(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setErrorMsg('Microphone recording is not available in this browser. You can type or paste a narration below.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      mediaStreamRef.current = stream;
      pcmChunksRef.current = [];
      mediaChunksRef.current = [];
      liveRmsWindowRef.current = [];
      liveClippedFramesRef.current = 0;
      recordingStartedAtRef.current = Date.now();

      if (audioUrl) {
        URL.revokeObjectURL(audioUrl);
        setAudioUrl(null);
      }

      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      audioContextRef.current = ctx;
      sampleRateRef.current = ctx.sampleRate || 48000;

      const source = ctx.createMediaStreamSource(stream);
      const processor = ctx.createScriptProcessor(4096, 1, 1);
      scriptProcessorRef.current = processor;

      processor.onaudioprocess = (event) => {
        const input = event.inputBuffer.getChannelData(0);
        const copy = new Float32Array(input.length);
        copy.set(input);
        pcmChunksRef.current.push(copy);

        let sumSq = 0;
        let peak = 0;
        for (let i = 0; i < copy.length; i++) {
          const abs = Math.abs(copy[i]);
          if (abs > peak) peak = abs;
          sumSq += copy[i] * copy[i];
        }
        const rms = Math.sqrt(sumSq / copy.length);
        if (peak >= 0.985) {
          liveClippedFramesRef.current += 1;
        }
        liveRmsWindowRef.current.push(rms);
        if (liveRmsWindowRef.current.length > 30) {
          liveRmsWindowRef.current.shift();
        }
        setAudioLevel(Math.min(100, Math.round(rms * 420)));
        if (liveRmsWindowRef.current.length >= 8) {
          const elapsedSec = (Date.now() - recordingStartedAtRef.current) / 1000;
          setLiveQuality(
            analyzeLiveAudioWindow(
              liveRmsWindowRef.current,
              liveClippedFramesRef.current,
              elapsedSec
            )
          );
        }
      };

      source.connect(processor);
      processor.connect(ctx.destination);

      // Parallel MediaRecorder fallback just in case ScriptProcessor yields 0 chunks on an unusual browser
      if (typeof MediaRecorder !== 'undefined') {
        try {
          const recorder = new MediaRecorder(stream);
          mediaRecorderRef.current = recorder;
          recorder.ondataavailable = (ev) => {
            if (ev.data && ev.data.size > 0) mediaChunksRef.current.push(ev.data);
          };
          recorder.start(250);
        } catch {
          mediaRecorderRef.current = null;
        }
      }

      setRecordingSeconds(0);
      setIsRecording(true);
      timerRef.current = window.setInterval(() => {
        setRecordingSeconds((s) => s + 1);
      }, 1000);
    } catch (err) {
      cleanupAudioCapture();
      setErrorMsg(
        err instanceof Error && err.name === 'NotAllowedError'
          ? 'Microphone permission was denied. Allow microphone access or use Try Sample Demo.'
          : 'Unable to access microphone. Please check your device settings or use Try Sample Demo.'
      );
    }
  };

  // Stop recording -> encode lossless 16kHz WAV -> transcribe via Gemini -> analyse household
  const handleStopRecording = async () => {
    setIsRecording(false);
    setAudioLevel(0);

    const recorder = mediaRecorderRef.current;
    const stopMediaRecorder = new Promise<void>((resolve) => {
      if (recorder && recorder.state !== 'inactive') {
        recorder.onstop = () => resolve();
        try {
          recorder.stop();
        } catch {
          resolve();
        }
      } else {
        resolve();
      }
    });

    await stopMediaRecorder;
    cleanupAudioCapture();

    try {
      let encodedBlob: Blob;
      let encodedMime = 'audio/wav';

      if (pcmChunksRef.current.length > 0) {
        const res = await encodeRawPcmToCleanWav(pcmChunksRef.current, sampleRateRef.current);
        encodedBlob = res.blob;
        encodedMime = res.mimeType;
      } else if (mediaChunksRef.current.length > 0) {
        const rawBlob = new Blob(mediaChunksRef.current, { type: 'audio/webm' });
        const res = await convertBlobToCleanWav(rawBlob);
        encodedBlob = res.blob;
        encodedMime = res.mimeType;
      } else {
        setErrorMsg('No audio was captured. Please try speaking closer to your microphone.');
        return;
      }

      const nextUrl = URL.createObjectURL(encodedBlob);
      setAudioUrl(nextUrl);

      if (!isOnline) {
        setErrorMsg('Internet connection is required to transcribe and analyse your voice recording.');
        return;
      }

      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;

      setStage('analyzing');
      setProcessingLabel('Transcribing voice recording...');
      setProcessingSubtext('Converting your household visit recording into verbatim text.');

      const audioBase64 = await blobToBase64(encodedBlob);
      const transcribed = await transcribeAudioClip(audioBase64, encodedMime, {
        signal: controller.signal,
        onRetry: (info) => {
          setProcessingSubtext(
            `${info.reason}. Retrying transcription (attempt ${info.attempt}/${info.maxAttempts})...`
          );
        },
      });

      const transcriptText = transcribed.transcript.trim();
      if (!transcriptText) {
        setStage('capture');
        setErrorMsg(
          'Could not detect clear speech in the recording. Please replay to verify or speak a little closer to the mic.'
        );
        return;
      }

      setNarrationText(transcriptText);
      // Automatically run Step 2 AI household analysis on the transcribed narration
      await runHouseholdAiAnalysis(transcriptText, false);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setStage('capture');
        return;
      }
      setStage('capture');
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Could not transcribe recording. Please try again.'
      );
    }
  };

  const handleTogglePlayback = () => {
    if (!audioUrl) return;
    if (!playbackAudioRef.current) {
      const audio = new Audio(audioUrl);
      audio.onended = () => setIsPlayingAudio(false);
      playbackAudioRef.current = audio;
    } else if (playbackAudioRef.current.src !== audioUrl) {
      playbackAudioRef.current.pause();
      const audio = new Audio(audioUrl);
      audio.onended = () => setIsPlayingAudio(false);
      playbackAudioRef.current = audio;
    }

    if (isPlayingAudio) {
      playbackAudioRef.current.pause();
      setIsPlayingAudio(false);
    } else {
      playbackAudioRef.current.currentTime = 0;
      playbackAudioRef.current.play().catch(() => {});
      setIsPlayingAudio(true);
    }
  };

  // Strictly isolated per-card immutable update helper (editing Card A never mutates Card B or C)
  const updateCardById = useCallback(
    (tempId: string, updater: (prev: HouseholdBeneficiaryDraft) => HouseholdBeneficiaryDraft) => {
      setCards((prevCards) =>
        prevCards.map((card) => (card.tempId === tempId ? updater(card) : card))
      );
    },
    []
  );

  const handleUpdateCardDetail = (
    tempId: string,
    detailIndex: number,
    patch: Partial<HouseholdDetailItem>
  ) => {
    updateCardById(tempId, (card) => ({
      ...card,
      details: card.details.map((d, idx) => (idx === detailIndex ? { ...d, ...patch } : d)),
    }));
  };

  const handleAddCardDetail = (tempId: string) => {
    updateCardById(tempId, (card) => ({
      ...card,
      details: [...card.details, { key: `note_${Date.now()}`, label: 'Detail', value: '' }],
    }));
  };

  const handleRemoveCardDetail = (tempId: string, detailIndex: number) => {
    updateCardById(tempId, (card) => ({
      ...card,
      details: card.details.filter((_, idx) => idx !== detailIndex),
    }));
  };

  const handleChangeCardCategory = (tempId: string, nextDisplay: HouseholdDisplayCategory) => {
    const preset = DISPLAY_CATEGORY_OPTIONS.find((o) => o.displayCategory === nextDisplay);
    if (!preset) return;
    updateCardById(tempId, (card) => ({
      ...card,
      displayCategory: preset.displayCategory,
      beneficiaryCategory: preset.beneficiaryCategory,
      visitType: preset.defaultVisitType,
    }));
  };

  // Compute deterministic clinical rule alerts per card (strictly from approved rules — never invented)
  const cardComputedData = useMemo(() => {
    const map = new Map<
      string,
      { structuredData: Record<string, string>; alerts: TriggeredAlert[] }
    >();
    for (const card of cards) {
      const structuredData = buildStructuredDataFromDraft(card, householdVisitId, householdNumber);
      const alerts = evaluateClinicalAlerts(card.visitType, structuredData, alertRules);
      map.set(card.tempId, { structuredData, alerts });
    }
    return map;
  }, [cards, householdVisitId, householdNumber, alertRules]);

  // Confirm & Save All Records
  const handleConfirmAndSaveAll = async () => {
    if (cards.length === 0 || saving) return;
    setErrorMsg(null);
    setEditingCardId(null);
    setSaving(true);
    try {
      const payload: HouseholdMultiVisitSavePayload = {
        householdNumber: householdNumber.trim() || '125',
        village: village.trim() || defaultVillage,
        householdVisitId: householdVisitId || `HV-${Date.now().toString(36).toUpperCase()}`,
        transcript: narrationText.trim(),
        detectedLanguages,
        isSampleDemo,
        records: cards.map((card) => {
          const computed = cardComputedData.get(card.tempId);
          return {
            draft: card,
            structuredData:
              computed?.structuredData ||
              buildStructuredDataFromDraft(card, householdVisitId, householdNumber),
            alerts: computed?.alerts || [],
          };
        }),
      };

      const summaries = await onSaveHouseholdRecords(payload);
      setSavedSummaries(summaries);
      setStage('saved');
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Could not save the household records. Please try again.'
      );
    } finally {
      setSaving(false);
    }
  };

  // Reset cleanly for repeatable demos ("Start New Visit")
  const handleStartNewVisit = () => {
    abortControllerRef.current?.abort();
    cleanupAudioCapture();
    if (audioUrl) {
      URL.revokeObjectURL(audioUrl);
      setAudioUrl(null);
    }
    setStage('capture');
    setNarrationText('');
    setIsSampleDemo(false);
    setHouseholdNumber('');
    setEditingHouseholdNumber(false);
    setVillage(defaultVillage);
    setHouseholdVisitId('');
    setDetectedLanguages(['English']);
    setVisitSummary('');
    setCards([]);
    setEditingCardId(null);
    setSavedSummaries([]);
    setErrorMsg(null);
    setRecordingSeconds(0);
    setLiveQuality(null);
  };

  // Map internal stage to the 5 visible numbered stages
  const activeStageNumber =
    stage === 'capture' ? 1 : stage === 'analyzing' ? 2 : stage === 'review' ? 4 : 5;

  const formatTimer = (sec: number) => {
    const mins = Math.floor(sec / 60);
    const rem = sec % 60;
    return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  };

  return (
    <div className="space-y-6">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBackToHome}
          className="min-h-[44px] px-3.5 py-2 text-sm font-semibold text-slate-700 hover:text-slate-900 hover:bg-slate-200/70 rounded-xl inline-flex items-center gap-2 transition-colors whitespace-nowrap cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to Home
        </button>

        <div className="text-right">
          <p className="text-xs font-semibold text-teal-800">
            One Recording → One Household Visit → Multiple Separate Beneficiary Records
          </p>
        </div>
      </div>

      {/* 5-Stage Visible Workflow Progress Bar */}
      <nav
        aria-label="Household visit workflow stages"
        className="bg-white border border-slate-200 rounded-2xl p-4"
      >
        <ol className="grid grid-cols-1 sm:grid-cols-5 gap-3">
          {WORKFLOW_STAGES.map((step) => {
            const isCompleted =
              stage === 'saved'
                ? true
                : stage === 'review'
                  ? step.id <= 3
                  : step.id < activeStageNumber;
            const isActive = stage !== 'saved' && step.id === activeStageNumber;

            return (
              <li
                key={step.id}
                className={`flex items-center gap-2.5 p-2.5 rounded-xl border transition-colors ${
                  isActive
                    ? 'bg-teal-50/70 border-teal-300 text-teal-950'
                    : isCompleted
                      ? 'bg-emerald-50/50 border-emerald-200 text-emerald-950'
                      : 'bg-slate-50/60 border-slate-200/80 text-slate-500'
                }`}
              >
                <span
                  className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold font-mono-num shrink-0 ${
                    isCompleted
                      ? 'bg-emerald-600 text-white'
                      : isActive
                        ? 'bg-teal-700 text-white'
                        : 'bg-slate-200 text-slate-600'
                  }`}
                >
                  {isCompleted ? <Check className="w-3.5 h-3.5" /> : step.id}
                </span>
                <span className="text-xs font-semibold leading-snug">{step.label}</span>
              </li>
            );
          })}
        </ol>
      </nav>

      {/* Error Banner */}
      {errorMsg && (
        <div
          role="alert"
          className="flex items-start gap-3 p-4 rounded-2xl bg-red-50 border border-red-200 text-sm text-red-950"
        >
          <AlertTriangle className="w-5 h-5 text-red-700 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-semibold">Attention needed</p>
            <p className="text-xs text-red-900">{errorMsg}</p>
          </div>
        </div>
      )}

      {/* STAGE 1: RECORD OR TRY SAMPLE DEMO */}
      {stage === 'capture' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Voice Recording & Narration Input */}
          <section className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl p-6 space-y-5">
            <div className="space-y-1">
              <h1 className="font-display text-2xl font-bold text-slate-900">
                Record Household Visit
              </h1>
              <p className="text-sm text-slate-600 leading-relaxed">
                Speak naturally about everyone seen during a single house visit. SwasthyaVaani will separate each family member into an editable individual beneficiary record.
              </p>
            </div>

            {!isOnline && (
              <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950">
                <WifiOff className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                <span>You are offline. Reconnect to run AI multi-beneficiary extraction.</span>
              </div>
            )}

            {/* Live Microphone Control */}
            <div className="p-5 rounded-2xl bg-slate-50 border border-slate-200 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  {!isRecording ? (
                    <button
                      type="button"
                      onClick={handleStartRecording}
                      className="min-h-[52px] px-5 py-3 bg-teal-700 hover:bg-teal-800 text-white text-sm font-bold rounded-xl inline-flex items-center gap-2.5 transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <Mic className="w-5 h-5" />
                      Start Voice Recording
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={handleStopRecording}
                      className="min-h-[52px] px-5 py-3 bg-red-600 hover:bg-red-700 text-white text-sm font-bold rounded-xl inline-flex items-center gap-2.5 transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <Square className="w-4 h-4 fill-current" />
                      Stop & Analyse Recording
                    </button>
                  )}

                  {audioUrl && !isRecording && (
                    <button
                      type="button"
                      onClick={handleTogglePlayback}
                      className="min-h-[44px] px-3.5 py-2 bg-white hover:bg-slate-100 border border-slate-200 text-slate-800 text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                    >
                      {isPlayingAudio ? (
                        <Pause className="w-4 h-4 text-teal-700" />
                      ) : (
                        <Play className="w-4 h-4 text-teal-700" />
                      )}
                      {isPlayingAudio ? 'Pause Audio' : 'Replay Audio'}
                    </button>
                  )}
                </div>

                {isRecording && (
                  <div className="flex items-center gap-2 text-red-700 font-mono-num text-sm font-bold">
                    <span className="w-2.5 h-2.5 rounded-full bg-red-600 animate-pulse" />
                    <span>{formatTimer(recordingSeconds)}</span>
                  </div>
                )}
              </div>

              {isRecording && (
                <div className="space-y-1.5">
                  <div className="h-2 w-full bg-slate-200 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-teal-600 transition-all duration-100"
                      style={{ width: `${Math.max(6, audioLevel)}%` }}
                    />
                  </div>
                  <p className="text-xs text-slate-600">
                    {liveQuality
                      ? `${liveQuality.summary} — speak clearly about the house number and each family member.`
                      : 'Listening... mention the house number and each person seen during your visit.'}
                  </p>
                </div>
              )}

              {/* Collapsible Read-Aloud Script Helper for live mic demo */}
              <div className="pt-1 border-t border-slate-200/80">
                <button
                  type="button"
                  onClick={() => setShowSampleScriptHelper((v) => !v)}
                  className="text-xs font-semibold text-teal-800 hover:underline inline-flex items-center gap-1 cursor-pointer"
                >
                  {showSampleScriptHelper ? (
                    <ChevronUp className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
                  Read sample narration aloud while recording
                </button>
                {showSampleScriptHelper && (
                  <p className="mt-2 p-3 rounded-xl bg-white border border-slate-200 text-xs text-slate-700 leading-relaxed">
                    “{HOUSEHOLD_DEMO_NARRATION}”
                  </p>
                )}
              </div>
            </div>

            {/* Narration Text Box + Manual Analyse CTA */}
            <div className="space-y-2.5">
              <label
                htmlFor="household-narration-input"
                className="block text-xs font-semibold text-slate-700"
              >
                Household Visit Narration (auto-filled after recording, or edit/enter directly)
              </label>
              <textarea
                id="household-narration-input"
                rows={4}
                value={narrationText}
                onChange={(e) => {
                  setNarrationText(e.target.value);
                  setIsSampleDemo(false);
                }}
                placeholder="Example: Today I visited house number 125. There is a pregnant woman named Sunita Devi..."
                className="w-full p-3.5 bg-white border border-slate-200 rounded-xl text-sm text-slate-900 leading-relaxed focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
              <div className="flex flex-wrap items-center justify-between gap-3">
                <span className="text-xs text-slate-500">
                  Supports English, Hindi, Marathi, Tamil, Telugu, Malayalam, Punjabi & Gujarati.
                </span>
                <button
                  type="button"
                  onClick={() => void runHouseholdAiAnalysis(narrationText, false)}
                  disabled={narrationText.trim().length < 5 || !isOnline || isRecording}
                  className="min-h-[44px] px-4 py-2 bg-slate-900 hover:bg-slate-800 disabled:opacity-45 text-white text-xs sm:text-sm font-semibold rounded-xl inline-flex items-center gap-2 whitespace-nowrap cursor-pointer"
                >
                  <Sparkles className="w-4 h-4" />
                  Analyse Narration with AI
                </button>
              </div>
            </div>
          </section>

          {/* Right: Live Demo Card ("Try Sample Demo") */}
          <aside className="lg:col-span-5 bg-teal-950 text-white rounded-2xl p-6 space-y-5">
            <div className="space-y-2">
              <p className="text-xs font-semibold text-teal-300">
                Live Hackathon Demo · Synthetic Sample Data
              </p>
              <h2 className="font-display text-xl font-bold text-white leading-snug">
                Try the 3-Beneficiary Household Visit Demo
              </h2>
              <p className="text-xs text-teal-100 leading-relaxed">
                Load one realistic ASHA home-visit narration for <strong className="text-white">House 125</strong> and watch AI automatically separate it into three structured, editable beneficiary records.
              </p>
            </div>

            <div className="p-4 rounded-xl bg-white/10 border border-white/15 space-y-2">
              <p className="text-[11px] font-semibold text-teal-200 uppercase tracking-wide">
                Sample Narration (House 125)
              </p>
              <p className="text-xs text-teal-50 leading-relaxed">
                “{HOUSEHOLD_DEMO_NARRATION}”
              </p>
            </div>

            <div className="grid grid-cols-3 gap-2.5 text-center">
              <div className="p-2.5 rounded-xl bg-white/10">
                <p className="font-mono-num text-lg font-bold text-white">1</p>
                <p className="text-[11px] text-teal-200">Voice Narration</p>
              </div>
              <div className="p-2.5 rounded-xl bg-white/10">
                <p className="font-mono-num text-lg font-bold text-white">1</p>
                <p className="text-[11px] text-teal-200">Household Visit</p>
              </div>
              <div className="p-2.5 rounded-xl bg-white/10">
                <p className="font-mono-num text-lg font-bold text-white">3</p>
                <p className="text-[11px] text-teal-200">Separate Records</p>
              </div>
            </div>

            <button
              type="button"
              onClick={handleTrySampleDemo}
              disabled={!isOnline || isRecording}
              className="w-full min-h-[50px] px-5 py-3 bg-white hover:bg-teal-50 disabled:opacity-50 text-teal-950 text-sm font-bold rounded-xl transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
            >
              <Sparkles className="w-4 h-4 text-teal-700" />
              Try Sample Demo
            </button>

            <p className="text-[11px] text-teal-200/90 leading-relaxed">
              Uses real Gemini AI extraction — nothing is pre-filled or faked. Demo records are clearly marked as synthetic and repeatable without creating duplicates.
            </p>
          </aside>
        </div>
      )}

      {/* STAGE 2: HONEST AI PROCESSING VIEW */}
      {stage === 'analyzing' && (
        <section
          aria-live="polite"
          className="bg-white border border-slate-200 rounded-2xl p-8 max-w-2xl mx-auto space-y-6 text-center"
        >
          <div className="w-14 h-14 rounded-2xl bg-teal-50 text-teal-700 flex items-center justify-center mx-auto">
            <Loader2 className="w-7 h-7 animate-spin" />
          </div>

          <div className="space-y-2">
            <h2 className="font-display text-xl font-bold text-slate-900">
              {processingLabel || 'AI is analysing the household narration...'}
            </h2>
            <p className="text-sm text-slate-600 max-w-lg mx-auto leading-relaxed">
              {processingSubtext}
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-left">
            {[
              'Detecting household number',
              'Identifying separate family members',
              'Structuring health details without mixing',
            ].map((item) => (
              <div
                key={item}
                className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 flex items-center gap-2 text-xs font-medium text-slate-700"
              >
                <Loader2 className="w-3.5 h-3.5 animate-spin text-teal-700 shrink-0" />
                <span>{item}</span>
              </div>
            ))}
          </div>

          {narrationText && (
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-left space-y-1">
              <p className="text-[11px] font-semibold text-slate-500">Narration being analysed</p>
              <p className="text-xs text-slate-700 leading-relaxed">“{narrationText}”</p>
            </div>
          )}

          <div>
            <button
              type="button"
              onClick={() => {
                abortControllerRef.current?.abort();
                setStage('capture');
              }}
              className="min-h-[42px] px-4 py-2 text-xs font-semibold text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-xl cursor-pointer"
            >
              Cancel Analysis
            </button>
          </div>
        </section>
      )}

      {/* STAGE 3 & 4: ONE IMPRESSIVE CONFIRMATION SCREEN */}
      {stage === 'review' && (
        <div className="space-y-6">
          {/* Header Banner */}
          <section className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5">
            <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
              <div className="space-y-1.5">
                <div className="inline-flex items-center gap-2 text-xs font-semibold text-emerald-800">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                  <span>AI Household Separation Complete</span>
                </div>
                <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
                  Household Visit Successfully Analysed
                </h1>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm text-slate-700 pt-0.5">
                  {editingHouseholdNumber ? (
                    <span className="inline-flex items-center gap-1.5">
                      <span className="font-semibold">Household:</span>
                      <input
                        type="text"
                        value={householdNumber}
                        onChange={(e) => setHouseholdNumber(e.target.value)}
                        aria-label="Household number"
                        className="w-24 px-2 py-1 border border-teal-400 rounded-lg text-sm font-mono-num font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600"
                      />
                      <button
                        type="button"
                        onClick={() => setEditingHouseholdNumber(false)}
                        className="px-2 py-1 bg-teal-700 text-white text-xs font-semibold rounded-lg cursor-pointer"
                      >
                        Done
                      </button>
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 font-semibold text-slate-900">
                      <Home className="w-4 h-4 text-teal-700" />
                      <span>
                        Household:{' '}
                        <span className="font-mono-num">
                          {householdNumber || 'Not specified'}
                        </span>
                      </span>
                      <button
                        type="button"
                        onClick={() => setEditingHouseholdNumber(true)}
                        className="text-xs font-medium text-teal-800 hover:underline ml-1 cursor-pointer"
                      >
                        Edit
                      </button>
                    </span>
                  )}

                  <span aria-hidden="true" className="text-slate-300">
                    ·
                  </span>
                  <span className="font-semibold text-teal-800">
                    <span className="font-mono-num">{cards.length}</span>{' '}
                    {cards.length === 1 ? 'beneficiary' : 'beneficiaries'} identified
                  </span>
                  <span aria-hidden="true" className="text-slate-300">
                    ·
                  </span>
                  <span className="text-xs text-slate-500 font-mono-num">
                    Visit ID: {householdVisitId}
                  </span>
                </div>
              </div>

              <button
                type="button"
                onClick={handleStartNewVisit}
                className="min-h-[42px] px-3.5 py-2 bg-slate-100 hover:bg-slate-200/80 text-slate-800 text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Record Different Visit
              </button>
            </div>

            {/* Demo Mode Transparency Notice */}
            {isSampleDemo && (
              <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700">
                <Info className="w-4 h-4 text-teal-700 shrink-0 mt-0.5" />
                <span>
                  <strong className="text-slate-900">Demonstration Mode (Synthetic Sample Data):</strong>{' '}
                  Records saved from this sample narration are stored only in your SwasthyaVaani demo workspace — not submitted to any live government health portal.
                </span>
              </div>
            )}

            {/* Top 3 Visual Indicators */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-1">
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/90 flex items-center gap-3.5">
                <div className="w-11 h-11 rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center shrink-0">
                  <Home className="w-5 h-5" />
                </div>
                <div>
                  <p className="font-mono-num text-2xl font-bold text-slate-900 leading-none">1</p>
                  <p className="text-xs font-semibold text-slate-700 mt-1">Household visit</p>
                  <p className="text-[11px] text-slate-500">
                    House {householdNumber || '—'} · {village}
                  </p>
                </div>
              </div>

              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/90 flex items-center gap-3.5">
                <div className="w-11 h-11 rounded-xl bg-sky-50 text-sky-700 flex items-center justify-center shrink-0">
                  <Users className="w-5 h-5" />
                </div>
                <div>
                  <p className="font-mono-num text-2xl font-bold text-slate-900 leading-none">
                    {cards.length}
                  </p>
                  <p className="text-xs font-semibold text-slate-700 mt-1">
                    {cards.length === 1 ? 'Beneficiary' : 'Beneficiaries'} identified
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Extracted from one voice narration
                  </p>
                </div>
              </div>

              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/90 flex items-center gap-3.5">
                <div className="w-11 h-11 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
                  <ClipboardCheck className="w-5 h-5" />
                </div>
                <div>
                  <p className="font-mono-num text-2xl font-bold text-slate-900 leading-none">
                    {cards.length}
                  </p>
                  <p className="text-xs font-semibold text-slate-700 mt-1">
                    Separate records ready for review
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Each card editable independently
                  </p>
                </div>
              </div>
            </div>

            {/* Preserved Original Narration & Transcript */}
            <div className="border-t border-slate-200/80 pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setShowTranscriptDetails((v) => !v)}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 hover:text-slate-900 cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5 text-teal-700" />
                  <span>
                    Preserved Original Narration ({detectedLanguages.join(' · ')})
                  </span>
                  {showTranscriptDetails ? (
                    <ChevronUp className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
                </button>

                {audioUrl && (
                  <button
                    type="button"
                    onClick={handleTogglePlayback}
                    className="min-h-[34px] px-3 py-1 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                  >
                    {isPlayingAudio ? (
                      <Pause className="w-3.5 h-3.5 text-teal-700" />
                    ) : (
                      <Play className="w-3.5 h-3.5 text-teal-700" />
                    )}
                    {isPlayingAudio ? 'Pause Recording' : 'Replay Recording'}
                  </button>
                )}
              </div>

              {showTranscriptDetails && (
                <div className="mt-2.5 p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 space-y-1.5">
                  <p className="text-xs text-slate-800 leading-relaxed">“{narrationText}”</p>
                  {visitSummary && (
                    <p className="text-[11px] text-slate-500">Summary: {visitSummary}</p>
                  )}
                </div>
              )}
            </div>
          </section>

          {/* 3 Separate Beneficiary Cards Side-by-Side (Desktop) / Stacked (Mobile) */}
          <section aria-label="Identified beneficiary records">
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 items-stretch">
              {cards.map((card, index) => {
                const isEditing = editingCardId === card.tempId;
                const { Icon, boxClass } = getCategoryIcon(card.displayCategory);
                const computed = cardComputedData.get(card.tempId);
                const alerts = computed?.alerts || [];

                return (
                  <article
                    key={card.tempId}
                    className={`bg-white rounded-2xl border transition-colors flex flex-col justify-between ${
                      isEditing ? 'border-teal-500 ring-2 ring-teal-500/20' : 'border-slate-200'
                    }`}
                  >
                    <div className="p-5 space-y-4">
                      {/* Card Header */}
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-start gap-3 min-w-0">
                          <div
                            className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${boxClass}`}
                          >
                            <Icon className="w-5 h-5" />
                          </div>
                          <div className="min-w-0">
                            <p className="text-[11px] font-semibold text-slate-500 font-mono-num">
                              Card {index + 1} · Household {householdNumber || '—'}
                            </p>
                            {!isEditing ? (
                              <>
                                <h2 className="font-display text-lg font-bold text-slate-900 truncate">
                                  {card.name}
                                </h2>
                                <p className="text-xs font-semibold text-teal-800">
                                  Category: {card.displayCategory}
                                </p>
                              </>
                            ) : (
                              <p className="text-xs font-semibold text-teal-800 mt-0.5">
                                Editing this record only
                              </p>
                            )}
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => setEditingCardId(isEditing ? null : card.tempId)}
                          className={`min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                            isEditing
                              ? 'bg-teal-700 text-white hover:bg-teal-800'
                              : 'bg-slate-100 hover:bg-slate-200/80 text-slate-800'
                          }`}
                        >
                          {isEditing ? (
                            <>
                              <Check className="w-3.5 h-3.5" />
                              Done
                            </>
                          ) : (
                            <>
                              <Edit3 className="w-3.5 h-3.5" />
                              Edit
                            </>
                          )}
                        </button>
                      </div>

                      {/* Read Mode vs Inline Isolated Edit Mode */}
                      {!isEditing ? (
                        <div className="space-y-3">
                          <dl className="divide-y divide-slate-100 border-t border-b border-slate-100">
                            {card.details.filter((d) => d.value.trim()).length === 0 ? (
                              <div className="py-3 text-xs text-slate-500">
                                No individual details captured yet. Tap Edit to add details.
                              </div>
                            ) : (
                              card.details
                                .filter((d) => d.value.trim())
                                .map((item, dIdx) => (
                                  <div
                                    key={`${card.tempId}_${dIdx}`}
                                    className="py-2.5 flex items-baseline justify-between gap-3 text-sm"
                                  >
                                    <dt className="text-slate-600 font-medium shrink-0">
                                      {item.label}
                                    </dt>
                                    <dd className="text-slate-900 font-semibold text-right font-mono-num">
                                      {item.value}
                                    </dd>
                                  </div>
                                ))
                            )}
                          </dl>

                          {/* Missing or Uncertain Information (if any) */}
                          {card.missingOrUncertain.length > 0 && (
                            <div className="p-3 rounded-xl bg-amber-50/70 border border-amber-200/80 space-y-1">
                              <p className="text-[11px] font-semibold text-amber-900 inline-flex items-center gap-1.5">
                                <Info className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                                Missing or not mentioned in narration
                              </p>
                              <ul className="text-xs text-amber-950 space-y-0.5 pl-5 list-disc">
                                {card.missingOrUncertain.map((note, nIdx) => (
                                  <li key={nIdx}>{note}</li>
                                ))}
                              </ul>
                            </div>
                          )}

                          {/* Approved Deterministic Clinical Rule Alerts ONLY */}
                          {alerts.length > 0 && (
                            <div className="space-y-2">
                              {alerts.map((al) => (
                                <div
                                  key={al.code}
                                  className={`p-3 rounded-xl border text-xs space-y-1 ${
                                    al.severity === 'high'
                                      ? 'bg-red-50 border-red-200 text-red-950'
                                      : 'bg-amber-50 border-amber-200 text-amber-950'
                                  }`}
                                >
                                  <p className="font-bold inline-flex items-center gap-1.5">
                                    <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                                    {al.title}
                                  </p>
                                  <p>{al.reason}</p>
                                  <p className="text-[11px] opacity-90">{al.recommendation}</p>
                                </div>
                              ))}
                            </div>
                          )}

                          {card.evidenceSnippet && (
                            <p className="text-[11px] text-slate-500 leading-relaxed">
                              From narration: “{card.evidenceSnippet}”
                            </p>
                          )}
                        </div>
                      ) : (
                        <div className="space-y-3 pt-1">
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                              Beneficiary Name
                            </label>
                            <input
                              type="text"
                              value={card.name}
                              onChange={(e) =>
                                updateCardById(card.tempId, (prev) => ({
                                  ...prev,
                                  name: e.target.value,
                                }))
                              }
                              className="w-full min-h-[40px] px-3 py-1.5 bg-white border border-slate-300 rounded-xl text-sm font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600"
                            />
                          </div>

                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                              Category
                            </label>
                            <select
                              value={card.displayCategory}
                              onChange={(e) =>
                                handleChangeCardCategory(
                                  card.tempId,
                                  e.target.value as HouseholdDisplayCategory
                                )
                              }
                              className="w-full min-h-[40px] px-3 py-1.5 bg-white border border-slate-300 rounded-xl text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600"
                            >
                              {DISPLAY_CATEGORY_OPTIONS.map((opt) => (
                                <option key={opt.displayCategory} value={opt.displayCategory}>
                                  {opt.displayCategory}
                                </option>
                              ))}
                            </select>
                          </div>

                          <div className="space-y-2">
                            <div className="flex items-center justify-between">
                              <span className="text-[11px] font-semibold text-slate-600">
                                Health Details
                              </span>
                              <button
                                type="button"
                                onClick={() => handleAddCardDetail(card.tempId)}
                                className="text-xs font-semibold text-teal-800 hover:underline inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Plus className="w-3.5 h-3.5" />
                                Add Field
                              </button>
                            </div>

                            {card.details.map((detail, dIdx) => (
                              <div
                                key={`${card.tempId}_edit_${dIdx}`}
                                className="flex items-center gap-2"
                              >
                                <input
                                  type="text"
                                  value={detail.label}
                                  onChange={(e) =>
                                    handleUpdateCardDetail(card.tempId, dIdx, {
                                      label: e.target.value,
                                    })
                                  }
                                  placeholder="Label"
                                  aria-label="Detail label"
                                  className="w-2/5 min-h-[38px] px-2.5 py-1 bg-slate-50 border border-slate-200 rounded-lg text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-teal-600"
                                />
                                <input
                                  type="text"
                                  value={detail.value}
                                  onChange={(e) =>
                                    handleUpdateCardDetail(card.tempId, dIdx, {
                                      value: e.target.value,
                                    })
                                  }
                                  placeholder="Value"
                                  aria-label="Detail value"
                                  className="flex-1 min-h-[38px] px-2.5 py-1 bg-white border border-slate-300 rounded-lg text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600"
                                />
                                <button
                                  type="button"
                                  onClick={() => handleRemoveCardDetail(card.tempId, dIdx)}
                                  aria-label={`Remove ${detail.label}`}
                                  className="min-h-[38px] min-w-[34px] flex items-center justify-center text-slate-400 hover:text-red-600 rounded-lg cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Shared Household Visit Linkage Footer */}
                    <div className="px-5 py-3 bg-slate-50/80 border-t border-slate-100 rounded-b-2xl flex items-center justify-between gap-2 text-[11px] text-slate-600">
                      <span className="inline-flex items-center gap-1.5 font-medium">
                        <Home className="w-3.5 h-3.5 text-teal-700" />
                        Household {householdNumber || '—'} · Same Visit
                      </span>
                      <span className="font-mono-num text-slate-500">{householdVisitId}</span>
                    </div>
                  </article>
                );
              })}
            </div>
          </section>

          {/* Prominent Bottom Confirm & Save Bar */}
          <section className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-0.5">
              <p className="text-sm font-bold text-slate-900">
                Ready to save {cards.length} separate beneficiary{' '}
                {cards.length === 1 ? 'record' : 'records'}
              </p>
              <p className="text-xs text-slate-600">
                Each person will be linked to Household{' '}
                <span className="font-mono-num font-semibold text-slate-800">
                  {householdNumber || '125'}
                </span>{' '}
                and shared Visit ID{' '}
                <span className="font-mono-num font-semibold text-slate-800">
                  {householdVisitId}
                </span>
                .
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={handleStartNewVisit}
                disabled={saving}
                className="min-h-[48px] px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-800 text-sm font-semibold rounded-xl whitespace-nowrap cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmAndSaveAll}
                disabled={saving || cards.length === 0}
                className="min-h-[52px] px-6 py-3 bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white text-sm font-bold rounded-xl transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
              >
                {saving ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Saving Records...
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-5 h-5" />
                    CONFIRM & SAVE ALL {cards.length} {cards.length === 1 ? 'RECORD' : 'RECORDS'}
                  </>
                )}
              </button>
            </div>
          </section>
        </div>
      )}

      {/* STAGE 5: CONFIRMATION & REPEATABLE COMPLETION SCREEN */}
      {stage === 'saved' && (
        <section className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-start gap-4 pb-5 border-b border-slate-200">
            <div className="w-12 h-12 rounded-2xl bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
              <CheckCircle2 className="w-7 h-7" />
            </div>
            <div className="space-y-1.5">
              <h1 className="font-display text-2xl font-bold text-slate-900">
                Visit saved successfully! {savedSummaries.length} beneficiary{' '}
                {savedSummaries.length === 1 ? 'record has' : 'records have'} been created.
              </h1>
              <p className="text-sm text-slate-600">
                All {savedSummaries.length} separate records are linked to{' '}
                <strong className="text-slate-900">
                  Household {householdNumber || '125'}
                </strong>{' '}
                under shared Visit ID{' '}
                <span className="font-mono-num font-semibold text-slate-900">
                  {householdVisitId}
                </span>{' '}
                and are now available in Beneficiary History and the Supervisor Dashboard.
              </p>
              {savedSummaries.some((s) => s.wasUpdatedExisting) && (
                <p className="text-xs text-teal-800 font-medium">
                  Duplicate protection active: existing demo profiles and visit entries for Household{' '}
                  {householdNumber || '125'} were updated in place without creating duplicates.
                </p>
              )}
              {isSampleDemo && (
                <p className="text-xs text-slate-500">
                  Demonstration mode: Synthetic sample records are stored only in this demo workspace and are not sent to any government health system.
                </p>
              )}
            </div>
          </div>

          {/* Saved Records Summary Cards */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {savedSummaries.map((item) => (
              <button
                key={item.visit.id}
                type="button"
                onClick={() => onInspectBeneficiary(item.beneficiary)}
                className="text-left p-4 rounded-xl border border-slate-200 hover:border-teal-500 bg-slate-50/50 hover:bg-teal-50/30 transition-colors space-y-2 cursor-pointer"
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="font-display text-base font-bold text-slate-900 truncate">
                    {item.beneficiary.name}
                  </p>
                  <span className="text-[11px] font-semibold text-emerald-700 shrink-0">
                    Saved
                  </span>
                </div>
                <p className="text-xs text-slate-600">
                  Household <span className="font-mono-num">{item.beneficiary.householdId}</span> ·{' '}
                  {item.visit.structuredData?.beneficiaryCategoryLabel || item.beneficiary.category}
                </p>
                <p className="text-[11px] font-mono-num text-slate-500">
                  Visit {item.visit.structuredData?.householdVisitId || householdVisitId} ·{' '}
                  {item.visit.visitDate}
                </p>
                <p className="text-xs font-semibold text-teal-800 pt-1">
                  Inspect visit history →
                </p>
              </button>
            ))}
          </div>

          {/* Next Actions */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <button
              type="button"
              onClick={handleStartNewVisit}
              className="min-h-[48px] px-5 py-2.5 bg-teal-700 hover:bg-teal-800 text-white text-sm font-bold rounded-xl inline-flex items-center gap-2 whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Start New Visit
            </button>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={onViewBeneficiaries}
                className="min-h-[44px] px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs sm:text-sm font-semibold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <Users className="w-4 h-4" />
                View Beneficiaries
              </button>
              <button
                type="button"
                onClick={onOpenSupervisor}
                className="min-h-[44px] px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs sm:text-sm font-semibold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <ShieldCheck className="w-4 h-4" />
                Open Supervisor Dashboard
              </button>
            </div>
          </div>
        </section>
      )}
    </div>
  );
};
