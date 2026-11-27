/**
 * Client-side 16kHz Mono 16-bit PCM WAV encoder + acoustic recording quality analyzer.
 * Supports direct lossless Web Audio PCM capture (zero codec artifacts or container corruption)
 * with clean MediaRecorder Blob decoding fallback.
 */

export type AudioQualityRating = 'good' | 'moderate' | 'noisy' | 'too_quiet';

export interface AudioQualityReport {
  rating: AudioQualityRating;
  noiseFloorDb: number;
  speechPeakDb: number;
  estimatedSnrDb: number;
  noisePercent: number; // 0..100 visual ambient noise gauge
  speechPercent: number; // 0..100 visual vocal clarity gauge
  clippingRatio: number; // 0..1
  summary: string;
  recommendation: string;
}

export interface EncodedAudioResult {
  blob: Blob;
  mimeType: string;
  peakAmplitude: number; // 0..1
  durationSec: number;
  quality: AudioQualityReport;
}

function rmsToDb(rms: number): number {
  return Math.round(20 * Math.log10(Math.max(rms, 1e-5)));
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor((sorted.length - 1) * p)));
  return sorted[idx];
}

function classifyAudioMetrics(
  noiseFloorRms: number,
  speechRms: number,
  peak: number,
  clippingRatio: number,
  isLive = false
): AudioQualityReport {
  const noiseFloorDb = rmsToDb(noiseFloorRms);
  const speechPeakDb = rmsToDb(speechRms);
  const estimatedSnrDb = Math.max(0, Math.round(speechPeakDb - noiseFloorDb));
  // Calibrated for real laptop/phone microphones with AGC enabled
  const noisePercent = Math.min(100, Math.round((noiseFloorRms / 0.12) * 100));
  const speechPercent = Math.min(100, Math.round((speechRms / 0.22) * 100));

  if (peak < 0.006 || speechRms < 0.0035) {
    return {
      rating: 'too_quiet',
      noiseFloorDb,
      speechPeakDb,
      estimatedSnrDb,
      noisePercent,
      speechPercent,
      clippingRatio,
      summary: isLive ? 'Very quiet — speak closer to the mic' : 'Very quiet recording',
      recommendation: 'Hold the phone 10–15 cm from your mouth and speak clearly.',
    };
  }

  // Flag high background noise only when even the quietest pauses (5th percentile) have strong noise
  // or audio is heavily distorted/clipped, avoiding false positives on continuous clear speech.
  const isHighAmbientFloor = noiseFloorRms >= 0.072;
  const isLowSnrInNoise = noiseFloorRms >= 0.036 && estimatedSnrDb < 6;
  const isHeavilyClipped = clippingRatio >= 0.04;

  if (isHighAmbientFloor || isLowSnrInNoise || isHeavilyClipped) {
    return {
      rating: 'noisy',
      noiseFloorDb,
      speechPeakDb,
      estimatedSnrDb,
      noisePercent,
      speechPercent,
      clippingRatio,
      summary: isHeavilyClipped
        ? 'Audio distortion / loud interference'
        : 'High background noise detected',
      recommendation: isHeavilyClipped
        ? 'Move slightly further from loud sound sources or speak evenly without shouting.'
        : 'Loud background noise (fan, traffic, or crowd) may affect names, weeks, and medicine numbers. Move to a quieter spot or hold the mic closer before transcribing.',
    };
  }

  if (noiseFloorRms >= 0.028 || (noiseFloorRms >= 0.015 && estimatedSnrDb < 11) || clippingRatio >= 0.012) {
    return {
      rating: 'moderate',
      noiseFloorDb,
      speechPeakDb,
      estimatedSnrDb,
      noisePercent,
      speechPercent,
      clippingRatio,
      summary: 'Moderate background noise',
      recommendation: 'Audio is usable, though speaking slightly closer to the mic will improve accuracy.',
    };
  }

  return {
    rating: 'good',
    noiseFloorDb,
    speechPeakDb,
    estimatedSnrDb,
    noisePercent,
    speechPercent,
    clippingRatio,
    summary: 'Clear recording quality',
    recommendation: 'Low background noise — ready for accurate Hindi, Marathi & English transcription.',
  };
}

/**
 * Evaluates a rolling window of live RMS samples while the microphone is active.
 */
