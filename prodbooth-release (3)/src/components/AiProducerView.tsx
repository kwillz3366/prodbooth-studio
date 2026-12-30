import React, { useState } from 'react';
import {
  Bot,
  CheckCircle2,
  Crown,
  Mic,
  Play,
  Sliders,
  Sparkles,
  Square,
  Wand2,
} from 'lucide-react';
import {
  createLane,
  DEFAULT_808_PARAMS,
  DEFAULT_MASTER_FX,
  DEFAULT_SYNTH_PARAMS,
  DEFAULT_TRACK_FX,
  MASTERING_PRESETS,
  NOTE_NAMES,
  TRACK_COLORS,
} from '../data/presets';
import { BeatPattern, MidiNote, StudioProject, Track } from '../types/studio';

interface AiProducerViewProps {
  project: StudioProject;
  isProSubscriber: boolean;
  isPlaying: boolean;
  isRecording: boolean;
  onToggleProSubscription: () => void;
  onTogglePlay: () => void;
  onRecordVocalBooth: () => void;
  onApplyAiProduction: (
    tracks: Track[],
    pattern: BeatPattern,
    bpm: number,
    globalKey: string,
    masterPreset: keyof typeof MASTERING_PRESETS,
    summary: string
  ) => void;
  onAutoMixExistingProject: (directionNote: string) => void;
  onOpenFullDaw: () => void;
  onNotify: (msg: string) => void;
}

const DIRECTION_PRESETS = [
  {
    label: 'Dark Melodic Trap',
    prompt:
      'Dark moody Travis Scott / Metro style trap beat, heavy distorted 808s, atmospheric pad, crisp hard Auto-Tune vocal chain, and loud club master',
  },
  {
    label: 'Warm Neo-Soul R&B',
    prompt:
      'Warm intimate SZA / Frank Ocean R&B vibe, dusty electric piano Rhodes chords, pocket boom-bap swing drums, silky airy vocal reverb, warm analog tape master',
  },
  {
    label: 'Summer Afrobeats Anthem',
    prompt:
      'Upbeat Lagos Afrobeats dance anthem, infectious log drum percussion, bright plucked guitar chords, wide stereo chorus hook, streaming -14 LUFS punchy master',
  },
  {
    label: 'High-Energy Club House',
    prompt:
      'Four-on-the-floor Berlin warehouse house groove, sidechain-pumped synth chords, driving bassline, bright crisp hi-hats, loud club master',
  },
  {
    label: 'Chill Lo-Fi Study Beat',
    prompt:
      'Nostalgic rainy window lo-fi chillhop, vinyl crackle keys, mellow swung boom-bap drums, relaxed warm cassette master',
  },
];

