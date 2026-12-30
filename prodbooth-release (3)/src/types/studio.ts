export type TrackType = 'audio' | 'midi' | 'instrument' | 'bus' | 'master';

export type InstrumentType =
  | 'synth'
  | '808'
  | 'epiano'
  | 'piano'
  | 'organ'
  | 'bass'
  | 'guitar'
  | 'strings'
  | 'brass'
  | 'pad'
  | 'lofi'
  | 'sampler'
  | 'drums';

export type SnapResolution = 'bar' | 'beat' | '1/8' | '1/16' | '1/32';
export type TimeSignature = '4/4' | '3/4' | '6/8' | '7/8';
export type SampleRate = 44100 | 48000 | 96000;
export type BitDepth = 16 | 24 | 32;

export type ScaleName =
  | 'Major'
  | 'Minor'
  | 'Dorian'
  | 'Phrygian'
  | 'Lydian'
  | 'Mixolydian'
  | 'Minor Pentatonic'
  | 'Major Pentatonic'
  | 'Blues'
  | 'Harmonic Minor';

export type DrumVoice =
  | 'kick'
  | 'snare'
  | 'hihat_closed'
  | 'hihat_open'
  | 'clap'
  | 'perc'
  | 'tom'
  | 'crash';

export interface SynthParams {
  osc1Wave: OscillatorType;
  osc2Wave: OscillatorType;
  osc2Detune: number;
  oscMix: number;
  filterCutoff: number;
  filterRes: number;
  attack: number;
  decay: number;
  sustain: number;
  release: number;
  lfoRate: number;
  lfoDepth: number;
  lofiCrackle: number;
  lofiWarble: number;
}

export interface Bass808Params {
  pitchEnvAmount: number;
  pitchEnvDecay: number;
  distortion: number;
  decay: number;
  tune: number;
  subGain: number;
}

export interface TrackFXParams {
  hpfHz?: number; // 20..300 Hz mud-cut filter
  eqLowDb: number; // -12..12
  eqMidDb: number; // -12..12
  eqHighDb: number; // -12..12
  compThreshold: number; // -40..0 dB
  compRatio: number; // 1..12
  drive: number; // 0..100
  bitcrush?: number; // 0..100
  chorusMix?: number; // 0..0.8
  phaserMix?: number; // 0..0.8
  delayMix: number; // 0..0.7
  delayTimeMs: number; // 80..650
  delayFeedback: number; // 0..0.75
  reverbMix: number; // 0..0.8
  reverbDecay: number; // 0.4..4.0 s
  vocalPreset: 'none' | 'pop_crisp' | 'trap_bright' | 'warm_rnb' | 'broadcast' | 'lofi_tel';
  autoTuneStrength: number; // 0..100
  retuneSpeedMs?: number; // 0..100 ms (0 = hard T-Pain/Travis, 80 = natural)
  autoTuneHumanize?: number; // 0..100 % vibrato/expression preservation
  formantShift?: number; // -12..12 semitones
  deEsser: number; // 0..100
  noiseGateDb: number; // -70..-10
  vocalDoubler: number; // 0..100
  sidechainDuck?: number; // 0..100 % kick pump
  proChainId?: string;
}

export interface ExclusiveProChain {
  id: string;
  name: string;
  badge: string;
  category: 'Vocal Chain' | 'Mixing FX' | 'Mastering';
  priceUsd: number;
  description: string;
  fxPatch: Partial<TrackFXParams>;
}

export interface SocialLinks {
  tiktok: string;
  instagram: string;
  youtube: string;
  spotify: string;
  appleMusic: string;
  soundcloud: string;
  xTwitter: string;
  website: string;
}

export interface SocialPostItem {
  id: string;
  creator: string;
  handle: string;
  avatarColor: string;
  verified: boolean;
  title: string;
  caption: string;
  genre: string;
  bpm: number;
  musicalKey: string;
  likes: number;
  giftsValueUsd: number;
  plays: number;
  forks: number;
  forSale: boolean;
  leasePriceUsd: number;
  exclusivePriceUsd: number;
  challengeTag?: string;
  promoted?: boolean;
  socialLinks: Partial<SocialLinks>;
  comments: { id: string; user: string; text: string }[];
  loop: LoopItem;
  audioBufferId?: string | null;
}

export interface MasterFXParams {
  preset: 'clean' | 'streaming' | 'warm_tape' | 'club_punch' | 'lofi_cassette';
  lowDb: number;
  midDb: number;
  highDb: number;
  compThreshold: number;
  limiterCeilingDb: number;
  stereoWidth: number; // 0.5..1.5
}

export interface MidiNote {
  id: string;
  pitch: number;
  startBeat: number;
  durationBeats: number;
  velocity: number;
}

export type MidiCCType = 'cutoff' | 'vibrato' | 'expression';

export interface MidiCCPoint {
  id: string;
  ccType: MidiCCType;
  beat: number;
  value: number;
}

export interface PitchTelemetryPoint {
  timeSec: number;
  detectedMidi: number;
  targetMidi: number;
  correctedMidi: number;
  voiced: boolean;
}

export interface VocalNoteOverride {
  id: string;
  startSec: number;
  endSec: number;
  semitoneOffset: number;
}

export interface AudioClipData {
  bufferId: string;
  rawBufferId?: string; // original un-tuned vocal buffer for non-destructive re-tuning/bypass
  durationSeconds: number;
  trimStartSeconds: number;
  waveformPeaks: number[];
  gain: number;
  pitchSemitones?: number;
  reversed?: boolean;
  detectedBpm?: number;
  preservePitch?: boolean;
  autoTuneTelemetry?: PitchTelemetryPoint[];
  noteOverrides?: VocalNoteOverride[];
}

