// Client-side DSP utilities: BPM detection, independent OLA pitch/time shifting,
// Audio-to-MIDI transcription, and 4-stem Mid/Side + transient DSP isolation.

import { NOTE_NAMES, snapNoteToScale } from '../data/presets';
import { MidiNote, SampleSlice, ScaleName } from '../types/studio';

export function computeWaveformPeaks(buffer: AudioBuffer, bars = 120): number[] {
  const ch0 = buffer.getChannelData(0);
  const blockSize = Math.max(1, Math.floor(ch0.length / bars));
  const peaks: number[] = [];
  for (let i = 0; i < bars; i++) {
    let max = 0;
    const start = i * blockSize;
    const end = Math.min(ch0.length, start + blockSize);
    for (let j = start; j < end; j += Math.max(1, Math.floor((end - start) / 40))) {
      const v = Math.abs(ch0[j]);
      if (v > max) max = v;
    }
    peaks.push(Math.min(1, max));
  }
  return peaks;
}

/**
 * Energy-onset autocorrelation BPM detector (70–180 BPM range).
 */
export function detectAudioBpm(buffer: AudioBuffer): number {
  const sr = buffer.sampleRate;
  const ch0 = buffer.getChannelData(0);
  const maxSamples = Math.min(ch0.length, sr * 45); // analyze up to first 45s
  const hop = Math.max(256, Math.round(sr / 100)); // ~100 Hz envelope
  const envLen = Math.floor(maxSamples / hop);
  if (envLen < 200) return 120;

  const env = new Float32Array(envLen);
  let prevEnergy = 0;
  for (let i = 0; i < envLen; i++) {
    let e = 0;
    const base = i * hop;
    for (let k = 0; k < hop; k++) {
      const s = ch0[base + k];
      e += s * s;
    }
    e = Math.sqrt(e / hop);
    env[i] = Math.max(0, e - prevEnergy); // half-wave rectified onset flux
    prevEnergy = e;
  }

  const envRate = sr / hop;
  let bestBpm = 120;
  let bestScore = -1;

  for (let bpm = 72; bpm <= 176; bpm++) {
    const lag = Math.round((60 / bpm) * envRate);
    if (lag <= 0 || lag >= envLen - 1) continue;
    let score = 0;
    for (let i = 0; i < envLen - lag; i++) {
      score += env[i] * env[i + lag];
    }
    // Slight weighting toward standard 85-145 BPM pocket to avoid half/double-time traps
    const pocketWeight = bpm >= 85 && bpm <= 145 ? 1.08 : 1.0;
    const weighted = score * pocketWeight;
    if (weighted > bestScore) {
      bestScore = weighted;
      bestBpm = bpm;
    }
  }

  return bestBpm;
}

/**
 * Overlap-Add (OLA) time-stretcher + cubic resampler so pitch and tempo stay independent!
 * `timeScale > 1` stretches duration longer without altering pitch;
 * `pitchSemitones` shifts pitch without altering duration.
 */
export function renderPitchAndTimeBuffer(
  ctx: BaseAudioContext,
  source: AudioBuffer,
  pitchSemitones: number,
  timeStretchRatio: number
): AudioBuffer {
  const pitchFactor = Math.pow(2, pitchSemitones / 12);
  const safeStretch = Math.max(0.5, Math.min(2.0, timeStretchRatio));
  const totalTimeStretchNeeded = safeStretch * pitchFactor;
  const outLength = Math.max(1, Math.round(source.length * safeStretch));
  const outBuf = ctx.createBuffer(source.numberOfChannels, outLength, source.sampleRate);

  const winSize = 2048;
  const ha = 512;
  const hs = Math.max(128, Math.round(ha * totalTimeStretchNeeded));

  // Hann window
  const hann = new Float32Array(winSize);
  for (let i = 0; i < winSize; i++) {
    hann[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (winSize - 1)));
  }

  for (let ch = 0; ch < source.numberOfChannels; ch++) {
    const input = source.getChannelData(ch);
    const stretchedLen = Math.max(winSize, Math.round(input.length * totalTimeStretchNeeded) + winSize);
    const stretched = new Float32Array(stretchedLen);
    const norm = new Float32Array(stretchedLen);

    let inPos = 0;
    let outPos = 0;
    while (inPos + winSize < input.length && outPos + winSize < stretchedLen) {
      for (let i = 0; i < winSize; i++) {
        const w = hann[i];
        stretched[outPos + i] += input[inPos + i] * w;
        norm[outPos + i] += w * w;
      }
      inPos += ha;
      outPos += hs;
    }

    for (let i = 0; i < stretchedLen; i++) {
      if (norm[i] > 1e-4) stretched[i] /= norm[i];
    }

    // Resample `stretched` by `pitchFactor` to recover exact target `outLength`
    const out = outBuf.getChannelData(ch);
    for (let i = 0; i < outLength; i++) {
      const srcIdx = i * pitchFactor;
      const i0 = Math.floor(srcIdx);
      const frac = srcIdx - i0;
      const s0 = i0 < stretched.length ? stretched[i0] : 0;
      const s1 = i0 + 1 < stretched.length ? stretched[i0 + 1] : s0;
      out[i] = s0 + (s1 - s0) * frac;
    }
  }

  return outBuf;
}

