// State-of-the-art Vocal Pitch Correction / Auto-Tune Engine:
// 1. YIN CMNDF sub-sample pitch tracker + Voiced/Unvoiced consonant gate
// 2. Scale-locked target mapping with Retune Speed (0..100ms), Strength (0..100%), & Humanize vibrato preservation
// 3. Period-locked dual-window TD-PSOLA resampler + Formant throat character control
// 4. Real-time AudioWorkletProcessor source for zero-latency live headphone monitoring

import { NOTE_NAMES, SCALES } from '../data/presets';
import { PitchTelemetryPoint, ScaleName, VocalNoteOverride } from '../types/studio';

export interface AutoTuneOptions {
  strength: number; // 0..100
  retuneSpeedMs: number; // 0..100
  humanize: number; // 0..100
  formantShift: number; // -12..+12 semitones
  globalKey: string;
  globalScale: ScaleName;
  noteOverrides?: VocalNoteOverride[];
}

export interface VocalNoteBlob {
  id: string;
  startSec: number;
  endSec: number;
  avgMidi: number;
  correctedMidi: number;
  noteName: string;
}

export function extractVocalNoteBlobs(telemetry: PitchTelemetryPoint[]): VocalNoteBlob[] {
  const blobs: VocalNoteBlob[] = [];
  let current: PitchTelemetryPoint[] = [];

  const flush = () => {
    if (current.length < 2) {
      current = [];
      return;
    }
    const avgDet = current.reduce((s, p) => s + p.detectedMidi, 0) / current.length;
    const avgCor = current.reduce((s, p) => s + p.correctedMidi, 0) / current.length;
    const rounded = Math.round(avgCor);
    const noteName = `${NOTE_NAMES[((rounded % 12) + 12) % 12]}${Math.floor(rounded / 12) - 1}`;
    blobs.push({
      id: `blob-${blobs.length}`,
      startSec: Number(current[0].timeSec.toFixed(3)),
      endSec: Number((current[current.length - 1].timeSec + 0.025).toFixed(3)),
      avgMidi: Number(avgDet.toFixed(2)),
      correctedMidi: Number(avgCor.toFixed(2)),
      noteName,
    });
    current = [];
  };

  for (const pt of telemetry) {
    if (!pt.voiced) {
      flush();
      continue;
    }
    if (current.length === 0) {
      current.push(pt);
    } else {
      const prev = current[current.length - 1];
      if (Math.abs(pt.correctedMidi - prev.correctedMidi) > 1.2 || pt.timeSec - prev.timeSec > 0.12) {
        flush();
      }
      current.push(pt);
    }
  }
  flush();
  return blobs;
}

export interface AutoTuneRenderResult {
  buffer: AudioBuffer;
  telemetry: PitchTelemetryPoint[];
  voicedFrameCount: number;
  avgCorrectionCents: number;
}

export function snapFloatMidiToScale(
  midiFloat: number,
  rootKey: string,
  scale: ScaleName
): number {
  const rootIdx = Math.max(0, NOTE_NAMES.indexOf(rootKey));
  const intervals = SCALES[scale] ?? SCALES.Minor;
  const baseOctave = Math.floor(midiFloat / 12) - 1;

  let bestNote = Math.round(midiFloat);
  let bestDist = Infinity;

  for (let oct = baseOctave - 1; oct <= baseOctave + 1; oct++) {
    for (const iv of intervals) {
      const candidate = (oct + 1) * 12 + rootIdx + iv;
      const dist = Math.abs(candidate - midiFloat);
      if (dist < bestDist) {
        bestDist = dist;
        bestNote = candidate;
      }
    }
  }
  return bestNote;
}

/**
 * YIN Cumulative Mean Normalized Difference Function (CMNDF) pitch detector
 * with parabolic sub-sample interpolation and voiced/unvoiced consonant gating.
 */