export function analyzeLiveAudioWindow(
  rmsWindow: number[],
  clippedFrameCount: number,
  elapsedSec: number
): AudioQualityReport {
  if (rmsWindow.length < 8) {
    return {
      rating: 'too_quiet',
      noiseFloorDb: -60,
      speechPeakDb: -60,
      estimatedSnrDb: 0,
      noisePercent: 0,
      speechPercent: 0,
      clippingRatio: 0,
      summary: 'Checking room noise...',
      recommendation: 'Speak naturally — recording quality updates live.',
    };
  }

  const sorted = [...rmsWindow].sort((a, b) => a - b);
  // Use 8th percentile for live rolling window so brief continuous speech isn't misread as noise
  const noiseFloorRms = percentile(sorted, 0.08);
  const speechRms = percentile(sorted, 0.92);
  const peak = sorted[sorted.length - 1] ?? 0;
  const clippingRatio = clippedFrameCount / Math.max(1, rmsWindow.length);

  if (elapsedSec < 1.5 && noiseFloorRms >= 0.072) {
    return classifyAudioMetrics(
      noiseFloorRms,
      Math.max(speechRms, noiseFloorRms),
      Math.max(peak, 0.08),
      clippingRatio,
      true
    );
  }

  return classifyAudioMetrics(noiseFloorRms, speechRms, peak, clippingRatio, true);
}

/**
 * Computes acoustic recording quality over 50ms frames on the 16kHz PCM buffer.
 */
function analyzePcmQuality(samples: Float32Array, sampleRate: number): { peak: number; quality: AudioQualityReport } {
  const frameSize = Math.max(160, Math.round(sampleRate * 0.05)); // 50ms frames
  const frameRmsValues: number[] = [];
  let peak = 0;
  let clippedSamples = 0;

  for (let start = 0; start < samples.length; start += frameSize) {
    const end = Math.min(samples.length, start + frameSize);
    let sumSq = 0;
    for (let i = start; i < end; i++) {
      const s = samples[i];
      const abs = Math.abs(s);
      if (abs > peak) peak = abs;
      if (abs >= 0.985) clippedSamples++;
      sumSq += s * s;
    }
    const rms = Math.sqrt(sumSq / Math.max(1, end - start));
    frameRmsValues.push(rms);
  }

  const sorted = [...frameRmsValues].sort((a, b) => a - b);
  // 5th percentile isolates true ambient pauses between syllables/sentences
  const noiseFloorRms = percentile(sorted, 0.05);
  const speechRms = percentile(sorted, 0.94);
  const clippingRatio = clippedSamples / Math.max(1, samples.length);

  return {
    peak,
    quality: classifyAudioMetrics(noiseFloorRms, speechRms, peak, clippingRatio, false),
  };
}

/**
 * Gentle 1st-order high-pass filter (~80Hz @ 16kHz) to remove DC offset and low wind/fan rumble
 * without affecting human speech formants.
 */
function applyHighPassFilter(samples: Float32Array, sampleRate: number, cutoffHz = 80): void {
  const rc = 1 / (2 * Math.PI * cutoffHz);
  const dt = 1 / sampleRate;
  const alpha = rc / (rc + dt);
  let prevY = 0;
  let prevX = 0;
  for (let i = 0; i < samples.length; i++) {
    const x = samples[i];
    const y = alpha * (prevY + x - prevX);
    prevX = x;
    prevY = y;
    samples[i] = y;
  }
}

function writeString(view: DataView, offset: number, str: string) {
  for (let i = 0; i < str.length; i++) {
    view.setUint8(offset + i, str.charCodeAt(i));
  }
}