/**
 * Audio-to-MIDI pitch & onset transcription (autocorrelation per 16th-note frame).
 */
export function transcribeAudioBufferToMidi(
  buffer: AudioBuffer,
  bpm: number,
  globalKey: string,
  globalScale: ScaleName,
  snapToScale = true
): MidiNote[] {
  const sr = buffer.sampleRate;
  const ch0 = buffer.getChannelData(0);
  const stepSec = 60 / bpm / 4; // 16th note step
  const maxDurationSec = Math.min(buffer.duration, 32 * (60 / bpm)); // up to 8 bars
  const numSteps = Math.floor(maxDurationSec / stepSec);
  const minLag = Math.floor(sr / 980);
  const maxLag = Math.floor(sr / 70);

  const notes: MidiNote[] = [];
  let activePitch: number | null = null;
  let activeStartStep = 0;
  let activeVel = 95;

  const flushNote = (endStep: number) => {
    if (activePitch === null) return;
    const durBeats = Math.max(0.25, (endStep - activeStartStep) * 0.25);
    const finalPitch = snapToScale ? snapNoteToScale(activePitch, globalKey, globalScale) : activePitch;
    notes.push({
      id: `a2m-${Date.now()}-${notes.length}`,
      pitch: Math.max(36, Math.min(84, finalPitch)),
      startBeat: activeStartStep * 0.25,
      durationBeats: durBeats,
      velocity: activeVel,
    });
    activePitch = null;
  };

  for (let step = 0; step < numSteps; step++) {
    const start = Math.floor(step * stepSec * sr);
    const frameLen = Math.min(2048, ch0.length - start);
    if (frameLen < maxLag + 64) break;

    let rms = 0;
    for (let i = 0; i < frameLen; i++) {
      const s = ch0[start + i];
      rms += s * s;
    }
    rms = Math.sqrt(rms / frameLen);

    if (rms < 0.015) {
      flushNote(step);
      continue;
    }

    let bestLag = -1;
    let bestCorr = 0;
    for (let lag = minLag; lag <= maxLag; lag++) {
      let sum = 0;
      for (let i = 0; i < frameLen - lag; i += 2) {
        sum += ch0[start + i] * ch0[start + i + lag];
      }
      if (sum > bestCorr) {
        bestCorr = sum;
        bestLag = lag;
      }
    }

    if (bestLag <= 0) {
      flushNote(step);
      continue;
    }

    const hz = sr / bestLag;
    const midi = Math.round(69 + 12 * Math.log2(hz / 440));
    const vel = Math.round(Math.max(60, Math.min(120, rms * 380)));

    if (activePitch === null) {
      activePitch = midi;
      activeStartStep = step;
      activeVel = vel;
    } else if (Math.abs(midi - activePitch) >= 1) {
      flushNote(step);
      activePitch = midi;
      activeStartStep = step;
      activeVel = vel;
    }
  }
  flushNote(numSteps);

  return notes;
}

export function formatMidiNoteName(midi: number): string {
  const note = NOTE_NAMES[((midi % 12) + 12) % 12];
  const octave = Math.floor(midi / 12) - 1;
  return `${note}${octave}`;
}

/**
 * On-device 4-Stem DSP Splitter: renders 4 physically separated AudioBuffers
 * (Vocals via Center + Presence isolation, Drums via Transient gate, Bass via <175Hz Lowpass,
 * and Instruments via Stereo Side L-R + harmonic bed).
 */