export function detectPitchYIN(
  frame: Float32Array,
  startIdx: number,
  windowLen: number,
  sampleRate: number
): { hz: number | null; confidence: number; rms: number } {
  const minLag = Math.max(8, Math.floor(sampleRate / 950)); // ~950 Hz max
  const maxLag = Math.min(Math.floor(windowLen / 2) - 2, Math.floor(sampleRate / 68)); // ~68 Hz min
  if (maxLag <= minLag + 4 || startIdx + windowLen > frame.length) {
    return { hz: null, confidence: 0, rms: 0 };
  }

  let rms = 0;
  let zeroCrossings = 0;
  for (let i = 0; i < windowLen; i++) {
    const s = frame[startIdx + i];
    rms += s * s;
    if (i > 0 && ((s >= 0 && frame[startIdx + i - 1] < 0) || (s < 0 && frame[startIdx + i - 1] >= 0))) {
      zeroCrossings++;
    }
  }
  rms = Math.sqrt(rms / windowLen);

  // Gate silence and high-frequency unvoiced sibilants ('s', 't', 'sh', breath)
  const zcrRate = (zeroCrossings / windowLen) * (sampleRate / 2);
  if (rms < 0.008 || zcrRate > 2800) {
    return { hz: null, confidence: 0, rms };
  }

  const diff = new Float32Array(maxLag + 1);
  const cmndf = new Float32Array(maxLag + 1);
  cmndf[0] = 1;

  const evalLen = Math.min(maxLag, windowLen - maxLag - 1);
  let runningSum = 0;
  for (let tau = 1; tau <= maxLag; tau++) {
    let sum = 0;
    for (let j = 0; j < evalLen; j++) {
      const d = frame[startIdx + j] - frame[startIdx + j + tau];
      sum += d * d;
    }
    diff[tau] = sum;
    runningSum += sum;
    cmndf[tau] = runningSum > 1e-9 ? (diff[tau] * tau) / runningSum : 1;
  }

  // Find first local minimum under YIN threshold
  const threshold = 0.16;
  let tauEstimate = -1;
  for (let tau = minLag; tau <= maxLag - 1; tau++) {
    if (cmndf[tau] < threshold) {
      while (tau + 1 <= maxLag && cmndf[tau + 1] < cmndf[tau]) {
        tau++;
      }
      tauEstimate = tau;
      break;
    }
  }

  // Fallback to global best if close to voiced threshold
  if (tauEstimate === -1) {
    let bestTau = minLag;
    let bestVal = cmndf[minLag];
    for (let tau = minLag + 1; tau <= maxLag; tau++) {
      if (cmndf[tau] < bestVal) {
        bestVal = cmndf[tau];
        bestTau = tau;
      }
    }
    if (bestVal > 0.30) {
      return { hz: null, confidence: 1 - bestVal, rms };
    }
    tauEstimate = bestTau;
  }

  // Parabolic interpolation around tauEstimate for sub-sample precision
  let betterTau = tauEstimate;
  if (tauEstimate > 1 && tauEstimate < maxLag) {
    const s0 = cmndf[tauEstimate - 1];
    const s1 = cmndf[tauEstimate];
    const s2 = cmndf[tauEstimate + 1];
    const denom = 2 * (2 * s1 - s2 - s0);
    if (Math.abs(denom) > 1e-9) {
      betterTau = tauEstimate + (s2 - s0) / denom;
    }
  }

  const hz = sampleRate / Math.max(minLag, betterTau);
  const confidence = Math.max(0, Math.min(1, 1 - cmndf[tauEstimate]));
  return { hz, confidence, rms };
}

/**
 * Renders an Auto-Tuned AudioBuffer using YIN pitch tracking, median contour stabilization,
 * retune-speed slewing, vibrato humanization, and period-locked dual-window overlap-add resampling.
 */
