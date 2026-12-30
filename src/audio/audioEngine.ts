import { DEFAULT_MASTER_FX, DEFAULT_TRACK_FX, DRUM_KITS, NOTE_NAMES, SCALES } from '../data/presets';
import {
  Bass808Params,
  BeatPattern,
  BitDepth,
  Clip,
  DrumVoice,
  InstrumentType,
  MasterFXParams,
  MetronomeSettings,
  MidiNote,
  PitchTelemetryPoint,
  ScaleName,
  StudioProject,
  SynthParams,
  Track,
  TrackAutomationParam,
} from '../types/studio';
import { loadAudioBufferFromIdb, saveAudioBufferToIdb } from './audioStorage';
import {
  AUTOTUNE_WORKLET_SOURCE,
  AutoTuneOptions,
  renderAutoTunedVocalBuffer,
} from './autoTuneEngine';
import {
  detectAudioBpm,
  renderPitchAndTimeBuffer,
  splitAudioBufferIntoFourDspStems,
  transcribeAudioBufferToMidi,
} from './dspProcessors';
import { audioBufferToMp3Blob } from './mp3Encoder';
import { splitAudioBufferIntoSixNeuralStems } from './neuralStemEngine';

function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

function makeDistortionCurve(amount: number): Float32Array {
  const k = amount * 2.5;
  const nSamples = 44100;
  const curve = new Float32Array(nSamples);
  const deg = Math.PI / 180;
  for (let i = 0; i < nSamples; ++i) {
    const x = (i * 2) / nSamples - 1;
    curve[i] = k === 0 ? x : ((3 + k) * x * 20 * deg) / (Math.PI + k * Math.abs(x));
  }
  return curve;
}

interface PersistentTrackBus {
  inputGain: GainNode;
  hpf: BiquadFilterNode;
  eqLow: BiquadFilterNode;
  eqMid: BiquadFilterNode;
  eqHigh: BiquadFilterNode;
  deEsser: BiquadFilterNode;
  shaper: WaveShaperNode;
  comp: DynamicsCompressorNode;
  chorusWet: GainNode;
  doublerWet: GainNode;
  delay: DelayNode;
  delayFb: GainNode;
  delayWet: GainNode;
  reverb: ConvolverNode;
  reverbWet: GainNode;
  duckGain: GainNode;
  panner: StereoPannerNode | null;
  analyser: AnalyserNode;
  outNode: GainNode;
  auxSendGain: GainNode;
  routedTargetId: string;
  routedAuxTargetId: string | null;
  lastDecay: number;
}

export interface MicTunerReading {
  active: boolean;
  db: number;
  hz: number | null;
  noteName: string;
  cents: number;
}

const TUNER_NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

class FreeTrackAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private masterLow: BiquadFilterNode | null = null;
  private masterMid: BiquadFilterNode | null = null;
  private masterHigh: BiquadFilterNode | null = null;
  private masterComp: DynamicsCompressorNode | null = null;
  private limiter: DynamicsCompressorNode | null = null;
  private analyser: AnalyserNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private reverbBuffers = new Map<string, AudioBuffer>();
  private trackBuses = new Map<string, PersistentTrackBus>();
  private micStream: MediaStream | null = null;
  private micSource: MediaStreamAudioSourceNode | null = null;
  private micAnalyser: AnalyserNode | null = null;
  private micTimeData: Float32Array<ArrayBuffer> | null = null;
  private liveMonitorSource: MediaStreamAudioSourceNode | null = null;
  private liveMonitorGain: GainNode | null = null;
  private liveAutoTuneNode: AudioWorkletNode | null = null;
  private autoTuneWorkletLoaded = false;
  private activeAudioSources = new Set<AudioBufferSourceNode>();
  public audioBuffers = new Map<string, AudioBuffer>();

  public ensureContext(): AudioContext {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx({ latencyHint: 'interactive' });
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0.85;

      this.masterLow = this.ctx.createBiquadFilter();
      this.masterLow.type = 'lowshelf';
      this.masterLow.frequency.value = 110;

      this.masterMid = this.ctx.createBiquadFilter();
      this.masterMid.type = 'peaking';
      this.masterMid.frequency.value = 1400;
      this.masterMid.Q.value = 0.9;

      this.masterHigh = this.ctx.createBiquadFilter();
      this.masterHigh.type = 'highshelf';
      this.masterHigh.frequency.value = 7500;

      this.masterComp = this.ctx.createDynamicsCompressor();
      this.masterComp.threshold.value = -10;
      this.masterComp.ratio.value = 2.5;
      this.masterComp.attack.value = 0.01;
      this.masterComp.release.value = 0.15;

      this.limiter = this.ctx.createDynamicsCompressor();
      this.limiter.threshold.value = -1;
      this.limiter.knee.value = 3;
      this.limiter.ratio.value = 16;
      this.limiter.attack.value = 0.001;
      this.limiter.release.value = 0.08;

      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 256;

      this.masterGain.connect(this.masterLow);
      this.masterLow.connect(this.masterMid);
      this.masterMid.connect(this.masterHigh);
      this.masterHigh.connect(this.masterComp);
      this.masterComp.connect(this.limiter);
      this.limiter.connect(this.analyser);
      this.analyser.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  public getDestination(): AudioNode {
    this.ensureContext();
    return this.masterGain!;
  }

  public setMasterVolume(vol: number) {
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(Math.max(0, Math.min(1.5, vol)), this.ctx.currentTime, 0.015);
    }
  }

  public getMasterFrequencyData(target: Uint8Array<ArrayBuffer>): boolean {
    if (!this.analyser) return false;
    this.analyser.getByteFrequencyData(target);
    return true;
  }

  public getAnalyserBinCount(): number {
    return this.analyser ? this.analyser.frequencyBinCount : 128;
  }

  public evaluateTrackAutomation(
    track: Track,
    param: TrackAutomationParam,
    beat: number
  ): number | null {
    const pts = (track.automation ?? [])
      .filter((p) => p.param === param)
      .sort((a, b) => a.beat - b.beat);
    if (pts.length === 0) return null;
    if (beat <= pts[0].beat) return pts[0].value;
    if (beat >= pts[pts.length - 1].beat) return pts[pts.length - 1].value;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      if (beat >= a.beat && beat <= b.beat) {
        const span = Math.max(1e-5, b.beat - a.beat);
        const t = (beat - a.beat) / span;
        return a.value + (b.value - a.value) * t;
      }
    }
    return pts[pts.length - 1].value;
  }

  public getEffectiveClipFades(
    track: Track,
    clip: Clip
  ): { fadeInBeats: number; fadeOutBeats: number } {
    let fadeInBeats = clip.fadeInBeats ?? 0;
    let fadeOutBeats = clip.fadeOutBeats ?? 0;
    if (clip.kind !== 'audio') return { fadeInBeats, fadeOutBeats };

    const cStart = clip.startBeat;
    const cEnd = clip.startBeat + clip.durationBeats;
    for (const other of track.clips) {
      if (other.id === clip.id || other.kind !== 'audio') continue;
      const oStart = other.startBeat;
      const oEnd = other.startBeat + other.durationBeats;
      if (oStart < cStart && oEnd > cStart && oEnd < cEnd) {
        fadeInBeats = Math.max(fadeInBeats, Math.min(2, oEnd - cStart));
      }
      if (oStart > cStart && oStart < cEnd && oEnd > cEnd) {
        fadeOutBeats = Math.max(fadeOutBeats, Math.min(2, cEnd - oStart));
      }
    }
    return { fadeInBeats, fadeOutBeats };
  }

  public getOrUpdateLiveTrackBus(track: Track, atBeat?: number): AudioNode {
    const ctx = this.ensureContext();
    const fx = track.fx ?? DEFAULT_TRACK_FX;
    let bus = this.trackBuses.get(track.id);

    if (!bus) {
      const inputGain = ctx.createGain();
      const hpf = ctx.createBiquadFilter();
      hpf.type = 'highpass';
      hpf.frequency.value = fx.hpfHz ?? 30;

      const eqLow = ctx.createBiquadFilter();
      eqLow.type = 'lowshelf';
      eqLow.frequency.value = 120;

      const eqMid = ctx.createBiquadFilter();
      eqMid.type = 'peaking';
      eqMid.frequency.value = 1200;
      eqMid.Q.value = 1.0;

      const eqHigh = ctx.createBiquadFilter();
      eqHigh.type = 'highshelf';
      eqHigh.frequency.value = 7800;

      const deEsser = ctx.createBiquadFilter();
      deEsser.type = 'peaking';
      deEsser.frequency.value = 6500;
      deEsser.Q.value = 2.2;
      deEsser.gain.value = -((fx.deEsser ?? 0) / 100) * 9;

      const shaper = ctx.createWaveShaper();
      shaper.curve = makeDistortionCurve(0);

      const comp = ctx.createDynamicsCompressor();
      comp.attack.value = 0.005;
      comp.release.value = 0.12;

      const chorusDelay = ctx.createDelay(0.1);
      chorusDelay.delayTime.value = 0.022;
      const chorusLfo = ctx.createOscillator();
      const chorusDepth = ctx.createGain();
      chorusLfo.frequency.value = 1.4;
      chorusDepth.gain.value = 0.006;
      chorusLfo.connect(chorusDepth);
      chorusDepth.connect(chorusDelay.delayTime);
      chorusLfo.start();
      const chorusWet = ctx.createGain();
      chorusWet.gain.value = fx.chorusMix ?? 0;

      // Haas Vocal Doubler (14ms micro-delay)
      const doublerDelay = ctx.createDelay(0.05);
      doublerDelay.delayTime.value = 0.014;
      const doublerWet = ctx.createGain();
      doublerWet.gain.value = ((fx.vocalDoubler ?? 0) / 100) * 0.45;

      const delay = ctx.createDelay(1.0);
      const delayFb = ctx.createGain();
      const delayWet = ctx.createGain();

      const reverb = ctx.createConvolver();
      reverb.buffer = this.getReverbImpulse(ctx, fx.reverbDecay);
      const reverbWet = ctx.createGain();

      const duckGain = ctx.createGain();
      duckGain.gain.value = 1;

      const analyser = ctx.createAnalyser();
      analyser.fftSize = 64;

      const panner = typeof ctx.createStereoPanner === 'function' ? ctx.createStereoPanner() : null;

      inputGain.connect(hpf);
      hpf.connect(eqLow);
      eqLow.connect(eqMid);
      eqMid.connect(eqHigh);
      eqHigh.connect(deEsser);
      deEsser.connect(shaper);
      shaper.connect(comp);

      // Dry
      comp.connect(duckGain);

      // Chorus Send
      comp.connect(chorusDelay);
      chorusDelay.connect(chorusWet);
      chorusWet.connect(duckGain);

      // Vocal Doubler Send
      comp.connect(doublerDelay);
      doublerDelay.connect(doublerWet);
      doublerWet.connect(duckGain);

      // Delay
      comp.connect(delay);
      delay.connect(delayFb);
      delayFb.connect(delay);
      delay.connect(delayWet);
      delayWet.connect(duckGain);

      // Reverb
      comp.connect(reverb);
      reverb.connect(reverbWet);
      reverbWet.connect(duckGain);

      const outNode = ctx.createGain();
      outNode.gain.value = 1;
      const auxSendGain = ctx.createGain();
      auxSendGain.gain.value = 0;

      duckGain.connect(analyser);
      if (panner) {
        analyser.connect(panner);
        panner.connect(outNode);
      } else {
        analyser.connect(outNode);
      }
      outNode.connect(this.masterGain!);
      outNode.connect(auxSendGain);

      bus = {
        inputGain,
        hpf,
        eqLow,
        eqMid,
        eqHigh,
        deEsser,
        shaper,
        comp,
        chorusWet,
        doublerWet,
        delay,
        delayFb,
        delayWet,
        reverb,
        reverbWet,
        duckGain,
        panner,
        analyser,
        outNode,
        auxSendGain,
        routedTargetId: 'master',
        routedAuxTargetId: null,
        lastDecay: fx.reverbDecay,
      };
      this.trackBuses.set(track.id, bus);
    }

    // Dynamic Bus Routing & Parallel Aux Send
    const desiredOut =
      track.type !== 'bus' &&
      track.outputBusId &&
      track.outputBusId !== 'master' &&
      track.outputBusId !== track.id &&
      this.trackBuses.has(track.outputBusId)
        ? track.outputBusId
        : 'master';

    if (bus.routedTargetId !== desiredOut) {
      try {
        bus.outNode.disconnect();
        bus.outNode.connect(bus.auxSendGain);
        if (desiredOut === 'master') {
          bus.outNode.connect(this.masterGain!);
        } else {
          const targetBus = this.trackBuses.get(desiredOut);
          if (targetBus) bus.outNode.connect(targetBus.inputGain);
          else bus.outNode.connect(this.masterGain!);
        }
        bus.routedTargetId = desiredOut;
      } catch {
        // ignore reconnect errors
      }
    }

    const auxTarget =
      track.type !== 'bus' &&
      (track.busSendLevel ?? 0) > 0 &&
      track.outputBusId &&
      track.outputBusId !== 'master' &&
      desiredOut === 'master' &&
      this.trackBuses.has(track.outputBusId)
        ? track.outputBusId
        : null;
    if (bus.routedAuxTargetId !== auxTarget) {
      try {
        bus.auxSendGain.disconnect();
        if (auxTarget) {
          const tBus = this.trackBuses.get(auxTarget);
          if (tBus) bus.auxSendGain.connect(tBus.inputGain);
        }
        bus.routedAuxTargetId = auxTarget;
      } catch {
        // ignore
      }
    }
    bus.auxSendGain.gain.setTargetAtTime(auxTarget ? (track.busSendLevel ?? 0) : 0, ctx.currentTime, 0.02);

    const t = ctx.currentTime;
    const autoVol = atBeat !== undefined ? this.evaluateTrackAutomation(track, 'volume', atBeat) : null;
    const autoPan = atBeat !== undefined ? this.evaluateTrackAutomation(track, 'pan', atBeat) : null;
    const autoFilter = atBeat !== undefined ? this.evaluateTrackAutomation(track, 'filter', atBeat) : null;
    const autoRev = atBeat !== undefined ? this.evaluateTrackAutomation(track, 'reverb', atBeat) : null;

    bus.inputGain.gain.setTargetAtTime(autoVol !== null ? autoVol * 1.2 : track.volume, t, 0.015);
    bus.hpf.frequency.setTargetAtTime(
      autoFilter !== null ? 20 + autoFilter * 3500 : fx.hpfHz ?? 30,
      t,
      0.02
    );
    bus.eqLow.gain.setTargetAtTime(fx.eqLowDb, t, 0.02);
    bus.eqMid.gain.setTargetAtTime(fx.eqMidDb, t, 0.02);
    bus.eqHigh.gain.setTargetAtTime(fx.eqHighDb, t, 0.02);
    bus.deEsser.gain.setTargetAtTime(-((fx.deEsser ?? 0) / 100) * 9, t, 0.02);
    bus.shaper.curve = makeDistortionCurve(fx.drive * 0.45);
    bus.comp.threshold.setTargetAtTime(fx.compThreshold, t, 0.02);
    bus.comp.ratio.setTargetAtTime(Math.max(1, fx.compRatio), t, 0.02);
    bus.chorusWet.gain.setTargetAtTime(fx.chorusMix ?? 0, t, 0.02);
    bus.doublerWet.gain.setTargetAtTime(((fx.vocalDoubler ?? 0) / 100) * 0.45, t, 0.02);
    bus.delay.delayTime.setTargetAtTime(Math.max(0.05, Math.min(0.8, fx.delayTimeMs / 1000)), t, 0.02);
    bus.delayFb.gain.setTargetAtTime(Math.min(0.75, fx.delayFeedback), t, 0.02);
    bus.delayWet.gain.setTargetAtTime(fx.delayMix, t, 0.02);
    bus.reverbWet.gain.setTargetAtTime(autoRev !== null ? autoRev * 0.8 : fx.reverbMix, t, 0.02);
    if (Math.abs(bus.lastDecay - fx.reverbDecay) > 0.2) {
      bus.reverb.buffer = this.getReverbImpulse(ctx, fx.reverbDecay);
      bus.lastDecay = fx.reverbDecay;
    }
    if (bus.panner) {
      bus.panner.pan.setTargetAtTime(autoPan !== null ? autoPan * 2 - 1 : track.pan, t, 0.015);
    }
    return bus.inputGain;
  }

  public triggerSidechainDuck(track: Track, time: number) {
    const duckPct = track.fx?.sidechainDuck ?? 0;
    if (duckPct <= 0) return;
    const bus = this.trackBuses.get(track.id);
    if (!bus) return;
    const minGain = Math.max(0.08, 1 - (duckPct / 100) * 0.88);
    bus.duckGain.gain.cancelScheduledValues(time);
    bus.duckGain.gain.setValueAtTime(1, time);
    bus.duckGain.gain.linearRampToValueAtTime(minGain, time + 0.018);
    bus.duckGain.gain.exponentialRampToValueAtTime(1, time + 0.24);
  }

  public getTrackLevel(trackId: string): number {
    const bus = this.trackBuses.get(trackId);
    if (!bus) return 0;
    const data = new Uint8Array(bus.analyser.frequencyBinCount);
    bus.analyser.getByteTimeDomainData(data);
    let max = 0;
    for (let i = 0; i < data.length; i++) {
      const v = Math.abs(data[i] - 128) / 128;
      if (v > max) max = v;
    }
    return Math.min(1, max * 2.2);
  }

  public reverseBuffer(bufferId: string): { bufferId: string; peaks: number[] } | null {
    const orig = this.audioBuffers.get(bufferId);
    if (!orig) return null;
    const ctx = this.ensureContext();
    const reversed = ctx.createBuffer(orig.numberOfChannels, orig.length, orig.sampleRate);
    for (let ch = 0; ch < orig.numberOfChannels; ch++) {
      const src = orig.getChannelData(ch);
      const dst = reversed.getChannelData(ch);
      for (let i = 0; i < orig.length; i++) {
        dst[i] = src[orig.length - 1 - i];
      }
    }
    const newId = `rev-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    this.audioBuffers.set(newId, reversed);
    return { bufferId: newId, peaks: this.computePeaks(reversed, 80) };
  }

  public setMasterFx(fx: MasterFXParams) {
    if (!this.ctx || !this.masterLow || !this.masterMid || !this.masterHigh || !this.masterComp || !this.limiter) {
      return;
    }
    const t = this.ctx.currentTime;
    this.masterLow.gain.setTargetAtTime(fx.lowDb, t, 0.02);
    this.masterMid.gain.setTargetAtTime(fx.midDb, t, 0.02);
    this.masterHigh.gain.setTargetAtTime(fx.highDb, t, 0.02);
    this.masterComp.threshold.setTargetAtTime(fx.compThreshold, t, 0.02);
    this.limiter.threshold.setTargetAtTime(fx.limiterCeilingDb, t, 0.02);
  }

  private getReverbImpulse(ctx: BaseAudioContext, decaySec: number): AudioBuffer {
    const key = `${ctx.sampleRate}-${decaySec.toFixed(1)}`;
    if (ctx === this.ctx && this.reverbBuffers.has(key)) {
      return this.reverbBuffers.get(key)!;
    }
    const length = Math.max(1024, Math.floor(ctx.sampleRate * decaySec));
    const impulse = ctx.createBuffer(2, length, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = impulse.getChannelData(ch);
      for (let i = 0; i < length; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / length, 2.6);
      }
    }
    if (ctx === this.ctx) {
      this.reverbBuffers.set(key, impulse);
    }
    return impulse;
  }

  public getMasterLevel(): number {
    if (!this.analyser) return 0;
    const data = new Uint8Array(this.analyser.frequencyBinCount);
    this.analyser.getByteTimeDomainData(data);
    let max = 0;
    for (let i = 0; i < data.length; i++) {
      const v = Math.abs(data[i] - 128) / 128;
      if (v > max) max = v;
    }
    return Math.min(1, max * 1.8);
  }

  private getNoiseBuffer(ctx: BaseAudioContext): AudioBuffer {
    if (this.noiseBuffer && this.noiseBuffer.sampleRate === ctx.sampleRate) {
      return this.noiseBuffer;
    }
    const bufferSize = ctx.sampleRate * 1.5;
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    if (ctx === this.ctx) {
      this.noiseBuffer = buffer;
    }
    return buffer;
  }

  public getHardwareLatencyMs(): number {
    if (!this.ctx) {
      return 35;
    }
    const ctx = this.ctx as AudioContext & { outputLatency?: number; baseLatency?: number };
    const outMs = (ctx.outputLatency ?? 0.025) * 1000;
    const baseMs = (ctx.baseLatency ?? 0.015) * 1000;
    return Math.round(Math.max(10, Math.min(250, outMs + baseMs)));
  }

  public playMetronomeClick(
    time: number,
    role: 'downbeat' | 'beat' | 'sub' = 'beat',
    settings?: Partial<MetronomeSettings>
  ) {
    const ctx = this.ensureContext();
    const sound = settings?.sound ?? 'classic';
    const vol = Math.max(0.05, Math.min(1.5, settings?.volume ?? 0.85));
    const accent = settings?.accentDownbeat !== false;
    const effectiveRole = role === 'downbeat' && !accent ? 'beat' : role;
    const levelMult = effectiveRole === 'downbeat' ? 1.0 : effectiveRole === 'beat' ? 0.62 : 0.35;
    const peakGain = 0.28 * vol * levelMult;

    if (sound === 'hihat') {
      const src = ctx.createBufferSource();
      src.buffer = this.getNoiseBuffer(ctx);
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.setValueAtTime(effectiveRole === 'downbeat' ? 5200 : 7200, time);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(peakGain * 0.9, time);
      gain.gain.exponentialRampToValueAtTime(0.001, time + (effectiveRole === 'downbeat' ? 0.06 : 0.032));
      src.connect(hp);
      hp.connect(gain);
      gain.connect(this.masterGain!);
      src.start(time);
      src.stop(time + 0.065);
      return;
    }

    if (sound === 'cowbell') {
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(effectiveRole === 'downbeat' ? 880 : 720, time);
      bp.Q.value = 3.2;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(peakGain * 0.75, time);
      gain.gain.exponentialRampToValueAtTime(0.001, time + 0.09);
      const osc1 = ctx.createOscillator();
      const osc2 = ctx.createOscillator();
      osc1.type = 'square';
      osc2.type = 'square';
      osc1.frequency.setValueAtTime(effectiveRole === 'downbeat' ? 560 : 490, time);
      osc2.frequency.setValueAtTime(effectiveRole === 'downbeat' ? 845 : 735, time);
      osc1.connect(bp);
      osc2.connect(bp);
      bp.connect(gain);
      gain.connect(this.masterGain!);
      osc1.start(time);
      osc2.start(time);
      osc1.stop(time + 0.095);
      osc2.stop(time + 0.095);
      return;
    }

    if (sound === 'woodblock') {
      const osc = ctx.createOscillator();
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      const freq = effectiveRole === 'downbeat' ? 980 : effectiveRole === 'beat' ? 740 : 620;
      bp.frequency.setValueAtTime(freq, time);
      bp.Q.value = 4.0;
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq * 1.15, time);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.88, time + 0.035);
      gain.gain.setValueAtTime(peakGain * 1.15, time);
      gain.gain.exponentialRampToValueAtTime(0.001, time + 0.05);
      osc.connect(bp);
      bp.connect(gain);
      gain.connect(this.masterGain!);
      osc.start(time);
      osc.stop(time + 0.055);
      return;
    }

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = sound === 'soft' ? 'sine' : 'triangle';
    const freq =
      sound === 'soft'
        ? effectiveRole === 'downbeat'
          ? 880
          : effectiveRole === 'beat'
            ? 620
            : 480
        : effectiveRole === 'downbeat'
          ? 1480
          : effectiveRole === 'beat'
            ? 960
            : 700;
    osc.frequency.setValueAtTime(freq, time);
    gain.gain.setValueAtTime(peakGain, time);
    gain.gain.exponentialRampToValueAtTime(0.001, time + (sound === 'soft' ? 0.06 : 0.042));
    osc.connect(gain);
    gain.connect(this.masterGain!);
    osc.start(time);
    osc.stop(time + 0.065);
  }

  public playDrumHit(
    ctx: BaseAudioContext,
    dest: AudioNode,
    kitId: string,
    voice: DrumVoice,
    time: number,
    velocity = 100,
    pitchOffset = 0,
    lengthMult = 1
  ) {
    const kit = DRUM_KITS.find((k) => k.id === kitId) ?? DRUM_KITS[0];
    const velGain = Math.max(0.05, Math.min(1.2, velocity / 127));
    const pitchRatio = Math.pow(2, pitchOffset / 12);

    if (voice === 'kick') {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      const startFreq = kit.kickFreq * pitchRatio;
      const endFreq = 42 * pitchRatio;
      const dur = 0.28 * lengthMult;
      osc.frequency.setValueAtTime(startFreq, time);
      osc.frequency.exponentialRampToValueAtTime(Math.max(24, endFreq), time + 0.09);

      gain.gain.setValueAtTime(velGain * kit.kickPunch, time);
      gain.gain.exponentialRampToValueAtTime(0.001, time + dur);

      // Click transient
      const clickOsc = ctx.createOscillator();
      const clickGain = ctx.createGain();
      clickOsc.type = 'triangle';
      clickOsc.frequency.setValueAtTime(startFreq * 2.4, time);
      clickGain.gain.setValueAtTime(velGain * 0.35, time);
      clickGain.gain.exponentialRampToValueAtTime(0.001, time + 0.02);
      clickOsc.connect(clickGain);
      clickGain.connect(dest);
      clickOsc.start(time);
      clickOsc.stop(time + 0.025);

      osc.connect(gain);
      gain.connect(dest);
      osc.start(time);
      osc.stop(time + dur + 0.02);
      return;
    }

    if (voice === 'snare' || voice === 'clap') {
      const noise = ctx.createBufferSource();
      noise.buffer = this.getNoiseBuffer(ctx);
      const filter = ctx.createBiquadFilter();
      filter.type = voice === 'clap' ? 'bandpass' : 'highpass';
      filter.frequency.value = voice === 'clap' ? 1400 * pitchRatio : 950 * pitchRatio;
      filter.Q.value = voice === 'clap' ? 1.8 : 0.7;

      const noiseGain = ctx.createGain();
      const dur = (voice === 'clap' ? 0.22 : 0.18) * lengthMult;
      noiseGain.gain.setValueAtTime(velGain * 0.55, time);
      noiseGain.gain.exponentialRampToValueAtTime(0.001, time + dur);
      noise.connect(filter);
      filter.connect(noiseGain);
      noiseGain.connect(dest);
      noise.start(time);
      noise.stop(time + dur + 0.02);

      if (voice === 'snare') {
        const body = ctx.createOscillator();
        const bodyGain = ctx.createGain();
        body.type = 'triangle';
        body.frequency.setValueAtTime(kit.snareTone * pitchRatio, time);
        body.frequency.exponentialRampToValueAtTime(kit.snareTone * 0.65 * pitchRatio, time + 0.08);
        bodyGain.gain.setValueAtTime(velGain * 0.45, time);
        bodyGain.gain.exponentialRampToValueAtTime(0.001, time + 0.11);
        body.connect(bodyGain);
        bodyGain.connect(dest);
        body.start(time);
        body.stop(time + 0.12);
      }
      return;
    }

    if (voice === 'hihat_closed' || voice === 'hihat_open' || voice === 'crash') {
      const noise = ctx.createBufferSource();
      noise.buffer = this.getNoiseBuffer(ctx);
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = Math.min(14000, kit.hatBrightness * pitchRatio);

      const gain = ctx.createGain();
      const baseDur = voice === 'hihat_closed' ? 0.055 : voice === 'hihat_open' ? 0.32 : 0.85;
      const dur = baseDur * lengthMult;
      gain.gain.setValueAtTime(velGain * (voice === 'crash' ? 0.35 : 0.28), time);
      gain.gain.exponentialRampToValueAtTime(0.001, time + dur);

      noise.connect(hp);
      hp.connect(gain);
      gain.connect(dest);
      noise.start(time);
      noise.stop(time + dur + 0.02);
      return;
    }

    // perc or tom
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = voice === 'perc' ? 'triangle' : 'sine';
    const baseFreq = (voice === 'perc' ? 420 : 125) * pitchRatio;
    const dur = (voice === 'perc' ? 0.09 : 0.24) * lengthMult;
    osc.frequency.setValueAtTime(baseFreq, time);
    osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.55, time + dur);
    gain.gain.setValueAtTime(velGain * 0.5, time);
    gain.gain.exponentialRampToValueAtTime(0.001, time + dur);
    osc.connect(gain);
    gain.connect(dest);
    osc.start(time);
    osc.stop(time + dur + 0.02);
  }

  public playInstrumentNote(
    ctx: BaseAudioContext,
    dest: AudioNode,
    instrument: InstrumentType,
    midiPitch: number,
    velocity: number,
    time: number,
    durationSec: number,
    synthParams: SynthParams,
    bass808Params: Bass808Params,
    sampleBufferId?: string,
    ccCutoffOverride?: number
  ) {
    const velGain = Math.max(0.03, Math.min(1.0, velocity / 127)) * 0.45;
    const freq = midiToFreq(midiPitch);

    if (instrument === 'drums') {
      const voiceMap: Record<number, DrumVoice> = {
        0: 'kick',
        2: 'snare',
        3: 'clap',
        6: 'hihat_closed',
        10: 'hihat_open',
        5: 'tom',
        9: 'crash',
      };
      const voice = voiceMap[((midiPitch % 12) + 12) % 12] ?? 'perc';
      this.playDrumHit(ctx, dest, 'trap', voice, time, velocity);
      return;
    }

    if (instrument === 'sampler' && sampleBufferId && this.audioBuffers.has(sampleBufferId)) {
      const buf = this.audioBuffers.get(sampleBufferId)!;
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.playbackRate.value = Math.pow(2, (midiPitch - 60) / 12);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(velGain * 1.4, time);
      gain.gain.setTargetAtTime(0.001, time + Math.max(0.05, durationSec), 0.05);
      src.connect(gain);
      gain.connect(dest);
      src.start(time);
      src.stop(time + Math.min(buf.duration / src.playbackRate.value, durationSec + 0.4));
      return;
    }

    if (instrument === '808') {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const shaper = ctx.createWaveShaper();
      shaper.curve = makeDistortionCurve(bass808Params.distortion);
      shaper.oversample = '2x';

      osc.type = 'sine';
      const tunedFreq = midiToFreq(midiPitch + bass808Params.tune);
      const startFreq = tunedFreq * Math.pow(2, bass808Params.pitchEnvAmount / 12);
      const totalDur = Math.max(durationSec, bass808Params.decay);

      osc.frequency.setValueAtTime(startFreq, time);
      osc.frequency.exponentialRampToValueAtTime(
        Math.max(28, tunedFreq),
        time + Math.max(0.015, bass808Params.pitchEnvDecay)
      );

      gain.gain.setValueAtTime(0.001, time);
      gain.gain.linearRampToValueAtTime(velGain * 1.6 * bass808Params.subGain, time + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.001, time + totalDur);

      osc.connect(shaper);
      shaper.connect(gain);
      gain.connect(dest);
      osc.start(time);
      osc.stop(time + totalDur + 0.04);
      return;
    }

    // Standard poly / acoustic / orchestral / lo-fi instruments
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    const baseCutoff = ccCutoffOverride !== undefined ? 120 + ccCutoffOverride * 12000 : synthParams.filterCutoff;
    filter.frequency.setValueAtTime(baseCutoff, time);
    filter.Q.value = synthParams.filterRes;

    const amp = ctx.createGain();
    let attack = synthParams.attack;
    let decay = synthParams.decay;
    let sustain = synthParams.sustain;
    let release = synthParams.release;
    let wave1: OscillatorType = synthParams.osc1Wave;
    let wave2: OscillatorType = synthParams.osc2Wave;
    let detune = synthParams.osc2Detune;

    if (instrument === 'epiano' || instrument === 'lofi') {
      wave1 = 'sine';
      wave2 = 'triangle';
      attack = 0.008;
      decay = 0.45;
      sustain = 0.3;
      release = 0.45;
      detune = instrument === 'lofi' ? 14 : 4;
      filter.frequency.setValueAtTime(instrument === 'lofi' ? 2200 : 4200, time);
    } else if (instrument === 'piano') {
      wave1 = 'triangle';
      wave2 = 'sawtooth';
      attack = 0.004;
      decay = 0.35;
      sustain = 0.25;
      release = 0.4;
      filter.frequency.setValueAtTime(3800, time);
    } else if (instrument === 'organ') {
      wave1 = 'sine';
      wave2 = 'square';
      attack = 0.01;
      decay = 0.05;
      sustain = 0.85;
      release = 0.12;
      filter.frequency.setValueAtTime(2800, time);
    } else if (instrument === 'bass') {
      wave1 = 'sawtooth';
      wave2 = 'triangle';
      attack = 0.006;
      decay = 0.22;
      sustain = 0.55;
      release = 0.15;
      filter.frequency.setValueAtTime(950, time);
    } else if (instrument === 'guitar') {
      wave1 = 'sawtooth';
      wave2 = 'triangle';
      attack = 0.003;
      decay = 0.28;
      sustain = 0.18;
      release = 0.25;
      filter.frequency.setValueAtTime(3400, time);
      filter.frequency.exponentialRampToValueAtTime(750, time + Math.min(0.4, durationSec));
    } else if (instrument === 'strings' || instrument === 'pad') {
      wave1 = 'sawtooth';
      wave2 = 'sawtooth';
      attack = instrument === 'pad' ? 0.35 : 0.18;
      decay = 0.4;
      sustain = 0.8;
      release = 0.65;
      detune = 18;
      filter.frequency.setValueAtTime(instrument === 'pad' ? 1800 : 3200, time);
    } else if (instrument === 'brass') {
      wave1 = 'sawtooth';
      wave2 = 'square';
      attack = 0.05;
      decay = 0.18;
      sustain = 0.72;
      release = 0.22;
      filter.frequency.setValueAtTime(600, time);
      filter.frequency.exponentialRampToValueAtTime(3600, time + 0.12);
    }

    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const g1 = ctx.createGain();
    const g2 = ctx.createGain();

    osc1.type = wave1;
    osc2.type = wave2;
    osc1.frequency.setValueAtTime(freq, time);
    osc2.frequency.setValueAtTime(instrument === 'organ' ? freq * 2 : freq, time);
    osc2.detune.setValueAtTime(detune, time);

    g1.gain.value = 1 - synthParams.oscMix * 0.5;
    g2.gain.value = synthParams.oscMix * 0.7;

    // LFO for warble / vibrato
    const lfoDepth = instrument === 'lofi' ? synthParams.lofiWarble * 18 : synthParams.lfoDepth * 15;
    if (lfoDepth > 0.5) {
      const lfo = ctx.createOscillator();
      const lfoGain = ctx.createGain();
      lfo.frequency.value = instrument === 'lofi' ? 2.4 : synthParams.lfoRate;
      lfoGain.gain.value = lfoDepth;
      lfo.connect(lfoGain);
      lfoGain.connect(osc1.detune);
      lfoGain.connect(osc2.detune);
      lfo.start(time);
      lfo.stop(time + durationSec + release + 0.05);
    }

    // Lo-Fi vinyl crackle layer
    if (instrument === 'lofi' && synthParams.lofiCrackle > 0.05) {
      const crackle = ctx.createBufferSource();
      crackle.buffer = this.getNoiseBuffer(ctx);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 3200;
      const cg = ctx.createGain();
      cg.gain.value = synthParams.lofiCrackle * 0.025;
      crackle.connect(bp);
      bp.connect(cg);
      cg.connect(dest);
      crackle.start(time);
      crackle.stop(time + durationSec + 0.1);
    }

    const stopTime = time + durationSec + release;
    amp.gain.setValueAtTime(0.0001, time);
    amp.gain.linearRampToValueAtTime(velGain, time + attack);
    amp.gain.linearRampToValueAtTime(Math.max(0.001, velGain * sustain), time + attack + decay);
    amp.gain.setValueAtTime(Math.max(0.001, velGain * sustain), time + durationSec);
    amp.gain.exponentialRampToValueAtTime(0.0001, stopTime);

    osc1.connect(g1);
    osc2.connect(g2);
    g1.connect(filter);
    g2.connect(filter);
    filter.connect(amp);
    amp.connect(dest);

    osc1.start(time);
    osc2.start(time);
    osc1.stop(stopTime + 0.02);
    osc2.stop(stopTime + 0.02);
  }

  public createTrackChain(
    ctx: BaseAudioContext,
    dest: AudioNode,
    track: Track,
    kickHitTimes: number[] = []
  ): AudioNode {
    const fx = track.fx ?? DEFAULT_TRACK_FX;
    const inputGain = ctx.createGain();
    inputGain.gain.value = track.volume;

    // High-Pass Filter (Clean mud / vocal rumble)
    const hpf = ctx.createBiquadFilter();
    hpf.type = 'highpass';
    hpf.frequency.value = Math.max(20, Math.min(400, fx.hpfHz ?? 24));

    // 3-Band EQ
    const eqLow = ctx.createBiquadFilter();
    eqLow.type = 'lowshelf';
    eqLow.frequency.value = 120;
    eqLow.gain.value = fx.eqLowDb;

    const eqMid = ctx.createBiquadFilter();
    eqMid.type = 'peaking';
    eqMid.frequency.value = 1200;
    eqMid.Q.value = 1.0;
    eqMid.gain.value = fx.eqMidDb;

    const eqHigh = ctx.createBiquadFilter();
    eqHigh.type = 'highshelf';
    eqHigh.frequency.value = 7800;
    eqHigh.gain.value = fx.eqHighDb;

    // De-Esser (6.5kHz Sibilance Control)
    const deEsser = ctx.createBiquadFilter();
    deEsser.type = 'peaking';
    deEsser.frequency.value = 6500;
    deEsser.Q.value = 2.2;
    deEsser.gain.value = -((fx.deEsser ?? 0) / 100) * 9;

    // Track Compressor
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = fx.compThreshold;
    comp.ratio.value = Math.max(1, fx.compRatio);
    comp.attack.value = 0.005;
    comp.release.value = 0.12;

    inputGain.connect(hpf);
    hpf.connect(eqLow);
    eqLow.connect(eqMid);
    eqMid.connect(eqHigh);
    eqHigh.connect(deEsser);

    let postEqNode: AudioNode = deEsser;
    if (fx.drive > 1) {
      const shaper = ctx.createWaveShaper();
      shaper.curve = makeDistortionCurve(fx.drive * 0.45);
      deEsser.connect(shaper);
      postEqNode = shaper;
    }

    postEqNode.connect(comp);

    // Output sum + Offline Sidechain Ducking
    const outSum = ctx.createGain();
    outSum.gain.value = 1;
    comp.connect(outSum);

    const duckPct = fx.sidechainDuck ?? 0;
    if (duckPct > 0 && kickHitTimes.length > 0) {
      const minGain = Math.max(0.08, 1 - (duckPct / 100) * 0.88);
      for (const kt of kickHitTimes) {
        outSum.gain.setValueAtTime(1, kt);
        outSum.gain.linearRampToValueAtTime(minGain, kt + 0.018);
        outSum.gain.exponentialRampToValueAtTime(1, kt + 0.24);
      }
    }

    // Haas Vocal Doubler
    if ((fx.vocalDoubler ?? 0) > 1) {
      const doublerDelay = ctx.createDelay(0.05);
      doublerDelay.delayTime.value = 0.014;
      const doublerWet = ctx.createGain();
      doublerWet.gain.value = ((fx.vocalDoubler ?? 0) / 100) * 0.45;
      comp.connect(doublerDelay);
      doublerDelay.connect(doublerWet);
      doublerWet.connect(outSum);
    }

    // Chorus / Width Send
    if ((fx.chorusMix ?? 0) > 0.01) {
      const chorusDelay = ctx.createDelay(0.1);
      chorusDelay.delayTime.value = 0.018;
      const chorusLfo = ctx.createOscillator();
      chorusLfo.type = 'sine';
      chorusLfo.frequency.value = 1.4;
      const chorusDepth = ctx.createGain();
      chorusDepth.gain.value = 0.004;
      const chorusWet = ctx.createGain();
      chorusWet.gain.value = Math.min(0.6, fx.chorusMix ?? 0);
      chorusLfo.connect(chorusDepth);
      chorusDepth.connect(chorusDelay.delayTime);
      chorusLfo.start();
      comp.connect(chorusDelay);
      chorusDelay.connect(chorusWet);
      chorusWet.connect(outSum);
    }

    // Delay Send
    if (fx.delayMix > 0.01) {
      const delay = ctx.createDelay(1.0);
      delay.delayTime.value = Math.max(0.05, Math.min(0.8, fx.delayTimeMs / 1000));
      const fb = ctx.createGain();
      fb.gain.value = Math.min(0.75, fx.delayFeedback);
      const wet = ctx.createGain();
      wet.gain.value = fx.delayMix;
      comp.connect(delay);
      delay.connect(fb);
      fb.connect(delay);
      delay.connect(wet);
      wet.connect(outSum);
    }

    // Reverb Send
    if (fx.reverbMix > 0.01) {
      const convolver = ctx.createConvolver();
      convolver.buffer = this.getReverbImpulse(ctx, fx.reverbDecay);
      const wet = ctx.createGain();
      wet.gain.value = fx.reverbMix;
      comp.connect(convolver);
      convolver.connect(wet);
      wet.connect(outSum);
    }

    if (typeof (ctx as AudioContext).createStereoPanner === 'function') {
      const panner = ctx.createStereoPanner();
      panner.pan.value = track.pan;
      outSum.connect(panner);
      panner.connect(dest);
    } else {
      outSum.connect(dest);
    }

    return inputGain;
  }

  public stopAllAudioSources(): void {
    this.activeAudioSources.forEach((src) => {
      try {
        src.stop();
        src.disconnect();
      } catch {
        // already stopped
      }
    });
    this.activeAudioSources.clear();
  }

  public scheduleAudioClip(
    ctx: BaseAudioContext,
    dest: AudioNode,
    bufferId: string,
    startTime: number,
    offsetSec: number,
    durationSec: number,
    fadeInSec: number,
    fadeOutSec: number,
    clipGainVal = 1,
    pitchSemitones = 0
  ) {
    const buf = this.audioBuffers.get(bufferId);
    if (!buf) return;
    if (offsetSec < 0) offsetSec = 0;
    if (offsetSec >= buf.duration - 0.01) return;

    const src = ctx.createBufferSource();
    src.buffer = buf;
    const rate = pitchSemitones !== 0 ? Math.pow(2, pitchSemitones / 12) : 1;
    if (rate !== 1) {
      src.playbackRate.value = rate;
    }

    const availOutSec = (buf.duration - offsetSec) / rate;
    const playOutSec = Math.min(durationSec, availOutSec);
    if (playOutSec <= 0.01) return;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(fadeInSec > 0 ? 0.001 : clipGainVal, startTime);
    if (fadeInSec > 0) {
      gain.gain.linearRampToValueAtTime(clipGainVal, startTime + Math.min(fadeInSec, playOutSec));
    }
    if (fadeOutSec > 0 && playOutSec > fadeOutSec) {
      gain.gain.setValueAtTime(clipGainVal, startTime + playOutSec - fadeOutSec);
      gain.gain.linearRampToValueAtTime(0.001, startTime + playOutSec);
    }

    src.connect(gain);
    gain.connect(dest);
    if (ctx === this.ctx) {
      this.activeAudioSources.add(src);
      src.onended = () => {
        this.activeAudioSources.delete(src);
      };
    }
    // Note: AudioBufferSourceNode.start's 3rd arg is buffer-time duration, not output-time duration
    src.start(startTime, offsetSec, Math.min(buf.duration - offsetSec, playOutSec * rate));
  }

  private normalizeMonoCenteredBuffer(
    ctx: BaseAudioContext,
    buf: AudioBuffer,
    forceMono: boolean
  ): AudioBuffer {
    if (buf.numberOfChannels < 2) return buf;
    const ch0 = buf.getChannelData(0);
    const ch1 = buf.getChannelData(1);
    let e0 = 0;
    let e1 = 0;
    const step = Math.max(1, Math.floor(buf.length / 8000));
    for (let i = 0; i < buf.length; i += step) {
      e0 += ch0[i] * ch0[i];
      e1 += ch1[i] * ch1[i];
    }
    const rms0 = Math.sqrt(e0);
    const rms1 = Math.sqrt(e1);
    const oneSided =
      (rms0 > 1e-5 && rms1 < rms0 * 0.08) ||
      (rms1 > 1e-5 && rms0 < rms1 * 0.08);

    if (!forceMono && !oneSided) return buf;

    const mono = ctx.createBuffer(1, buf.length, buf.sampleRate);
    const out = mono.getChannelData(0);
    if (oneSided) {
      const active = rms0 >= rms1 ? ch0 : ch1;
      out.set(active);
    } else {
      for (let i = 0; i < buf.length; i++) {
        out[i] = 0.5 * (ch0[i] + ch1[i]);
      }
    }
    return mono;
  }

  public async decodeFileToBuffer(
    file: File
  ): Promise<{ bufferId: string; buffer: AudioBuffer; peaks: number[]; detectedBpm: number }> {
    const ctx = this.ensureContext();
    if (ctx.state === 'suspended') {
      try {
        await ctx.resume();
      } catch {
        // decodeAudioData still works in most browsers even before gesture
      }
    }
    const arrayBuffer = await file.arrayBuffer();
    if (!arrayBuffer || arrayBuffer.byteLength === 0) {
      throw new Error('The selected audio file is empty.');
    }
    const rawDecoded = await ctx.decodeAudioData(arrayBuffer.slice(0));
    const decoded = this.normalizeMonoCenteredBuffer(ctx, rawDecoded, false);
    const bufferId = `buf-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    this.audioBuffers.set(bufferId, decoded);
    void saveAudioBufferToIdb(bufferId, decoded);
    const peaks = this.computePeaks(decoded, 120);
    const detectedBpm = detectAudioBpm(decoded);
    return { bufferId, buffer: decoded, peaks, detectedBpm };
  }

  public async decodeBlobToBuffer(
    blob: Blob,
    forceMonoCenter = true
  ): Promise<{ bufferId: string; buffer: AudioBuffer; peaks: number[] }> {
    const ctx = this.ensureContext();
    const arrayBuffer = await blob.arrayBuffer();
    const rawDecoded = await ctx.decodeAudioData(arrayBuffer);
    const decoded = this.normalizeMonoCenteredBuffer(ctx, rawDecoded, forceMonoCenter);
    const bufferId = `mic-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    this.audioBuffers.set(bufferId, decoded);
    void saveAudioBufferToIdb(bufferId, decoded);
    const peaks = this.computePeaks(decoded, 80);
    return { bufferId, buffer: decoded, peaks };
  }

  public registerBuffer(bufferId: string, buffer: AudioBuffer): number[] {
    this.audioBuffers.set(bufferId, buffer);
    void saveAudioBufferToIdb(bufferId, buffer);
    return this.computePeaks(buffer, 100);
  }

  public async hydrateBuffersFromStorage(bufferIds: string[]): Promise<number> {
    if (bufferIds.length === 0) return 0;
    const ctx = this.ensureContext();
    let restored = 0;
    for (const id of bufferIds) {
      if (!id || this.audioBuffers.has(id)) continue;
      const loaded = await loadAudioBufferFromIdb(ctx, id);
      if (loaded) {
        this.audioBuffers.set(id, loaded);
        restored++;
      }
    }
    return restored;
  }

  public createWarpedBuffer(
    sourceBufferId: string,
    pitchSemitones: number,
    timeStretchRatio: number
  ): { bufferId: string; buffer: AudioBuffer; peaks: number[] } | null {
    const src = this.audioBuffers.get(sourceBufferId);
    if (!src) return null;
    const ctx = this.ensureContext();
    const warped = renderPitchAndTimeBuffer(ctx, src, pitchSemitones, timeStretchRatio);
    const newId = `warp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const peaks = this.registerBuffer(newId, warped);
    return { bufferId: newId, buffer: warped, peaks };
  }

  public transcribeBufferToMidi(
    bufferId: string,
    bpm: number,
    globalKey: string,
    globalScale: ScaleName
  ): MidiNote[] {
    const buf = this.audioBuffers.get(bufferId);
    if (!buf) return [];
    return transcribeAudioBufferToMidi(buf, bpm, globalKey, globalScale, true);
  }

  public async splitBufferIntoStems(bufferId: string): Promise<{
    vocalsId: string;
    drumsId: string;
    bassId: string;
    instrumentsId: string;
    durationSeconds: number;
    peaks: { vocals: number[]; drums: number[]; bass: number[]; instruments: number[] };
  } | null> {
    const src = this.audioBuffers.get(bufferId);
    if (!src) return null;
    const ctx = this.ensureContext();
    const stems = await splitAudioBufferIntoFourDspStems(ctx, src);
    const ts = Date.now();
    const vocalsId = `stem-vox-${ts}`;
    const drumsId = `stem-drm-${ts}`;
    const bassId = `stem-bas-${ts}`;
    const instrumentsId = `stem-ins-${ts}`;
    return {
      vocalsId,
      drumsId,
      bassId,
      instrumentsId,
      durationSeconds: src.duration,
      peaks: {
        vocals: this.registerBuffer(vocalsId, stems.vocals),
        drums: this.registerBuffer(drumsId, stems.drums),
        bass: this.registerBuffer(bassId, stems.bass),
        instruments: this.registerBuffer(instrumentsId, stems.instruments),
      },
    };
  }

  public async splitBufferIntoSixStems(
    bufferId: string,
    demucsConfig?: { endpoint?: string; apiKey?: string }
  ): Promise<{
    vocalsId: string;
    drumsId: string;
    bassId: string;
    guitarId: string;
    pianoId: string;
    otherId: string;
    durationSeconds: number;
    engineLabel: string;
    peaks: {
      vocals: number[];
      drums: number[];
      bass: number[];
      guitar: number[];
      piano: number[];
      other: number[];
    };
  } | null> {
    const src = this.audioBuffers.get(bufferId);
    if (!src) return null;
    const ctx = this.ensureContext();
    const stems = await splitAudioBufferIntoSixNeuralStems(ctx, src, demucsConfig);
    const ts = Date.now();
    const vocalsId = `stem6-vox-${ts}`;
    const drumsId = `stem6-drm-${ts}`;
    const bassId = `stem6-bas-${ts}`;
    const guitarId = `stem6-gtr-${ts}`;
    const pianoId = `stem6-pno-${ts}`;
    const otherId = `stem6-oth-${ts}`;
    return {
      vocalsId,
      drumsId,
      bassId,
      guitarId,
      pianoId,
      otherId,
      durationSeconds: src.duration,
      engineLabel: stems.engineLabel,
      peaks: {
        vocals: this.registerBuffer(vocalsId, stems.vocals),
        drums: this.registerBuffer(drumsId, stems.drums),
        bass: this.registerBuffer(bassId, stems.bass),
        guitar: this.registerBuffer(guitarId, stems.guitar),
        piano: this.registerBuffer(pianoId, stems.piano),
        other: this.registerBuffer(otherId, stems.other),
      },
    };
  }

  public applyAutoTuneToBuffer(
    sourceBufferId: string,
    options: AutoTuneOptions
  ): {
    bufferId: string;
    buffer: AudioBuffer;
    peaks: number[];
    telemetry: PitchTelemetryPoint[];
    voicedFrameCount: number;
    avgCorrectionCents: number;
  } | null {
    const src = this.audioBuffers.get(sourceBufferId);
    if (!src) return null;
    const ctx = this.ensureContext();
    const res = renderAutoTunedVocalBuffer(ctx, src, options);
    const newId = `at-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const peaks = this.registerBuffer(newId, res.buffer);
    return {
      bufferId: newId,
      buffer: res.buffer,
      peaks,
      telemetry: res.telemetry,
      voicedFrameCount: res.voicedFrameCount,
      avgCorrectionCents: res.avgCorrectionCents,
    };
  }

  public async listAudioInputDevices(): Promise<{ deviceId: string; label: string }[]> {
    if (!navigator.mediaDevices?.enumerateDevices) return [];
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      return devices
        .filter((d) => d.kind === 'audioinput')
        .map((d, idx) => ({
          deviceId: d.deviceId,
          label: d.label || `Audio Input ${idx + 1}`,
        }));
    } catch {
      return [];
    }
  }

  public playBufferSlice(
    bufferId: string,
    startSec: number,
    endSec: number,
    pitchSemitones = 0,
    gainLevel = 0.9
  ) {
    const buf = this.audioBuffers.get(bufferId);
    if (!buf) return;
    const ctx = this.ensureContext();
    const src = ctx.createBufferSource();
    src.buffer = buf;
    if (pitchSemitones !== 0) {
      src.playbackRate.value = Math.pow(2, pitchSemitones / 12);
    }
    const g = ctx.createGain();
    const dur = Math.max(0.04, endSec - startSec);
    const now = ctx.currentTime;
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(gainLevel, now + 0.004);
    g.gain.setValueAtTime(gainLevel, now + Math.max(0.01, dur - 0.01));
    g.gain.linearRampToValueAtTime(0.0001, now + dur);
    src.connect(g);
    g.connect(this.masterGain!);
    src.start(now, Math.max(0, startSec), dur);
  }

  public computePeaks(buffer: AudioBuffer, bars = 80): number[] {
    const data = buffer.getChannelData(0);
    const step = Math.max(1, Math.floor(data.length / bars));
    const peaks: number[] = [];
    for (let i = 0; i < bars; i++) {
      let max = 0;
      const start = i * step;
      for (let j = 0; j < step && start + j < data.length; j++) {
        const val = Math.abs(data[start + j]);
        if (val > max) max = val;
      }
      peaks.push(Math.max(0.05, Math.min(1, max)));
    }
    return peaks;
  }

  public async renderProjectToBuffer(
    project: StudioProject,
    onlyTrackId?: string
  ): Promise<AudioBuffer> {
    const secPerBeat = 60 / project.bpm;
    let maxBeat = project.loopEnabled ? project.loopEndBeat : 16;
    for (const track of project.tracks) {
      for (const clip of track.clips) {
        maxBeat = Math.max(maxBeat, clip.startBeat + clip.durationBeats);
      }
    }
    const totalSeconds = Math.max(4, maxBeat * secPerBeat + 1.2);
    const sampleRate = project.sampleRate === 96000 ? 48000 : project.sampleRate; // safe browser offline rate
    const offline = new OfflineAudioContext(2, Math.ceil(totalSeconds * sampleRate), sampleRate);
    const masterFx = project.masterFx ?? DEFAULT_MASTER_FX;
    const masterGain = offline.createGain();
    masterGain.gain.value = project.masterVolume;

    const mLow = offline.createBiquadFilter();
    mLow.type = 'lowshelf';
    mLow.frequency.value = 110;
    mLow.gain.value = masterFx.lowDb;

    const mMid = offline.createBiquadFilter();
    mMid.type = 'peaking';
    mMid.frequency.value = 1400;
    mMid.gain.value = masterFx.midDb;

    const mHigh = offline.createBiquadFilter();
    mHigh.type = 'highshelf';
    mHigh.frequency.value = 7500;
    mHigh.gain.value = masterFx.highDb;

    const mComp = offline.createDynamicsCompressor();
    mComp.threshold.value = masterFx.compThreshold;
    mComp.ratio.value = 2.5;

    const mLimiter = offline.createDynamicsCompressor();
    mLimiter.threshold.value = masterFx.limiterCeilingDb;
    mLimiter.ratio.value = 16;

    masterGain.connect(mLow);
    mLow.connect(mMid);
    mMid.connect(mHigh);
    mHigh.connect(mComp);
    mComp.connect(mLimiter);
    mLimiter.connect(offline.destination);

    const anySolo = project.tracks.some((t) => t.solo);

    // Pre-scan kick hit times for offline sidechain ducking
    const kickHitTimes: number[] = [];
    for (const track of project.tracks) {
      if (track.mute || (anySolo && !track.solo)) continue;
      for (const clip of track.clips) {
        if (clip.kind === 'pattern' && clip.patternId) {
          const pattern = project.patterns.find((p) => p.id === clip.patternId);
          if (!pattern) continue;
          const totalSteps = Math.floor(clip.durationBeats * 4);
          const stepSec = secPerBeat / 4;
          const clipStartSec = clip.startBeat * secPerBeat;
          for (const lane of pattern.lanes) {
            if (lane.mute || lane.voice !== 'kick') continue;
            for (let s = 0; s < totalSteps; s++) {
              const step = lane.steps[s % lane.stepCount];
              if (!step?.active) continue;
              const swingOffset = s % 2 === 1 ? (lane.swing / 100) * stepSec * 0.5 : 0;
              kickHitTimes.push(clipStartSec + s * stepSec + swingOffset);
            }
          }
        }
      }
    }

    const busChains = new Map<string, AudioNode>();
    for (const track of project.tracks) {
      if (track.type !== 'bus') continue;
      if (onlyTrackId && track.id !== onlyTrackId) continue;
      if (!onlyTrackId && (track.mute || (anySolo && !track.solo))) continue;
      busChains.set(track.id, this.createTrackChain(offline, masterGain, track, kickHitTimes));
    }

    for (const track of project.tracks) {
      if (onlyTrackId && track.id !== onlyTrackId) continue;
      if (!onlyTrackId && (track.mute || (anySolo && !track.solo))) continue;

      const destNode =
        track.type !== 'bus' &&
        track.outputBusId &&
        track.outputBusId !== 'master' &&
        busChains.has(track.outputBusId)
          ? busChains.get(track.outputBusId)!
          : masterGain;

      let trackNode =
        track.type === 'bus' && busChains.has(track.id)
          ? busChains.get(track.id)!
          : this.createTrackChain(offline, destNode, track, kickHitTimes);
      const volPts = (track.automation ?? [])
        .filter((p) => p.param === 'volume')
        .sort((a, b) => a.beat - b.beat);
      if (volPts.length > 0) {
        const autoGain = offline.createGain();
        autoGain.gain.setValueAtTime(volPts[0].value * 1.2, 0);
        for (const pt of volPts) {
          autoGain.gain.linearRampToValueAtTime(pt.value * 1.2, Math.max(0, pt.beat * secPerBeat));
        }
        autoGain.connect(trackNode);
        trackNode = autoGain;
      }

      for (const clip of track.clips) {
        const clipStartSec = clip.startBeat * secPerBeat;
        if (clip.kind === 'midi' && clip.notes) {
          for (const note of clip.notes) {
            const noteTime = clipStartSec + note.startBeat * secPerBeat;
            const noteDur = Math.max(0.05, note.durationBeats * secPerBeat);
            this.playInstrumentNote(
              offline,
              trackNode,
              track.instrument,
              note.pitch,
              note.velocity,
              noteTime,
              noteDur,
              track.synthParams,
              track.bass808Params,
              track.sampleBufferId
            );
          }
        } else if (clip.kind === 'pattern' && clip.patternId) {
          const pattern: BeatPattern | undefined = project.patterns.find((p) => p.id === clip.patternId);
          if (!pattern) continue;
          const totalSteps = Math.floor(clip.durationBeats * 4); // 16th notes per beat = 4
          const stepSec = secPerBeat / 4;
          const anyLaneSolo = pattern.lanes.some((l) => l.solo);
          for (let s = 0; s < totalSteps; s++) {
            for (const lane of pattern.lanes) {
              if (lane.mute || (anyLaneSolo && !lane.solo)) continue;
              const laneStepIdx = s % lane.stepCount;
              const step = lane.steps[laneStepIdx];
              if (!step?.active) continue;
              const swingOffset = s % 2 === 1 ? (lane.swing / 100) * stepSec * 0.5 : 0;
              const hitTime = clipStartSec + s * stepSec + swingOffset;
              this.playDrumHit(
                offline,
                trackNode,
                pattern.kitId,
                lane.voice,
                hitTime,
                step.velocity * lane.volume,
                step.pitchOffset,
                step.length
              );
            }
          }
        } else if (clip.kind === 'audio' && clip.audio) {
          const fades = this.getEffectiveClipFades(track, clip);
          this.scheduleAudioClip(
            offline,
            trackNode,
            clip.audio.bufferId,
            clipStartSec,
            clip.audio.trimStartSeconds,
            clip.durationBeats * secPerBeat,
            fades.fadeInBeats * secPerBeat,
            fades.fadeOutBeats * secPerBeat,
            clip.audio.gain,
            clip.audio.pitchSemitones ?? 0
          );
        }
      }
    }

    return await offline.startRendering();
  }

  public async exportProjectToWav(project: StudioProject, onlyTrackId?: string): Promise<Blob> {
    const rendered = await this.renderProjectToBuffer(project, onlyTrackId);
    return audioBufferToWavBlob(rendered, project.bitDepth);
  }

  public async exportProjectToMp3(project: StudioProject, onlyTrackId?: string): Promise<Blob> {
    const rendered = await this.renderProjectToBuffer(project, onlyTrackId);
    return audioBufferToMp3Blob(rendered, 320);
  }

  public async startMicMonitor(deviceId?: string): Promise<void> {
    const ctx = this.ensureContext();
    if (ctx.state === 'suspended') await ctx.resume();
    if (this.micStream && this.micAnalyser) return;
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('Microphone capture not supported in this browser.');
    }
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
      },
    });
    this.micStream = stream;
    this.micSource = ctx.createMediaStreamSource(stream);
    this.micAnalyser = ctx.createAnalyser();
    this.micAnalyser.fftSize = 2048;
    this.micTimeData = new Float32Array(new ArrayBuffer(this.micAnalyser.fftSize * 4));
    this.micSource.connect(this.micAnalyser);
  }

  public async startLiveInputMonitor(
    stream: MediaStream,
    track: Track,
    gainValue = 0.85,
    globalKey = 'C',
    globalScale: ScaleName = 'Minor',
    inputChannels: 1 | 2 = 1
  ): Promise<void> {
    this.stopLiveInputMonitor();
    const ctx = this.ensureContext();
    if (!this.masterGain) return;
    try {
      this.liveMonitorSource = ctx.createMediaStreamSource(stream);
      this.liveMonitorGain = ctx.createGain();
      if (inputChannels === 1) {
        // Collapse 2-ch USB interface Left-only mic into centered Mono so both headphone ears hear it equally
        this.liveMonitorGain.channelCountMode = 'explicit';
        this.liveMonitorGain.channelCount = 1;
        this.liveMonitorGain.channelInterpretation = 'speakers';
        this.liveMonitorGain.gain.value = Math.min(1.8, gainValue * 1.35);
      } else {
        this.liveMonitorGain.gain.value = gainValue;
      }
      const busNode = this.getOrUpdateLiveTrackBus(track);

      const tuneStrength = (track.fx?.autoTuneStrength ?? 0) / 100;
      if (tuneStrength > 0.02 && typeof AudioWorkletNode !== 'undefined' && ctx.audioWorklet) {
        try {
          if (!this.autoTuneWorkletLoaded) {
            const blob = new Blob([AUTOTUNE_WORKLET_SOURCE], { type: 'application/javascript' });
            const url = URL.createObjectURL(blob);
            await ctx.audioWorklet.addModule(url);
            URL.revokeObjectURL(url);
            this.autoTuneWorkletLoaded = true;
          }
          const worklet = new AudioWorkletNode(ctx, 'prodbooth-autotune');
          const strengthParam = worklet.parameters.get('strength');
          const retuneParam = worklet.parameters.get('retuneMs');
          if (strengthParam) strengthParam.value = tuneStrength;
          if (retuneParam) retuneParam.value = track.fx?.retuneSpeedMs ?? 15;
          worklet.port.postMessage({
            rootIdx: Math.max(0, NOTE_NAMES.indexOf(globalKey)),
            intervals: SCALES[globalScale] ?? SCALES.Minor,
          });
          this.liveAutoTuneNode = worklet;
          this.liveMonitorSource.connect(this.liveMonitorGain);
          this.liveMonitorGain.connect(worklet);
          worklet.connect(busNode);
          return;
        } catch {
          // Fallback to direct FX monitoring if worklet unavailable
        }
      }

      this.liveMonitorSource.connect(this.liveMonitorGain);
      this.liveMonitorGain.connect(busNode);
    } catch {
      // ignore monitor setup errors
    }
  }

  public stopLiveInputMonitor(): void {
    try {
      this.liveMonitorSource?.disconnect();
      this.liveMonitorGain?.disconnect();
      this.liveAutoTuneNode?.disconnect();
    } catch {
      // ignore cleanup
    }
    this.liveMonitorSource = null;
    this.liveMonitorGain = null;
    this.liveAutoTuneNode = null;
  }

  public async measureAcousticLoopbackMs(rawMicInput = true): Promise<number> {
    const ctx = this.ensureContext();
    if (ctx.state === 'suspended') await ctx.resume();
    if (!navigator.mediaDevices?.getUserMedia) {
      return this.getHardwareLatencyMs() + 50;
    }
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: !rawMicInput,
        noiseSuppression: !rawMicInput,
        autoGainControl: !rawMicInput,
      },
    });
    try {
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      source.connect(analyser);
      const buf = new Float32Array(analyser.fftSize);

      // Measure ambient noise floor first
      let noisePeak = 0;
      for (let i = 0; i < 4; i++) {
        await new Promise((r) => setTimeout(r, 25));
        analyser.getFloatTimeDomainData(buf);
        for (let s = 0; s < buf.length; s++) {
          const a = Math.abs(buf[s]);
          if (a > noisePeak) noisePeak = a;
        }
      }
      const threshold = Math.max(0.03, noisePeak * 2.4);

      // Emit a short, sharp calibration impulse
      const pingTime = ctx.currentTime + 0.04;
      const pingPerfMs = performance.now() + 40;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(1760, pingTime);
      gain.gain.setValueAtTime(0.45, pingTime);
      gain.gain.exponentialRampToValueAtTime(0.001, pingTime + 0.03);
      osc.connect(gain);
      gain.connect(this.masterGain!);
      osc.start(pingTime);
      osc.stop(pingTime + 0.035);

      const detectedMs = await new Promise<number | null>((resolve) => {
        const deadline = pingPerfMs + 420;
        const poll = () => {
          const now = performance.now();
          if (now > pingPerfMs + 8) {
            analyser.getFloatTimeDomainData(buf);
            let peak = 0;
            for (let s = 0; s < buf.length; s++) {
              const a = Math.abs(buf[s]);
              if (a > peak) peak = a;
            }
            if (peak >= threshold) {
              resolve(Math.round(now - pingPerfMs));
              return;
            }
          }
          if (now >= deadline) {
            resolve(null);
            return;
          }
          requestAnimationFrame(poll);
        };
        requestAnimationFrame(poll);
      });

      source.disconnect();
      if (detectedMs !== null && detectedMs >= 10 && detectedMs <= 400) {
        return detectedMs;
      }
      return this.getHardwareLatencyMs() + 50;
    } finally {
      stream.getTracks().forEach((t) => t.stop());
    }
  }

  public stopMicMonitor(): void {
    try {
      this.micSource?.disconnect();
      this.micStream?.getTracks().forEach((t) => t.stop());
    } catch {
      // ignore cleanup errors
    }
    this.micSource = null;
    this.micStream = null;
    this.micAnalyser = null;
    this.micTimeData = null;
  }

  public getMicTunerReading(): MicTunerReading {
    if (!this.micAnalyser || !this.micTimeData || !this.ctx) {
      return { active: false, db: -60, hz: null, noteName: '--', cents: 0 };
    }
    this.micAnalyser.getFloatTimeDomainData(this.micTimeData);
    const buf = this.micTimeData;
    const len = buf.length;
    let rms = 0;
    for (let i = 0; i < len; i++) rms += buf[i] * buf[i];
    rms = Math.sqrt(rms / len);
    const db = Math.max(-60, Math.min(0, 20 * Math.log10(Math.max(1e-5, rms))));

    if (rms < 0.012) {
      return { active: true, db, hz: null, noteName: '--', cents: 0 };
    }

    // Autocorrelation pitch estimation (75 Hz - 950 Hz vocal range)
    const sr = this.ctx.sampleRate;
    const minLag = Math.floor(sr / 950);
    const maxLag = Math.floor(sr / 75);
    let bestLag = -1;
    let bestCorr = 0;

    for (let lag = minLag; lag <= maxLag; lag++) {
      let sum = 0;
      for (let i = 0; i < len - lag; i++) {
        sum += buf[i] * buf[i + lag];
      }
      if (sum > bestCorr) {
        bestCorr = sum;
        bestLag = lag;
      }
    }

    if (bestLag <= 0 || bestCorr < 0.01) {
      return { active: true, db, hz: null, noteName: '--', cents: 0 };
    }

    const hz = sr / bestLag;
    const midiFloat = 69 + 12 * Math.log2(hz / 440);
    const nearestMidi = Math.round(midiFloat);
    const cents = Math.round((midiFloat - nearestMidi) * 100);
    const note = TUNER_NOTE_NAMES[((nearestMidi % 12) + 12) % 12];
    const octave = Math.floor(nearestMidi / 12) - 1;

    return {
      active: true,
      db,
      hz: Math.round(hz * 10) / 10,
      noteName: `${note}${octave}`,
      cents,
    };
  }
}

function audioBufferToWavBlob(buffer: AudioBuffer, bitDepth: BitDepth = 16): Blob {
  const numOfChan = buffer.numberOfChannels;
  const bytesPerSample = bitDepth === 32 ? 4 : bitDepth === 24 ? 3 : 2;
  const formatCode = bitDepth === 32 ? 3 : 1; // 3 = IEEE float32, 1 = PCM
  const dataBytes = buffer.length * numOfChan * bytesPerSample;
  const length = dataBytes + 44;
  const out = new ArrayBuffer(length);
  const view = new DataView(out);
  const channels: Float32Array[] = [];
  let pos = 0;

  const setUint16 = (data: number) => {
    view.setUint16(pos, data, true);
    pos += 2;
  };
  const setUint32 = (data: number) => {
    view.setUint32(pos, data, true);
    pos += 4;
  };

  setUint32(0x46464952); // "RIFF"
  setUint32(length - 8);
  setUint32(0x45564157); // "WAVE"
  setUint32(0x20746d66); // "fmt "
  setUint32(16);
  setUint16(formatCode);
  setUint16(numOfChan);
  setUint32(buffer.sampleRate);
  setUint32(buffer.sampleRate * bytesPerSample * numOfChan);
  setUint16(numOfChan * bytesPerSample);
  setUint16(bitDepth);
  setUint32(0x61746164); // "data"
  setUint32(dataBytes);

  for (let i = 0; i < numOfChan; i++) {
    channels.push(buffer.getChannelData(i));
  }

  for (let offset = 0; offset < buffer.length; offset++) {
    for (let i = 0; i < numOfChan; i++) {
      const clamped = Math.max(-1, Math.min(1, channels[i][offset]));
      if (bitDepth === 32) {
        view.setFloat32(pos, clamped, true);
        pos += 4;
      } else if (bitDepth === 24) {
        const val = Math.round(clamped < 0 ? clamped * 0x800000 : clamped * 0x7fffff);
        view.setUint8(pos, val & 0xff);
        view.setUint8(pos + 1, (val >> 8) & 0xff);
        view.setUint8(pos + 2, (val >> 16) & 0xff);
        pos += 3;
      } else {
        const val = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
        view.setInt16(pos, val, true);
        pos += 2;
      }
    }
  }

  return new Blob([out], { type: 'audio/wav' });
}

export const audioEngine = new FreeTrackAudioEngine();