export const AiProducerView: React.FC<AiProducerViewProps> = ({
  project,
  isProSubscriber,
  isPlaying,
  isRecording,
  onToggleProSubscription,
  onTogglePlay,
  onRecordVocalBooth,
  onApplyAiProduction,
  onAutoMixExistingProject,
  onOpenFullDaw,
  onNotify,
}) => {
  const [prompt, setPrompt] = useState(DIRECTION_PRESETS[0].prompt);
  const [mixDirection, setMixDirection] = useState('Make vocals sit crisp on top, punchy drums, tight 808 low-end, loud streaming master');
  const [freeTrialUsed, setFreeTrialUsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('droplab_ai_producer_trial_used') === '1';
    } catch {
      return false;
    }
  });
  const [lastAiReport, setLastAiReport] = useState<string[]>([
    'Describe any genre, artist vibe, tempo, or mix direction — I will compose, arrange, EQ, compress, sidechain, and master it hands-off.',
  ]);
  const [isThinking, setIsThinking] = useState(false);

  const vocalTrack = project.tracks.find(
    (t) => t.type === 'audio' || t.name.toLowerCase().includes('vox') || t.name.toLowerCase().includes('vocal')
  );
  const vocalTakeCount = vocalTrack?.clips.length ?? 0;

  const checkProAccess = (): boolean => {
    if (isProSubscriber) return true;
    if (!freeTrialUsed) {
      setFreeTrialUsed(true);
      try {
        localStorage.setItem('droplab_ai_producer_trial_used', '1');
      } catch {
        // ignore
      }
      onNotify('Using your 1 complimentary AI Producer demo! Subscribe to Pro ($9.99/mo) for unlimited runs.');
      return true;
    }
    onNotify('AI Producer is a Pro Exclusive feature — Activate Pro Pass ($9.99/mo) to continue!');
    return false;
  };

  const runPromptProducer = () => {
    if (!checkProAccess()) return;
    setIsThinking(true);
    window.setTimeout(() => {
      const p = prompt.toLowerCase();
      const ts = Date.now();

      const isAfro = p.includes('afro') || p.includes('lagos') || p.includes('amapiano');
      const isHouse = p.includes('house') || p.includes('club') || p.includes('edm') || p.includes('techno');
      const isLofi = p.includes('lofi') || p.includes('lo-fi') || p.includes('chill') || p.includes('study');
      const isRnb = p.includes('r&b') || p.includes('rnb') || p.includes('neo-soul') || p.includes('sza') || p.includes('frank');

      const bpm = isAfro ? 108 : isHouse ? 126 : isLofi ? 84 : isRnb ? 92 : 138;
      const kitId = isAfro ? 'afrobeats' : isHouse ? 'house' : isLofi ? 'lofi' : isRnb ? 'rnb' : 'trap';
      const chordInst = isAfro ? 'guitar' : isLofi ? 'lofi' : isRnb ? 'epiano' : isHouse ? 'epiano' : 'pad';
      const bassInst = isHouse || isAfro || isLofi ? 'bass' : '808';
      const masterPreset: keyof typeof MASTERING_PRESETS = isLofi
        ? 'lofi_cassette'
        : isRnb
        ? 'warm_tape'
        : isHouse || !isAfro
        ? 'club_punch'
        : 'streaming';

      const globalKey = isAfro ? 'F' : isRnb ? 'D' : 'C';
      const rootMidi = 48 + Math.max(0, NOTE_NAMES.indexOf(globalKey));

      const kickSteps = isHouse
        ? [0, 4, 8, 12]
        : isAfro
        ? [0, 3, 6, 8, 11, 14]
        : isLofi || isRnb
        ? [0, 2, 7, 10]
        : [0, 3, 6, 10, 14];
      const snareSteps = isAfro ? [4, 10, 12] : [4, 12];
      const hatSteps = isHouse ? [2, 6, 10, 14] : isLofi ? [0, 2, 4, 6, 8, 10, 12, 14] : [0, 1, 2, 4, 6, 7, 8, 9, 10, 12, 14, 15];

      const patId = `pat-aiprod-${ts}`;
      const newPattern: BeatPattern = {
        id: patId,
        name: `AI Producer (${kitId.toUpperCase()})`,
        kitId,
        stepResolution: 16,
        lanes: [
          createLane(`aip-k-${ts}`, 'Kick', 'kick', kickSteps),
          createLane(`aip-s-${ts}`, 'Snare / Clap', isAfro || isHouse ? 'clap' : 'snare', snareSteps),
          createLane(`aip-h-${ts}`, 'Hi-Hat', 'hihat_closed', hatSteps),
          createLane(`aip-p-${ts}`, 'Perc', 'perc', [2, 7, 11, 13]),
        ],
      };

      const chordOffsets = [0, 5, 8, 7];
      const chordNotes: MidiNote[] = [];
      const bassNotes: MidiNote[] = [];
      for (let bar = 0; bar < 4; bar++) {
        const r = rootMidi + chordOffsets[bar];
        const b = bar * 4;
        [r + 12, r + 15, r + 19, r + 22].forEach((pitch, i) => {
          chordNotes.push({
            id: `aip-cn-${ts}-${bar}-${i}`,
            pitch,
            startBeat: b,
            durationBeats: isAfro ? 1.5 : 3.5,
            velocity: 82,
          });
        });
        bassNotes.push(
          { id: `aip-bn-${ts}-${bar}-1`, pitch: r - 12, startBeat: b, durationBeats: 1.5, velocity: 116 },
          { id: `aip-bn-${ts}-${bar}-2`, pitch: r - 12, startBeat: b + 2.5, durationBeats: 1.25, velocity: 108 }
        );
      }

      const heavy808 = p.includes('heavy') || p.includes('distort') || p.includes('808');
      const wideStereo = p.includes('wide') || p.includes('chorus') || p.includes('atmospheric');
      const hardTune = p.includes('auto-tune') || p.includes('autotune') || p.includes('travis') || p.includes('crisp');

      const drumTrack: Track = {
        id: `trk-aip-d-${ts}`,
        name: `AI Drums (${kitId})`,
        type: 'instrument',
        color: TRACK_COLORS[0],
        volume: 0.92,
        pan: 0,
        mute: false,
        solo: false,
        armed: false,
        instrument: 'drums',
        synthParams: { ...DEFAULT_SYNTH_PARAMS },
        bass808Params: { ...DEFAULT_808_PARAMS },
        fx: { ...DEFAULT_TRACK_FX, hpfHz: 25, eqLowDb: 2, eqHighDb: 2.5, compThreshold: -15, compRatio: 4, drive: 12 },
        clips: [
          {
            id: `c-aip-d-${ts}`,
            trackId: `trk-aip-d-${ts}`,
            name: `${kitId.toUpperCase()} Pocket`,
            startBeat: 0,
            durationBeats: 16,
            color: TRACK_COLORS[0],
            kind: 'pattern',
            patternId: patId,
            fadeInBeats: 0,
            fadeOutBeats: 0,
          },
        ],
      };

      const bassTrack: Track = {
        id: `trk-aip-b-${ts}`,
        name: bassInst === '808' ? 'AI 808 Sub (Mixed)' : 'AI Bassline (Mixed)',
        type: 'instrument',
        color: TRACK_COLORS[4],
        volume: 0.84,
        pan: 0,
        mute: false,
        solo: false,
        armed: false,
        instrument: bassInst,
        synthParams: { ...DEFAULT_SYNTH_PARAMS },
        bass808Params: { ...DEFAULT_808_PARAMS, distortion: heavy808 ? 42 : 18 },
        fx: {
          ...DEFAULT_TRACK_FX,
          hpfHz: 25,
          eqLowDb: heavy808 ? 4 : 2,
          eqHighDb: -2,
          drive: heavy808 ? 35 : 10,
          sidechainDuck: isHouse ? 75 : 35,
        },
        clips: [
          {
            id: `c-aip-b-${ts}`,
            trackId: `trk-aip-b-${ts}`,
            name: 'AI Bass Groove',
            startBeat: 0,
            durationBeats: 16,
            color: TRACK_COLORS[4],
            kind: 'midi',
            notes: bassNotes,
            fadeInBeats: 0,
            fadeOutBeats: 0,
          },
        ],
      };

      const keysTrack: Track = {
        id: `trk-aip-k-${ts}`,
        name: `AI ${chordInst.toUpperCase()} Chords`,
        type: 'instrument',
        color: TRACK_COLORS[1],
        volume: 0.65,
        pan: -0.15,
        mute: false,
        solo: false,
        armed: false,
        instrument: chordInst,
        synthParams: { ...DEFAULT_SYNTH_PARAMS },
        bass808Params: { ...DEFAULT_808_PARAMS },
        fx: {
          ...DEFAULT_TRACK_FX,
          hpfHz: 110,
          eqLowDb: -2.5,
          eqHighDb: 2,
          chorusMix: wideStereo ? 0.38 : 0.15,
          reverbMix: 0.3,
          reverbDecay: 2.2,
          delayMix: 0.14,
          sidechainDuck: isHouse ? 65 : 20,
        },
        clips: [
          {
            id: `c-aip-k-${ts}`,
            trackId: `trk-aip-k-${ts}`,
            name: `${globalKey} Min Chords`,
            startBeat: 0,
            durationBeats: 16,
            color: TRACK_COLORS[1],
            kind: 'midi',
            notes: chordNotes,
            fadeInBeats: 0.1,
            fadeOutBeats: 0.3,
          },
        ],
      };

      const voxTrack: Track = {
        id: `trk-aip-v-${ts}`,
        name: 'Lead Vocal Booth (Auto-Mixed)',
        type: 'audio',
        color: TRACK_COLORS[3],
        volume: 0.95,
        pan: 0,
        mute: false,
        solo: false,
        armed: true,
        instrument: 'sampler',
        synthParams: { ...DEFAULT_SYNTH_PARAMS },
        bass808Params: { ...DEFAULT_808_PARAMS },
        fx: {
          ...DEFAULT_TRACK_FX,
          hpfHz: 95,
          eqLowDb: -2,
          eqMidDb: 2.5,
          eqHighDb: 5,
          compThreshold: -20,
          compRatio: 5,
          reverbMix: 0.24,
          delayMix: 0.16,
          autoTuneStrength: hardTune ? 95 : 55,
          retuneSpeedMs: hardTune ? 3 : 28,
          deEsser: 55,
          vocalDoubler: 45,
          vocalPreset: hardTune ? 'trap_bright' : 'pop_crisp',
        },
        clips: [],
      };

      const report = [
        `✓ Built 4-track ${kitId.toUpperCase()} production at ${bpm} BPM in ${globalKey} Minor.`,
        `✓ Applied 110Hz HPF mud-cut to Chords & 95Hz HPF + ${hardTune ? '3ms Hard Auto-Tune' : '28ms Natural Polish'} to Vocal Booth.`,
        `✓ Enabled Kick Sidechain Pump (${isHouse ? '75%' : '35%'}) on Bass so kick & sub never clash.`,
        `✓ Master Bus set to "${MASTERING_PRESETS[masterPreset].name}" (-14 LUFS ready).`,
      ];

      setLastAiReport(report);
      onApplyAiProduction([drumTrack, bassTrack, keysTrack, voxTrack], newPattern, bpm, globalKey, masterPreset, report[0]);
      setIsThinking(false);
    }, 550);
  };

  return (
    <div className="grid h-full grid-cols-1 gap-4 overflow-auto bg-[#0b0d12] p-4 text-xs text-slate-200 lg:grid-cols-12">
      {/* Left 7 Cols: Prompt-to-Track AI Producer */}
      <div className="lg:col-span-7 flex flex-col gap-3 rounded-2xl border border-violet-500/35 bg-gradient-to-b from-[#171529] to-[#10131d] p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <Bot className="h-5 w-5 text-violet-400" />
              <h2 className="text-base font-bold text-white">AI Producer — Hands-Off Production & Mixing</h2>
              <span className="rounded-full bg-amber-500/20 px-2.5 py-0.5 text-[10px] font-bold text-amber-300">
                PRO EXCLUSIVE
              </span>
            </div>
            <p className="mt-1 text-slate-400">
              Don’t want to wrestle with DAW knobs? Explain the exact sound & vibe you want—our AI Producer composes the beat, configures your Auto-Tune vocal chain, balances every track, and masters the song automatically.
            </p>
          </div>
          {isProSubscriber ? (
            <span className="flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 font-bold text-emerald-300">
              <Crown className="h-3.5 w-3.5" /> Pro Pass Active
            </span>
          ) : (
            <button
              onClick={onToggleProSubscription}
              className="flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-amber-400 to-orange-500 px-3 py-1.5 font-bold text-slate-950 hover:brightness-110"
            >
              <Crown className="h-3.5 w-3.5" />
              {freeTrialUsed ? 'Unlock Unlimited Pro ($9.99/mo)' : '1 Free Demo Left • Upgrade ($9.99/mo)'}
            </button>
          )}
        </div>

        {/* Preset Vibes */}
        <div className="flex flex-wrap gap-1.5">
          {DIRECTION_PRESETS.map((dp) => (
            <button
              key={dp.label}
              onClick={() => setPrompt(dp.prompt)}
              className="rounded-full border border-slate-700 bg-[#0b0d12] px-3 py-1 text-[11px] font-medium text-slate-300 hover:border-violet-400 hover:text-white"
            >
              {dp.label}
            </button>
          ))}
        </div>

        {/* Natural Language Sound Direction */}
        <div>
          <label className="text-[11px] font-bold uppercase tracking-wider text-violet-300">
            1. Describe Your Sound Direction
          </label>
          <textarea
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            rows={3}
            placeholder="Describe genre, artist references, instruments, vocal Auto-Tune feel, and mix energy..."
            className="mt-1.5 w-full rounded-xl border border-slate-700 bg-[#0b0d12] p-3 text-xs text-white outline-none focus:border-violet-500"
          />
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            onClick={runPromptProducer}
            disabled={isThinking}
            className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-violet-600 to-cyan-600 py-3 text-xs font-bold text-white shadow-lg hover:brightness-110 disabled:opacity-50"
          >
            <Sparkles className="h-4 w-4" />
            {isThinking ? 'AI Producer Composing & Mixing...' : 'Create Beat + Auto-Mix + Master Now'}
          </button>
          <button
            onClick={onOpenFullDaw}
            className="flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800/80 px-4 py-3 font-semibold text-slate-200 hover:bg-slate-700"
          >
            <Sliders className="h-4 w-4" /> Edit in Full DAW
          </button>
        </div>

        {/* AI Producer Action Log */}
        <div className="rounded-xl border border-slate-800 bg-[#0b0d12] p-3 space-y-1.5">
          <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-400">
            AI Mix Engineer Decisions
          </div>
          {lastAiReport.map((line, idx) => (
            <div key={idx} className="flex items-start gap-2 text-slate-300">
              <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
              <span>{line}</span>
            </div>
          ))}
        </div>
      </div>

      {/* Right 5 Cols: Hands-Off Vocal Booth + Auto-Mix Existing Project */}
      <div className="lg:col-span-5 flex flex-col gap-4">
        {/* Simple Artist Focus Recording Booth */}
        <div className="rounded-2xl border border-amber-500/30 bg-[#121622] p-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-bold text-white">
              <Mic className="h-4 w-4 text-amber-400" /> Hands-Off Artist Recording Booth
            </div>
            <span className="rounded-full bg-amber-500/15 px-2.5 py-0.5 text-[10px] font-bold text-amber-300">
              {vocalTakeCount} Vocal {vocalTakeCount === 1 ? 'Take' : 'Takes'}
            </span>
          </div>
          <p className="mt-1 text-slate-400">
            Focus purely on singing or rapping. Automatically arms your <strong>{vocalTrack ? vocalTrack.name : 'Lead Vocal Booth'}</strong> track with Auto-Tune & studio FX already dialed in.
          </p>

          <div className="mt-4 flex items-center gap-2">
            <button
              onClick={onTogglePlay}
              className={`flex flex-1 items-center justify-center gap-1.5 rounded-xl py-3 font-bold transition ${
                isPlaying
                  ? 'bg-emerald-500 text-slate-950'
                  : 'bg-slate-800 text-white hover:bg-slate-700'
              }`}
            >
              {isPlaying ? <Square className="h-4 w-4 fill-current" /> : <Play className="h-4 w-4 fill-current" />}
              {isPlaying ? 'Stop Playback' : 'Listen to Beat'}
            </button>
            <button
              onClick={onRecordVocalBooth}
              className={`flex flex-1 items-center justify-center gap-1.5 rounded-xl py-3 font-bold transition ${
                isRecording
                  ? 'animate-pulse bg-red-600 text-white'
                  : 'bg-red-500/20 text-red-300 border border-red-500/40 hover:bg-red-500 hover:text-white'
              }`}
            >
              <Mic className="h-4 w-4" />
              {isRecording ? 'Stop Recording' : 'Record Vocal Take'}
            </button>
          </div>
        </div>

        {/* Auto-Mix & Master Existing Session */}
        <div className="flex-1 rounded-2xl border border-slate-800 bg-[#121622] p-4 flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-2 text-sm font-bold text-white">
              <Wand2 className="h-4 w-4 text-cyan-400" /> Auto-Mix & Master Current Project
            </div>
            <p className="mt-1 text-slate-400">
              Already started a track? Tell the AI Engineer how you want your current {project.tracks.length} tracks mixed & mastered:
            </p>
            <textarea
              value={mixDirection}
              onChange={(e) => setMixDirection(e.target.value)}
              rows={3}
              className="mt-3 w-full rounded-xl border border-slate-700 bg-[#0b0d12] p-3 text-xs text-white outline-none focus:border-cyan-500"
            />
          </div>

          <button
            onClick={() => {
              if (!checkProAccess()) return;
              onAutoMixExistingProject(mixDirection);
              setLastAiReport([
                `✓ Auto-Mixed all ${project.tracks.length} existing tracks based on: "${mixDirection}"`,
                `✓ Applied HPF mud cuts, vocal presence boost, sidechain bass ducking & -14 LUFS mastering.`,
              ]);
              onNotify('AI Producer finished mixing & mastering all tracks!');
            }}
            className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-cyan-600 py-2.5 font-bold text-white hover:bg-cyan-500"
          >
            <Wand2 className="h-4 w-4" /> Auto-Mix & Master My {project.tracks.length} Tracks
          </button>
        </div>
      </div>
    </div>
  );
};