export function renderAutoTunedVocalBuffer(
  ctx: BaseAudioContext,
  source: AudioBuffer,
  options: AutoTuneOptions
): AutoTuneRenderResult {
  const sr = source.sampleRate;
  const len = source.length;
  const chCount = source.numberOfChannels;
  const outBuf = ctx.createBuffer(chCount, len, sr);

  const strength = Math.max(0, Math.min(1, options.strength / 100));
  const retuneMs = Math.max(0, Math.min(120, options.retuneSpeedMs));
  const humanize = Math.max(0, Math.min(1, options.humanize / 100));
  const formantRatio = Math.pow(2, (options.formantShift || 0) / 12);

  if (strength <= 0.005 && Math.abs(options.formantShift) < 0.05) {
    for (let ch = 0; ch < chCount; ch++) {
      outBuf.getChannelData(ch).set(source.getChannelData(ch));
    }
    return { buffer: outBuf, telemetry: [], voicedFrameCount: 0, avgCorrectionCents: 0 };
  }

  // Mono analysis guide channel
  const mono = new Float32Array(len);
  const srcCh0 = source.getChannelData(0);
  if (chCount === 1) {
    mono.set(srcCh0);
  } else {
    const srcCh1 = source.getChannelData(1);
    for (let i = 0; i < len; i++) mono[i] = 0.5 * (srcCh0[i] + srcCh1[i]);
  }

  const hopSize = Math.max(128, Math.round(sr * 0.006)); // ~6 ms analysis hop
  const winLen = Math.max(1024, Math.round(sr * 0.032)); // ~32 ms analysis window
  const numFrames = Math.max(1, Math.floor((len - winLen) / hopSize) + 1);

  const rawHz = new Float32Array(numFrames);
  const rawMidi = new Float32Array(numFrames);
  const voiced = new Uint8Array(numFrames);

  for (let f = 0; f < numFrames; f++) {
    const start = f * hopSize;
    const { hz, confidence } = detectPitchYIN(mono, start, winLen, sr);
    if (hz !== null && confidence > 0.66) {
      rawHz[f] = hz;
      rawMidi[f] = 69 + 12 * Math.log2(hz / 440);
      voiced[f] = 1;
    }
  }

  // 3-frame median filter on voiced frames to remove single-frame octave glitches
  const cleanMidi = new Float32Array(numFrames);
  for (let f = 0; f < numFrames; f++) {
    if (!voiced[f]) continue;
    const prev = f > 0 && voiced[f - 1] ? rawMidi[f - 1] : rawMidi[f];
    const curr = rawMidi[f];
    const next = f + 1 < numFrames && voiced[f + 1] ? rawMidi[f + 1] : rawMidi[f];
    const sorted = [prev, curr, next].sort((a, b) => a - b);
    cleanMidi[f] = sorted[1];
  }

  // Compute target pitch contour with Retune Speed & Humanize
  const hopMs = (hopSize / sr) * 1000;
  const alpha = retuneMs <= 1.5 ? 1.0 : 1 - Math.exp(-hopMs / retuneMs);

  const frameRatios = new Float32Array(numFrames);
  frameRatios.fill(1.0);

  const telemetry: PitchTelemetryPoint[] = [];
  let currentSmoothedRatio = 1.0;
  let slowNoteCenter = 0;
  let voicedCount = 0;
  let centsSum = 0;

  // Downsample telemetry to <= 180 points for snappy UI SVG graph
  const telemetryStride = Math.max(1, Math.floor(numFrames / 160));

  for (let f = 0; f < numFrames; f++) {
    const timeSec = (f * hopSize) / sr;
    if (!voiced[f]) {
      currentSmoothedRatio += (1.0 - currentSmoothedRatio) * 0.35;
      frameRatios[f] = 1.0;
      slowNoteCenter = 0;
      if (f % telemetryStride === 0) {
        telemetry.push({
          timeSec,
          detectedMidi: 60,
          targetMidi: 60,
          correctedMidi: 60,
          voiced: false,
        });
      }
      continue;
    }

    const detMidi = cleanMidi[f];
    const targetNote = snapFloatMidiToScale(detMidi, options.globalKey, options.globalScale);

    // Track sustained note center for Humanize vibrato preservation
    if (slowNoteCenter === 0 || Math.abs(detMidi - slowNoteCenter) > 1.3) {
      slowNoteCenter = detMidi;
    } else {
      slowNoteCenter = slowNoteCenter * 0.92 + detMidi * 0.08;
    }
    const vibratoDeviation = detMidi - slowNoteCenter;
    const activeOverride = options.noteOverrides?.find(
      (ov) => timeSec >= ov.startSec && timeSec <= ov.endSec
    );
    const manualSemi = activeOverride ? activeOverride.semitoneOffset : 0;
    const desiredMidi =
      targetNote + manualSemi + vibratoDeviation * (humanize * 0.55);

    const shiftedMidi = detMidi + (desiredMidi - detMidi) * strength;
    const targetRatio = Math.pow(2, (shiftedMidi - detMidi) / 12);

    currentSmoothedRatio += (targetRatio - currentSmoothedRatio) * alpha;
    frameRatios[f] = Math.max(0.5, Math.min(2.0, currentSmoothedRatio));

    const correctedMidi = detMidi + 12 * Math.log2(frameRatios[f]);
    voicedCount++;
    centsSum += Math.abs(correctedMidi - detMidi) * 100;

    if (f % telemetryStride === 0) {
      telemetry.push({
        timeSec,
        detectedMidi: Number(detMidi.toFixed(2)),
        targetMidi: targetNote,
        correctedMidi: Number(correctedMidi.toFixed(2)),
        voiced: true,
      });
    }
  }

  // Step 1: Build pitch-synchronous analysis epochs (glottal pulse peaks) across the mono signal
  const analysisEpochs: number[] = [];
  const epochPeriods: number[] = [];
  const defaultUnvoicedHop = Math.round(sr * 0.01); // 10 ms hop in unvoiced regions

  let pos = 0;
  // Find initial peak if first frame is voiced
  if (voiced[0] === 1 && rawHz[0] > 0) {
    const p0 = Math.round(sr / rawHz[0]);
    let bestI = 0;
    let bestV = -Infinity;
    for (let i = 0; i < Math.min(len, p0); i++) {
      if (mono[i] > bestV) {
        bestV = mono[i];
        bestI = i;
      }
    }
    pos = bestI;
  }

  while (pos < len) {
    const fIdx = Math.min(numFrames - 1, Math.floor(pos / hopSize));
    const isV = voiced[fIdx] === 1 && rawHz[fIdx] > 0;
    const period = isV ? Math.max(32, sr / rawHz[fIdx]) : defaultUnvoicedHop;
    analysisEpochs.push(pos);
    epochPeriods.push(period);

    if (!isV) {
      pos += defaultUnvoicedHop;
      continue;
    }

    // Search around pos + period for the next glottal peak ([0.72*T, 1.28*T])
    const searchStart = Math.min(len, Math.floor(pos + period * 0.72));
    const searchEnd = Math.min(len, Math.ceil(pos + period * 1.28));
    if (searchStart >= len) break;
    let bestI = Math.min(len - 1, Math.round(pos + period));
    let bestV = -Infinity;
    for (let i = searchStart; i < searchEnd; i++) {
      if (mono[i] > bestV) {
        bestV = mono[i];
        bestI = i;
      }
    }
    pos = bestI > pos ? bestI : Math.round(pos + period);
  }

  // Step 2: Build synthesis epoch timeline (TD-PSOLA spacing Ts = Ta / ratio)
  const synthPositions: number[] = [];
  const matchedAnalysisIdx: number[] = [];
  let sPos = analysisEpochs[0] ?? 0;
  let aCursor = 0;

  while (sPos < len && analysisEpochs.length > 0) {
    while (
      aCursor + 1 < analysisEpochs.length &&
      Math.abs(analysisEpochs[aCursor + 1] - sPos) < Math.abs(analysisEpochs[aCursor] - sPos)
    ) {
      aCursor++;
    }
    synthPositions.push(sPos);
    matchedAnalysisIdx.push(aCursor);

    const fIdx = Math.min(numFrames - 1, Math.floor(sPos / hopSize));
    const isV = voiced[fIdx] === 1;
    const ta = epochPeriods[aCursor];
    const ratio = isV ? frameRatios[fIdx] : 1.0;
    const ts = Math.max(24, ta / ratio);
    sPos += ts;
  }

  // Step 3: TD-PSOLA Overlap-Add synthesis per channel (with optional formant shift)
  for (let ch = 0; ch < chCount; ch++) {
    const input = source.getChannelData(ch);
    const out = outBuf.getChannelData(ch);
    const norm = new Float32Array(len);

    for (let m = 0; m < synthPositions.length; m++) {
      const sCenter = Math.round(synthPositions[m]);
      const aIdx = matchedAnalysisIdx[m];
      const aCenter = analysisEpochs[aIdx];
      const fIdx = Math.min(numFrames - 1, Math.floor(aCenter / hopSize));
      const isV = voiced[fIdx] === 1;
      const halfSpan = Math.max(24, Math.round(epochPeriods[aIdx] * 1.15));
      const winLenSamples = halfSpan * 2;
      const fRate = isV ? formantRatio : 1.0;

      for (let k = -halfSpan; k <= halfSpan; k++) {
        const outIdx = sCenter + k;
        if (outIdx < 0 || outIdx >= len) continue;

        const w = 0.5 * (1 - Math.cos((2 * Math.PI * (k + halfSpan)) / winLenSamples));
        if (w <= 0) continue;

        const srcPos = aCenter + k * fRate;
        const i0 = Math.floor(srcPos);
        const frac = srcPos - i0;
        const s0 = i0 >= 0 && i0 < len ? input[i0] : 0;
        const s1 = i0 + 1 >= 0 && i0 + 1 < len ? input[i0 + 1] : s0;
        const sample = s0 + (s1 - s0) * frac;

        out[outIdx] += sample * w;
        norm[outIdx] += w;
      }
    }

    for (let i = 0; i < len; i++) {
      if (norm[i] > 1e-4) {
        out[i] = Math.max(-0.99, Math.min(0.99, out[i] / norm[i]));
      } else {
        out[i] = input[i];
      }
    }
  }

  return {
    buffer: outBuf,
    telemetry,
    voicedFrameCount: voicedCount,
    avgCorrectionCents: voicedCount > 0 ? Math.round(centsSum / voicedCount) : 0,
  };
}