export interface AudioTake {
  id: string;
  name: string;
  audio: AudioClipData;
  recordedAt: string;
}

export interface Clip {
  id: string;
  trackId: string;
  name: string;
  startBeat: number;
  durationBeats: number;
  color: string;
  kind: 'midi' | 'audio' | 'pattern';
  notes?: MidiNote[];
  ccPoints?: MidiCCPoint[];
  audio?: AudioClipData;
  takes?: AudioTake[];
  activeTakeId?: string;
  patternId?: string;
  fadeInBeats: number;
  fadeOutBeats: number;
}

export interface SequencerStep {
  active: boolean;
  velocity: number;
  pitchOffset: number;
  length: number;
  probability: number;
}

export interface SequencerLane {
  id: string;
  name: string;
  voice: DrumVoice;
  stepCount: 8 | 12 | 16 | 24 | 32;
  swing: number;
  mute: boolean;
  solo: boolean;
  volume: number;
  steps: SequencerStep[];
}

export interface BeatPattern {
  id: string;
  name: string;
  kitId: string;
  stepResolution: 16 | 32;
  lanes: SequencerLane[];
}

export type TrackAutomationParam = 'volume' | 'pan' | 'filter' | 'reverb';

export interface TrackAutomationPoint {
  id: string;
  param: TrackAutomationParam;
  beat: number;
  value: number; // normalized 0..1 (volume: 0..1.2, pan: 0..1->-1..+1, filter: 0..1->200..18kHz, reverb: 0..1->0..0.8)
}

export interface Track {
  id: string;
  name: string;
  type: TrackType;
  color: string;
  volume: number;
  pan: number;
  mute: boolean;
  solo: boolean;
  armed: boolean;
  instrument: InstrumentType;
  synthParams: SynthParams;
  bass808Params: Bass808Params;
  fx?: TrackFXParams;
  automation?: TrackAutomationPoint[];
  outputBusId?: string; // 'master' (default) or another track.id where type === 'bus'
  busSendLevel?: number; // 0..1 aux send into selected bus
  sampleName?: string;
  sampleBufferId?: string;
  clips: Clip[];
}

export interface SampleSlice {
  id: string;
  index: number;
  label: string;
  startSec: number;
  endSec: number;
  midiNote: number;
  keyHint: string;
  color: string;
}

export type MidiLearnParam = 'volume' | 'pan' | 'filter' | 'reverb' | 'drive';

export interface MidiMapping {
  id: string;
  cc: number;
  trackId: string;
  param: MidiLearnParam;
}

export interface TempoPoint {
  id: string;
  beat: number;
  bpm: number;
}

export interface ArpeggiatorSettings {
  enabled: boolean;
  rate: '1/4' | '1/8' | '1/16' | '1/32';
  pattern: 'up' | 'down' | 'up-down' | 'random';
  octaves: 1 | 2 | 3;
}

export interface PadAssignment {
  id: number;
  label: string;
  voice: DrumVoice;
  midiNote: number;
  color: string;
  keyHint: string;
}

export interface LoopItem {
  id: string;
  title: string;
  genre: string;
  category: 'Drums' | 'Bass & 808' | 'Keys & Chords' | 'Synth & Lead' | 'Lo-Fi' | 'Guitar & Acoustic';
  bpm: number;
  musicalKey: string;
  bars: number;
  instrument: InstrumentType;
  kitId?: string;
  notes?: Omit<MidiNote, 'id'>[];
  drumSteps?: { voice: DrumVoice; steps: number[] }[];
  tags: string[];
}

export interface TrackComment {
  id: string;
  author: string;
  beat: number;
  text: string;
  createdAt: string;
}

export type MetronomeSound = 'classic' | 'woodblock' | 'hihat' | 'cowbell' | 'soft';
export type MetronomeSubdivision = '1/4' | '1/8' | '1/16';

export interface MetronomeSettings {
  sound: MetronomeSound;
  volume: number; // 0..1.5
  subdivision: MetronomeSubdivision;
  countInBars: 0 | 1 | 2;
  mode: 'always' | 'record_only';
  accentDownbeat: boolean;
}

export interface RecordingSyncSettings {
  latencyCompMs: number; // -100..+400
  autoHardwareSync: boolean;
  rawMicInput: boolean;
  liveInputMonitor: boolean;
  inputDeviceId?: string;
  inputChannels?: 1 | 2;
  inputGain?: number;
  punchInEnabled?: boolean;
  punchInBeat?: number;
  punchOutBeat?: number;
}

export interface StudioProject {
  id: string;
  name: string;
  bpm: number;
  timeSignature: TimeSignature;
  globalKey: string;
  globalScale: ScaleName;
  scaleLock: boolean;
  sampleRate: SampleRate;
  bitDepth: BitDepth;
  snapResolution: SnapResolution;
  loopEnabled: boolean;
  loopStartBeat: number;
  loopEndBeat: number;
  metronomeEnabled: boolean;
  metronome?: MetronomeSettings;
  recordingSync?: RecordingSyncSettings;
  masterVolume: number;
  masterFx?: MasterFXParams;
  tracks: Track[];
  patterns: BeatPattern[];
  activePatternId: string;
  patternChain: string[];
  tempoAutomation: TempoPoint[];
  arpeggiator: ArpeggiatorSettings;
  midiMappings?: MidiMapping[];
  comments?: TrackComment[];
}