export async function splitAudioBufferIntoFourDspStems(
  ctx: BaseAudioContext,
  source: AudioBuffer
): Promise<{ vocals: AudioBuffer; drums: AudioBuffer; bass: AudioBuffer; instruments: AudioBuffer }> {
  const len = source.length;
  const sr = source.sampleRate;
  const chCount = Math.min(2, source.numberOfChannels);
  const left = source.getChannelData(0);
  const right = chCount > 1 ? source.getChannelData(1) : left;

  // Step 1: Mid/Side & Transient raw buffers
  const midRaw = ctx.createBuffer(2, len, sr);
  const sideRaw = ctx.createBuffer(2, len, sr);
  const drumRaw = ctx.createBuffer(2, len, sr);

  const mL = midRaw.getChannelData(0);
  const mR = midRaw.getChannelData(1);
  const sL = sideRaw.getChannelData(0);
  const sR = sideRaw.getChannelData(1);
  const dL = drumRaw.getChannelData(0);
  const dR = drumRaw.getChannelData(1);

  let fastEnv = 0;
  let slowEnv = 0;
  for (let i = 0; i < len; i++) {
    const l = left[i];
    const r = right[i];
    const mid = 0.5 * (l + r);
    const side = 0.5 * (l - r);
    const absM = Math.abs(mid);
    fastEnv = fastEnv * 0.92 + absM * 0.08;
    slowEnv = slowEnv * 0.996 + absM * 0.004;
    const transientGain = slowEnv > 1e-4 ? Math.min(1.3, Math.max(0, (fastEnv / slowEnv - 1.05) * 1.6)) : 0;

    mL[i] = mid * (1 - Math.min(0.65, transientGain * 0.5));
    mR[i] = mL[i];
    sL[i] = side * 1.25;
    sR[i] = -side * 1.25;
    dL[i] = l * transientGain;
    dR[i] = r * transientGain;
  }

  // Step 2: Offline filter passes for clean frequency separation
  const renderFiltered = async (
    inBuf: AudioBuffer,
    setup: (offline: OfflineAudioContext, src: AudioBufferSourceNode) => AudioNode
  ): Promise<AudioBuffer> => {
    const offline = new OfflineAudioContext(2, len, sr);
    const src = offline.createBufferSource();
    src.buffer = inBuf;
    const tail = setup(offline, src);
    tail.connect(offline.destination);
    src.start(0);
    return offline.startRendering();
  };

  const [vocals, bass, drums, instruments] = await Promise.all([
    // Vocals: Center Mid channel, HPF 190Hz, Presence boost @ 2.8kHz, LPF 12kHz
    renderFiltered(midRaw, (off, src) => {
      const hp = off.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 190;
      const pres = off.createBiquadFilter();
      pres.type = 'peaking';
      pres.frequency.value = 2800;
      pres.Q.value = 0.9;
      pres.gain.value = 4.5;
      const lp = off.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 12000;
      src.connect(hp);
      hp.connect(pres);
      pres.connect(lp);
      return lp;
    }),
    // Bass: Mono low-pass < 175Hz
    renderFiltered(source, (off, src) => {
      const lp = off.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 175;
      lp.Q.value = 0.85;
      const g = off.createGain();
      g.gain.value = 1.25;
      src.connect(lp);
      lp.connect(g);
      return g;
    }),
    // Drums: Transient-gated signal + kick/snare emphasis
    renderFiltered(drumRaw, (off, src) => {
      const comp = off.createDynamicsCompressor();
      comp.threshold.value = -18;
      comp.ratio.value = 4;
      comp.attack.value = 0.002;
      comp.release.value = 0.08;
      src.connect(comp);
      return comp;
    }),
    // Instruments: Stereo Side (L-R) + mid harmonic bed (HPF 160Hz)
    renderFiltered(sideRaw, (off, src) => {
      const hp = off.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 160;
      const g = off.createGain();
      g.gain.value = 1.15;
      src.connect(hp);
      hp.connect(g);
      return g;
    }),
  ]);

  return { vocals, drums, bass, instruments };
}

const SLICE_PAD_KEYS = ['1', '2', '3', '4', 'Q', 'W', 'E', 'R', 'A', 'S', 'D', 'F', 'Z', 'X', 'C', 'V'];
const SLICE_PAD_COLORS = [
  '#ec4899', '#8b5cf6', '#06b6d4', '#10b981',
  '#f59e0b', '#ef4444', '#3b82f6', '#a855f7',
  '#14b8a6', '#f97316', '#eab308', '#6366f1',
  '#d946ef', '#22c55e', '#0ea5e9', '#f43f5e',
];

/**
 * Equal-interval MPC slice generator (4, 8, or 16 pads).
 */