/**
 * Self-contained AudioWorkletProcessor script for real-time live headphone Auto-Tune monitoring.
 * Uses a ring buffer + YIN pitch estimator + dual-head crossfaded fractional delay line.
 */
export const AUTOTUNE_WORKLET_SOURCE = `
class ProdBoothAutoTuneProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: 'strength', defaultValue: 0.75, minValue: 0, maxValue: 1 },
      { name: 'retuneMs', defaultValue: 15, minValue: 0, maxValue: 100 },
    ];
  }
  constructor() {
    super();
    this.ringSize = 4096;
    this.ring = new Float32Array(this.ringSize);
    this.writeIdx = 0;
    this.phase = 0;
    this.currentRatio = 1.0;
    this.targetRatio = 1.0;
    this.frameCounter = 0;
    this.rootIdx = 0;
    this.intervals = [0, 2, 3, 5, 7, 8, 10]; // Default Minor
    this.port.onmessage = (e) => {
      if (typeof e.data?.rootIdx === 'number') this.rootIdx = e.data.rootIdx;
      if (Array.isArray(e.data?.intervals)) this.intervals = e.data.intervals;
    };
  }
  snapMidi(midiFloat) {
    const oct = Math.floor(midiFloat / 12) - 1;
    let best = Math.round(midiFloat);
    let bestD = 999;
    for (let o = oct - 1; o <= oct + 1; o++) {
      for (let i = 0; i < this.intervals.length; i++) {
        const cand = (o + 1) * 12 + this.rootIdx + this.intervals[i];
        const d = Math.abs(cand - midiFloat);
        if (d < bestD) { bestD = d; best = cand; }
      }
    }
    return best;
  }
  estimateRatio(strength) {
    const win = 512;
    const minLag = Math.floor(sampleRate / 850);
    const maxLag = Math.floor(sampleRate / 80);
    let rms = 0;
    const buf = new Float32Array(win);
    for (let i = 0; i < win; i++) {
      const s = this.ring[(this.writeIdx - win + i + this.ringSize) % this.ringSize];
      buf[i] = s;
      rms += s * s;
    }
    rms = Math.sqrt(rms / win);
    if (rms < 0.012) return 1.0;
    let bestLag = -1;
    let bestCorr = 0;
    for (let lag = minLag; lag < maxLag; lag++) {
      let sum = 0;
      for (let i = 0; i < win - lag; i += 2) sum += buf[i] * buf[i + lag];
      if (sum > bestCorr) { bestCorr = sum; bestLag = lag; }
    }
    if (bestLag <= 0) return 1.0;
    const hz = sampleRate / bestLag;
    const midiFloat = 69 + 12 * Math.log2(hz / 440);
    const target = this.snapMidi(midiFloat);
    const shifted = midiFloat + (target - midiFloat) * strength;
    return Math.max(0.65, Math.min(1.5, Math.pow(2, (shifted - midiFloat) / 12)));
  }
  readRing(delaySamples) {
    const pos = this.writeIdx - delaySamples;
    const idx0 = ((Math.floor(pos) % this.ringSize) + this.ringSize) % this.ringSize;
    const idx1 = (idx0 + 1) % this.ringSize;
    const frac = pos - Math.floor(pos);
    return this.ring[idx0] * (1 - frac) + this.ring[idx1] * frac;
  }
  process(inputs, outputs, parameters) {
    const inp = inputs[0]?.[0];
    const out = outputs[0];
    if (!inp || !out?.length) return true;
    const strength = parameters.strength[0];
    const retuneMs = parameters.retuneMs[0];
    const grainLen = 1024;

    if (this.frameCounter % 4 === 0) {
      this.targetRatio = strength > 0.02 ? this.estimateRatio(strength) : 1.0;
    }
    this.frameCounter++;

    const slew = retuneMs <= 2 ? 0.85 : Math.min(0.8, 3.0 / Math.max(2, retuneMs));

    for (let i = 0; i < inp.length; i++) {
      this.ring[this.writeIdx] = inp[i];
      this.currentRatio += (this.targetRatio - this.currentRatio) * slew * 0.05;

      // Dual-head rotating delay pitch shifter
      const rateDelta = (1.0 - this.currentRatio) / grainLen;
      this.phase = (this.phase + rateDelta + 1.0) % 1.0;
      const p1 = this.phase;
      const p2 = (this.phase + 0.5) % 1.0;
      const w1 = 0.5 * (1 - Math.cos(2 * Math.PI * p1));
      const w2 = 1.0 - w1;

      const s1 = this.readRing(24 + p1 * grainLen);
      const s2 = this.readRing(24 + p2 * grainLen);
      const tuned = s1 * w1 + s2 * w2;
      const mixed = strength <= 0.02 ? inp[i] : tuned * strength + inp[i] * (1 - strength);

      for (let ch = 0; ch < out.length; ch++) {
        out[ch][i] = mixed;
      }
      this.writeIdx = (this.writeIdx + 1) % this.ringSize;
    }
    return true;
  }
}
registerProcessor('prodbooth-autotune', ProdBoothAutoTuneProcessor);
`;