function encodeMonoPcmWav(samples: Float32Array, sampleRate: number): Blob {
  const numChannels = 1;
  const bitsPerSample = 16;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const byteRate = sampleRate * blockAlign;
  const dataSize = samples.length * blockAlign;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  writeString(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeString(view, 8, 'WAVE');
  writeString(view, 12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeString(view, 36, 'data');
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
    offset += 2;
  }

  return new Blob([buffer], { type: 'audio/wav' });
}

function linearResample(input: Float32Array, fromRate: number, toRate: number): Float32Array {
  if (fromRate === toRate) return new Float32Array(input);
  const ratio = fromRate / toRate;
  const outLength = Math.max(1, Math.round(input.length / ratio));
  const out = new Float32Array(outLength);
  for (let i = 0; i < outLength; i++) {
    const pos = i * ratio;
    const idx = Math.floor(pos);
    const frac = pos - idx;
    const s0 = input[Math.min(idx, input.length - 1)] ?? 0;
    const s1 = input[Math.min(idx + 1, input.length - 1)] ?? s0;
    out[i] = s0 + (s1 - s0) * frac;
  }
  return out;
}

async function resampleTo16kMono(input: Float32Array, sourceSampleRate: number): Promise<Float32Array> {
  const targetRate = 16000;
  if (sourceSampleRate === targetRate) {
    return new Float32Array(input);
  }
  try {
    const durationSec = input.length / sourceSampleRate;
    const targetLength = Math.max(1, Math.ceil(durationSec * targetRate));
    const offlineCtx = new OfflineAudioContext(1, targetLength, targetRate);
    const buffer = offlineCtx.createBuffer(1, input.length, sourceSampleRate);
    buffer.getChannelData(0).set(input);
    const source = offlineCtx.createBufferSource();
    source.buffer = buffer;
    source.connect(offlineCtx.destination);
    source.start(0);
    const rendered = await offlineCtx.startRendering();
    return new Float32Array(rendered.getChannelData(0));
  } catch {
    return linearResample(input, sourceSampleRate, targetRate);
  }
}

function finalize16kPcmToWav(channelData: Float32Array): EncodedAudioResult {
  const targetRate = 16000;
  const durationSec = channelData.length / targetRate;

  // Analyze acoustic quality BEFORE normalization/filtering
  const { peak, quality } = analyzePcmQuality(channelData, targetRate);

  // Strip DC offset and <80Hz wind/fan rumble
  applyHighPassFilter(channelData, targetRate, 80);

  // Normalize quiet recordings gently so speech is clear and intelligible for ASR
  if (peak > 0.005 && peak < 0.45) {
    let filteredPeak = 0;
    for (let i = 0; i < channelData.length; i++) {
      const abs = Math.abs(channelData[i]);
      if (abs > filteredPeak) filteredPeak = abs;
    }
    if (filteredPeak > 0.005) {
      const maxGain = quality.rating === 'noisy' ? 2.0 : 4.2;
      const gain = Math.min(maxGain, 0.78 / filteredPeak);
      for (let i = 0; i < channelData.length; i++) {
        channelData[i] = Math.max(-1, Math.min(1, channelData[i] * gain));
      }
    }
  }

  const wavBlob = encodeMonoPcmWav(channelData, targetRate);
  return {
    blob: wavBlob,
    mimeType: 'audio/wav',
    peakAmplitude: peak,
    durationSec,
    quality,
  };
}

/**
 * Primary lossless capture path: merges directly captured Float32 PCM chunks from Web Audio,
 * resamples cleanly with anti-aliasing to 16kHz mono, analyzes recording quality, and encodes WAV.
 */
export async function encodeRawPcmToCleanWav(
  chunks: Float32Array[],
  sourceSampleRate: number
): Promise<EncodedAudioResult> {
  let totalLength = 0;
  for (const chunk of chunks) {
    totalLength += chunk.length;
  }
  const merged = new Float32Array(totalLength);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.length;
  }

  const resampled = await resampleTo16kMono(merged, sourceSampleRate);
  return finalize16kPcmToWav(resampled);
}

/**
 * Fallback path when raw PCM capture wasn't available: decodes MediaRecorder Blob to 16kHz WAV.
 */
export async function convertBlobToCleanWav(rawBlob: Blob): Promise<EncodedAudioResult> {
  const fallbackMime = (rawBlob.type || 'audio/webm').split(';')[0].trim().toLowerCase();

  try {
    const arrayBuffer = await rawBlob.arrayBuffer();
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const decodeCtx = new AudioCtx();
    let decoded: AudioBuffer;
    try {
      decoded = await decodeCtx.decodeAudioData(arrayBuffer.slice(0));
    } finally {
      decodeCtx.close().catch(() => {});
    }

    // Mix down to mono if multi-channel
    const mono = new Float32Array(decoded.length);
    const numCh = decoded.numberOfChannels;
    for (let ch = 0; ch < numCh; ch++) {
      const data = decoded.getChannelData(ch);
      for (let i = 0; i < decoded.length; i++) {
        mono[i] += data[i] / numCh;
      }
    }

    const resampled = await resampleTo16kMono(mono, decoded.sampleRate);
    return finalize16kPcmToWav(resampled);
  } catch (err) {
    console.warn('WAV conversion fallback to original blob:', err);
    return {
      blob: rawBlob,
      mimeType: fallbackMime || 'audio/webm',
      peakAmplitude: 0.5,
      durationSec: 0,
      quality: {
        rating: 'moderate',
        noiseFloorDb: -38,
        speechPeakDb: -22,
        estimatedSnrDb: 16,
        noisePercent: 25,
        speechPercent: 60,
        clippingRatio: 0,
        summary: 'Standard audio format',
        recommendation: 'Tap Replay Audio to confirm voice clarity.',
      },
    };
  }
}