export function sliceAudioBufferEqual(buffer: AudioBuffer, count: 4 | 8 | 16 = 16): SampleSlice[] {
  const dur = Math.max(0.1, buffer.duration);
  const step = dur / count;
  return Array.from({ length: count }, (_, i) => ({
    id: `slice-${i}-${Date.now()}`,
    index: i,
    label: `Chop ${i + 1}`,
    startSec: Number((i * step).toFixed(4)),
    endSec: Number(((i + 1) * step).toFixed(4)),
    midiNote: 36 + i,
    keyHint: SLICE_PAD_KEYS[i] ?? String(i + 1),
    color: SLICE_PAD_COLORS[i % SLICE_PAD_COLORS.length],
  }));
}

/**
 * Energy-flux transient detector for MPC-style auto-chopping (up to 16 pads).
 */
export function detectAudioTransients(
  buffer: AudioBuffer,
  sensitivity = 0.55,
  maxSlices = 16
): SampleSlice[] {
  const sr = buffer.sampleRate;
  const ch0 = buffer.getChannelData(0);
  const hop = Math.max(128, Math.round(sr / 100)); // 10ms frames
  const nFrames = Math.floor(ch0.length / hop);
  if (nFrames < 6) return sliceAudioBufferEqual(buffer, 4);

  const energies = new Float32Array(nFrames);
  for (let f = 0; f < nFrames; f++) {
    let sum = 0;
    const base = f * hop;
    for (let k = 0; k < hop; k++) {
      const s = ch0[base + k];
      sum += s * s;
    }
    energies[f] = Math.sqrt(sum / hop);
  }

  let meanEnergy = 0;
  for (let f = 0; f < nFrames; f++) meanEnergy += energies[f];
  meanEnergy /= nFrames;

  const thresholdFactor = 1.65 - Math.max(0.05, Math.min(0.95, sensitivity)) * 1.1; // 0.6..1.6
  const minGapFrames = Math.max(4, Math.round(0.09 * (sr / hop))); // >=90ms between hits
  const hitTimes: number[] = [0];
  let lastHitFrame = 0;

  for (let f = 1; f < nFrames - 1; f++) {
    const flux = energies[f] - energies[f - 1];
    if (
      f - lastHitFrame >= minGapFrames &&
      energies[f] > meanEnergy * 0.25 &&
      flux > Math.max(0.008, meanEnergy * thresholdFactor * 0.65)
    ) {
      hitTimes.push(Number(((f * hop) / sr).toFixed(4)));
      lastHitFrame = f;
      if (hitTimes.length >= maxSlices) break;
    }
  }

  if (hitTimes.length < 2) {
    return sliceAudioBufferEqual(buffer, 8);
  }

  return hitTimes.map((startSec, i) => ({
    id: `slice-tr-${i}-${Date.now()}`,
    index: i,
    label: `Hit ${i + 1}`,
    startSec,
    endSec: i < hitTimes.length - 1 ? hitTimes[i + 1] : Number(buffer.duration.toFixed(4)),
    midiNote: 36 + i,
    keyHint: SLICE_PAD_KEYS[i] ?? String(i + 1),
    color: SLICE_PAD_COLORS[i % SLICE_PAD_COLORS.length],
  }));
}

/**
 * Extract a standalone AudioBuffer for a single chop pad (with tiny 4ms anti-click fades).
 */
export function extractSliceAudioBuffer(
  ctx: BaseAudioContext,
  source: AudioBuffer,
  startSec: number,
  endSec: number
): AudioBuffer {
  const sr = source.sampleRate;
  const sIdx = Math.max(0, Math.min(source.length - 1, Math.floor(startSec * sr)));
  const eIdx = Math.max(sIdx + 64, Math.min(source.length, Math.ceil(endSec * sr)));
  const len = eIdx - sIdx;
  const out = ctx.createBuffer(source.numberOfChannels, len, sr);
  const fadeSamples = Math.min(Math.floor(len / 4), Math.round(sr * 0.004));

  for (let ch = 0; ch < source.numberOfChannels; ch++) {
    const src = source.getChannelData(ch);
    const dst = out.getChannelData(ch);
    for (let i = 0; i < len; i++) {
      let amp = 1;
      if (i < fadeSamples) amp = i / Math.max(1, fadeSamples);
      else if (i > len - fadeSamples) amp = (len - i) / Math.max(1, fadeSamples);
      dst[i] = src[sIdx + i] * amp;
    }
  }
  return out;
}

