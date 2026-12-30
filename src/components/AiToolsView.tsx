import React, { useRef, useState } from 'react';
import { Bot, FileText, Layers, Sparkles, Upload, Wand2 } from 'lucide-react';
import { audioEngine } from '../audio/audioEngine';
import { createLane, DEFAULT_808_PARAMS, DEFAULT_SYNTH_PARAMS, DEFAULT_TRACK_FX, NOTE_NAMES, TRACK_COLORS } from '../data/presets';
import { BeatPattern, MidiNote, StudioProject, Track } from '../types/studio';

interface AiToolsViewProps {
  project: StudioProject;
  onInsertGeneratedBeat: (tracks: Track[], pattern: BeatPattern, bpm: number) => void;
  onInsertStemTracks: (tracks: Track[]) => void;
  onApplyAiMaster: () => void;
  onNotify: (msg: string) => void;
}

const GENRE_PROFILES = [
  { id: 'trap', name: 'Dark Trap / 808', bpm: 138, kit: 'trap', inst: 'pad' as const, bassInst: '808' as const },
  { id: 'lofi', name: 'Chill Lo-Fi Study', bpm: 84, kit: 'lofi', inst: 'lofi' as const, bassInst: 'bass' as const },
  { id: 'afrobeats', name: 'Lagos Afrobeats', bpm: 108, kit: 'afrobeats', inst: 'guitar' as const, bassInst: 'bass' as const },
  { id: 'house', name: 'Deep Club House', bpm: 126, kit: 'house', inst: 'epiano' as const, bassInst: 'synth' as const },
  { id: 'boombap', name: '90s Boom Bap', bpm: 92, kit: 'boombap', inst: 'piano' as const, bassInst: 'bass' as const },
];

const LYRIC_HOOKS: Record<string, string[]> = {
  trap: [
    'Late night studio glow, we never fold / Turning bedroom demos into solid gold',
    '808s shaking down the avenue / Every bar honest, every melody true',
  ],
  lofi: [
    'Rain on the windowpane, coffee getting cold / Playing vinyl memories before we grow old',
    'Static in the headphones, midnight on the clock / Sketching out a daydream down the city block',
  ],
  afrobeats: [
    'Feel the rhythm pulling closer to the floor / Sunlight on the water, give me one dance more',
    'Step into the pocket when the log drums play / Everybody moving till the break of day',
  ],
  house: [
    'Strobe lights cutting through the midnight haze / Lost inside the frequency for days and days',
    'Hands up high when the bassline drops / Four on the floor and it never stops',
  ],
  boombap: [
    'Dusty crate digger with the sample chopped clean / Sharpest pen writing on the beat machine',
    'Subway rhythm echoing beneath my feet / Every single syllable locked inside the beat',
  ],
};

export const AiToolsView: React.FC<AiToolsViewProps> = ({
  project,
  onInsertGeneratedBeat,
  onInsertStemTracks,
  onApplyAiMaster,
  onNotify,
}) => {
  const [genreId, setGenreId] = useState('trap');
  const [bars, setBars] = useState(4);
  const [moodPrompt, setMoodPrompt] = useState('Midnight neon skyline, melodic bounce');
  const [generatedLyrics, setGeneratedLyrics] = useState<string>(LYRIC_HOOKS.trap.join('\n\n'));
  const [stemTarget, setStemTarget] = useState(project.name);
  const [stemStatus, setStemStatus] = useState<string | null>(null);
  const [isSplitting, setIsSplitting] = useState(false);
  const [stemMode, setStemMode] = useState<'6_neural' | '4_fast'>('6_neural');
  const [demucsEndpoint, setDemucsEndpoint] = useState('');
  const [demucsApiKey, setDemucsApiKey] = useState('');
  const [uploadedAudio, setUploadedAudio] = useState<{
    bufferId: string;
    durationSeconds: number;
    peaks: number[];
    name: string;
  } | null>(null);
  const stemFileRef = useRef<HTMLInputElement>(null);

  const handleGenerateBeat = () => {
    const profile = GENRE_PROFILES.find((g) => g.id === genreId) ?? GENRE_PROFILES[0];
    const rootMidi = 48 + Math.max(0, NOTE_NAMES.indexOf(project.globalKey));
    const ts = Date.now();
    const patId = `pat-ai-${ts}`;

    const kickSteps =
      genreId === 'house'
        ? [0, 4, 8, 12]
        : genreId === 'afrobeats'
        ? [0, 3, 6, 8, 11, 14]
        : genreId === 'boombap'
        ? [0, 2, 7, 10, 15]
        : [0, 3, 6, 10, 14];

    const snareSteps = genreId === 'afrobeats' ? [4, 10, 12] : [4, 12];
    const hatSteps =
      genreId === 'house'
        ? [2, 6, 10, 14]
        : [0, 2, 4, 6, 8, 9, 10, 12, 14, 15];

    const newPattern: BeatPattern = {
      id: patId,
      name: `AI ${profile.name}`,
      kitId: profile.kit,
      stepResolution: 16,
      lanes: [
        createLane(`ai-k-${ts}`, 'Kick', 'kick', kickSteps),
        createLane(`ai-s-${ts}`, 'Snare / Clap', 'snare', snareSteps),
        createLane(`ai-h-${ts}`, 'Hi-Hat', 'hihat_closed', hatSteps),
        createLane(`ai-p-${ts}`, 'Perc', 'perc', [2, 7, 13]),
      ],
    };

    const totalBeats = bars * 4;
    const progressionOffsets = [0, 5, 8, 7]; // i - iv - VI - v
    const chordNotes: MidiNote[] = [];
    const bassNotes: MidiNote[] = [];

    for (let bar = 0; bar < bars; bar++) {
      const root = rootMidi + progressionOffsets[bar % progressionOffsets.length];
      const barBeat = bar * 4;
      [root + 12, root + 15, root + 19, root + 22].forEach((p, idx) => {
        chordNotes.push({
          id: `aic-${ts}-${bar}-${idx}`,
          pitch: p,
          startBeat: barBeat,
          durationBeats: 3.5,
          velocity: 84,
        });
      });
      bassNotes.push(
        { id: `aib-${ts}-${bar}-1`, pitch: root - 12, startBeat: barBeat, durationBeats: 1.5, velocity: 115 },
        { id: `aib-${ts}-${bar}-2`, pitch: root - 12, startBeat: barBeat + 2.5, durationBeats: 1.25, velocity: 108 }
      );
    }

    const drumTrack: Track = {
      id: `trk-aid-${ts}`,
      name: `AI Drums (${profile.name})`,
      type: 'instrument',
      color: TRACK_COLORS[0],
      volume: 0.9,
      pan: 0,
      mute: false,
      solo: false,
      armed: false,
      instrument: 'drums',
      synthParams: { ...DEFAULT_SYNTH_PARAMS },
      bass808Params: { ...DEFAULT_808_PARAMS },
      clips: [
        {
          id: `clip-aid-${ts}`,
          trackId: `trk-aid-${ts}`,
          name: `AI ${profile.kit.toUpperCase()} Drums`,
          startBeat: 0,
          durationBeats: totalBeats,
          color: TRACK_COLORS[0],
          kind: 'pattern',
          patternId: patId,
          fadeInBeats: 0,
          fadeOutBeats: 0,
        },
      ],
    };

    const chordTrack: Track = {
      id: `trk-aic-${ts}`,
      name: `AI Chords (${project.globalKey} Min)`,
      type: 'instrument',
      color: TRACK_COLORS[1],
      volume: 0.68,
      pan: -0.1,
      mute: false,
      solo: false,
      armed: false,
      instrument: profile.inst,
      synthParams: { ...DEFAULT_SYNTH_PARAMS },
      bass808Params: { ...DEFAULT_808_PARAMS },
      clips: [
        {
          id: `clip-aic-${ts}`,
          trackId: `trk-aic-${ts}`,
          name: `AI Progression`,
          startBeat: 0,
          durationBeats: totalBeats,
          color: TRACK_COLORS[1],
          kind: 'midi',
          notes: chordNotes,
          fadeInBeats: 0.1,
          fadeOutBeats: 0.25,
        },
      ],
    };

    const bassTrack: Track = {
      id: `trk-aib-${ts}`,
      name: `AI Bass / 808`,
      type: 'instrument',
      color: TRACK_COLORS[4],
      volume: 0.85,
      pan: 0,
      mute: false,
      solo: false,
      armed: false,
      instrument: profile.bassInst,
      synthParams: { ...DEFAULT_SYNTH_PARAMS },
      bass808Params: { ...DEFAULT_808_PARAMS },
      clips: [
        {
          id: `clip-aib-${ts}`,
          trackId: `trk-aib-${ts}`,
          name: `AI Sub Bass`,
          startBeat: 0,
          durationBeats: totalBeats,
          color: TRACK_COLORS[4],
          kind: 'midi',
          notes: bassNotes,
          fadeInBeats: 0,
          fadeOutBeats: 0,
        },
      ],
    };

    onInsertGeneratedBeat([drumTrack, bassTrack, chordTrack], newPattern, profile.bpm);
    onNotify(`AI generated a ${bars}-bar ${profile.name} arrangement at ${profile.bpm} BPM!`);
  };

  const handleGenerateLyrics = () => {
    const hooks = LYRIC_HOOKS[genreId] ?? LYRIC_HOOKS.trap;
    setGeneratedLyrics(
      `[Prompt: "${moodPrompt}" | ${project.bpm} BPM | Key: ${project.globalKey} ${project.globalScale}]\n\n` +
        `[Hook]\n${hooks[0]}\n\n[Verse Sketch]\n${hooks[1]}\nCount it on the 1-2-3-4, pocket locked tight\nFrom a phone mic demo to a stadium light`
    );
  };

  const handleUploadStemAudio = async (file: File) => {
    try {
      const { bufferId, buffer, peaks } = await audioEngine.decodeFileToBuffer(file);
      setUploadedAudio({ bufferId, durationSeconds: buffer.duration, peaks, name: file.name });
      setStemTarget(file.name);
      onNotify(`Loaded "${file.name}" (${buffer.duration.toFixed(1)}s) for 4-stem separation!`);
    } catch {
      onNotify('Could not decode audio file — try WAV, MP3, or OGG.');
    }
  };

  const handleSeparateStems = async () => {
    const existingAudioClip = project.tracks.flatMap((t) => t.clips).find((c) => c.kind === 'audio' && c.audio);
    const sourceAudio = uploadedAudio
      ? {
          bufferId: uploadedAudio.bufferId,
          durationSeconds: uploadedAudio.durationSeconds,
          trimStartSeconds: 0,
          waveformPeaks: uploadedAudio.peaks,
          gain: 0.9,
        }
      : existingAudioClip?.audio ?? null;

    const ts = Date.now();
    const durationBeats = sourceAudio
      ? Math.max(4, Number(((sourceAudio.durationSeconds * project.bpm) / 60).toFixed(2)))
      : 16;

    setIsSplitting(true);
    try {
      if (stemMode === '6_neural' && sourceAudio) {
        const six = await audioEngine.splitBufferIntoSixStems(sourceAudio.bufferId, {
          endpoint: demucsEndpoint.trim() || undefined,
          apiKey: demucsApiKey.trim() || undefined,
        });
        if (six) {
          const sixSpecs = [
            { name: `6-Stem: Vocals`, color: TRACK_COLORS[3], bufferId: six.vocalsId, peaks: six.peaks.vocals, fx: { ...DEFAULT_TRACK_FX, hpfHz: 180, eqMidDb: 2, eqHighDb: 2.5 } },
            { name: `6-Stem: Drums`, color: TRACK_COLORS[0], bufferId: six.drumsId, peaks: six.peaks.drums, fx: { ...DEFAULT_TRACK_FX, hpfHz: 40, compThreshold: -18, compRatio: 4.2 } },
            { name: `6-Stem: Bass`, color: TRACK_COLORS[4], bufferId: six.bassId, peaks: six.peaks.bass, fx: { ...DEFAULT_TRACK_FX, hpfHz: 25, eqLowDb: 3, eqHighDb: -5 } },
            { name: `6-Stem: Guitar`, color: TRACK_COLORS[1], bufferId: six.guitarId, peaks: six.peaks.guitar, fx: { ...DEFAULT_TRACK_FX, hpfHz: 140, chorusMix: 0.14 } },
            { name: `6-Stem: Piano`, color: TRACK_COLORS[2], bufferId: six.pianoId, peaks: six.peaks.piano, fx: { ...DEFAULT_TRACK_FX, hpfHz: 110, reverbMix: 0.2 } },
            { name: `6-Stem: Other`, color: TRACK_COLORS[5], bufferId: six.otherId, peaks: six.peaks.other, fx: { ...DEFAULT_TRACK_FX, hpfHz: 150 } },
          ];
          const tracks6: Track[] = sixSpecs.map((spec, idx) => {
            const trkId = `trk-stem6-${ts}-${idx}`;
            return {
              id: trkId,
              name: spec.name,
              type: 'audio',
              color: spec.color,
              volume: 0.85,
              pan: 0,
              mute: false,
              solo: false,
              armed: false,
              instrument: 'sampler',
              synthParams: { ...DEFAULT_SYNTH_PARAMS },
              bass808Params: { ...DEFAULT_808_PARAMS },
              fx: spec.fx,
              clips: [
                {
                  id: `clip-stem6-${ts}-${idx}`,
                  trackId: trkId,
                  name: spec.name,
                  startBeat: 0,
                  durationBeats,
                  color: spec.color,
                  kind: 'audio',
                  fadeInBeats: 0,
                  fadeOutBeats: 0,
                  audio: {
                    bufferId: spec.bufferId,
                    durationSeconds: six.durationSeconds,
                    trimStartSeconds: 0,
                    waveformPeaks: spec.peaks,
                    gain: 0.95,
                  },
                },
              ],
            };
          });
          onInsertStemTracks(tracks6);
          setStemStatus(
            `Rendered 6 isolated stems (${six.engineLabel}: Vocals, Drums, Bass, Guitar, Piano, Other) into Studio DAW!`
          );
          onNotify(`6-Stem Split complete (${six.engineLabel})!`);
          return;
        }
      }

      const splitResult = sourceAudio ? await audioEngine.splitBufferIntoStems(sourceAudio.bufferId) : null;

      const stemSpecs = [
        {
          name: `Stem: Vocals (${stemTarget.slice(0, 12)})`,
          color: TRACK_COLORS[3],
          bufferId: splitResult?.vocalsId ?? sourceAudio?.bufferId,
          peaks: splitResult?.peaks.vocals ?? sourceAudio?.waveformPeaks,
          fx: { ...DEFAULT_TRACK_FX, hpfHz: 190, eqLowDb: -4, eqMidDb: 2, eqHighDb: 3 },
        },
        {
          name: `Stem: Bass (<175Hz)`,
          color: TRACK_COLORS[4],
          bufferId: splitResult?.bassId ?? sourceAudio?.bufferId,
          peaks: splitResult?.peaks.bass ?? sourceAudio?.waveformPeaks,
          fx: { ...DEFAULT_TRACK_FX, hpfHz: 25, eqLowDb: 3, eqMidDb: -4, eqHighDb: -6 },
        },
        {
          name: `Stem: Drums (Transients)`,
          color: TRACK_COLORS[0],
          bufferId: splitResult?.drumsId ?? sourceAudio?.bufferId,
          peaks: splitResult?.peaks.drums ?? sourceAudio?.waveformPeaks,
          fx: { ...DEFAULT_TRACK_FX, hpfHz: 45, eqLowDb: 2, eqHighDb: 3, compThreshold: -18, compRatio: 4.5 },
        },
        {
          name: `Stem: Instruments (Stereo)`,
          color: TRACK_COLORS[1],
          bufferId: splitResult?.instrumentsId ?? sourceAudio?.bufferId,
          peaks: splitResult?.peaks.instruments ?? sourceAudio?.waveformPeaks,
          fx: { ...DEFAULT_TRACK_FX, hpfHz: 160, eqHighDb: 2, chorusMix: 0.15 },
        },
      ];

      const stemTracks: Track[] = stemSpecs.map((spec, idx) => {
        const trkId = `trk-stem-${ts}-${idx}`;
        return {
          id: trkId,
          name: spec.name,
          type: spec.bufferId ? 'audio' : 'bus',
          color: spec.color,
          volume: 0.85,
          pan: 0,
          mute: false,
          solo: false,
          armed: false,
          instrument: 'sampler',
          synthParams: { ...DEFAULT_SYNTH_PARAMS },
          bass808Params: { ...DEFAULT_808_PARAMS },
          fx: spec.fx,
          clips:
            spec.bufferId && spec.peaks
              ? [
                  {
                    id: `clip-stem-${ts}-${idx}`,
                    trackId: trkId,
                    name: spec.name,
                    startBeat: 0,
                    durationBeats,
                    color: spec.color,
                    kind: 'audio',
                    fadeInBeats: 0,
                    fadeOutBeats: 0,
                    audio: {
                      bufferId: spec.bufferId,
                      durationSeconds: splitResult?.durationSeconds ?? sourceAudio?.durationSeconds ?? 16,
                      trimStartSeconds: 0,
                      waveformPeaks: spec.peaks,
                      gain: 0.95,
                    },
                  },
                ]
              : [],
        };
      });

      onInsertStemTracks(stemTracks);
      setStemStatus(
        splitResult
          ? `DSP-rendered 4 separate stem buffers (Vocals Center, Bass <175Hz, Drums Transients, Stereo Instruments) into Studio DAW!`
          : `Created 4 Stem Bus Tracks in Studio DAW (upload any audio file to split into isolated WAV stems)!`
      );
      onNotify(
        splitResult
          ? 'Rendered 4 isolated DSP stem buffers into Studio DAW!'
          : 'Added 4 Stem Bus Tracks into Studio DAW!'
      );
    } finally {
      setIsSplitting(false);
    }
  };

  const handleAudioToMidi = () => {
    const existingAudioClip = project.tracks.flatMap((t) => t.clips).find((c) => c.kind === 'audio' && c.audio);
    const bufferId = uploadedAudio?.bufferId ?? existingAudioClip?.audio?.bufferId;
    if (!bufferId) {
      onNotify('Upload an audio file or record a vocal/melody clip first to transcribe Audio-to-MIDI.');
      return;
    }
    const notes = audioEngine.transcribeBufferToMidi(
      bufferId,
      project.bpm,
      project.globalKey,
      project.globalScale
    );
    if (notes.length === 0) {
      onNotify('No pitched melodic notes detected in that audio clip.');
      return;
    }
    const ts = Date.now();
    const trkId = `trk-a2m-${ts}`;
    const maxBeat = Math.max(8, Math.ceil(notes.reduce((m, n) => Math.max(m, n.startBeat + n.durationBeats), 8) / 4) * 4);
    const midiTrack: Track = {
      id: trkId,
      name: `Audio→MIDI (${stemTarget.slice(0, 12)})`,
      type: 'instrument',
      color: TRACK_COLORS[2],
      volume: 0.85,
      pan: 0,
      mute: false,
      solo: false,
      armed: false,
      instrument: 'epiano',
      synthParams: { ...DEFAULT_SYNTH_PARAMS },
      bass808Params: { ...DEFAULT_808_PARAMS },
      clips: [
        {
          id: `clip-a2m-${ts}`,
          trackId: trkId,
          name: `Transcribed Melody (${notes.length} notes)`,
          startBeat: 0,
          durationBeats: maxBeat,
          color: TRACK_COLORS[2],
          kind: 'midi',
          notes,
          fadeInBeats: 0,
          fadeOutBeats: 0,
        },
      ],
    };
    onInsertStemTracks([midiTrack]);
    setStemStatus(`Transcribed ${notes.length} MIDI notes (${project.globalKey} ${project.globalScale}) into Studio DAW!`);
    onNotify(`Audio-to-MIDI converted ${notes.length} notes onto a new Piano Roll track!`);
  };

  return (
    <div className="grid h-full grid-cols-1 gap-4 overflow-auto bg-[#0b0d12] p-4 text-xs text-slate-200 lg:grid-cols-3">
      {/* AI Beat & Chord Generator */}
      <div className="flex flex-col justify-between rounded-xl border border-violet-500/30 bg-[#121622] p-4">
        <div>
          <div className="flex items-center gap-2 text-sm font-bold text-white">
            <Bot className="h-4 w-4 text-violet-400" /> AI Beat & Chord Generator (2M)
          </div>
          <p className="mt-1 text-slate-400">
            Generate a complete royalty-free beat (Drums + Chords + Bassline) directly into your Studio DAW timeline.
          </p>

          <div className="mt-4 space-y-3">
            <div>
              <label className="text-[11px] font-semibold text-slate-300">Style / Genre</label>
              <select
                value={genreId}
                onChange={(e) => setGenreId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-700 bg-[#0b0d12] px-3 py-2 text-xs text-white outline-none"
              >
                {GENRE_PROFILES.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name} ({g.bpm} BPM)
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="text-[11px] font-semibold text-slate-300">Length (Bars)</label>
              <div className="mt-1 flex gap-2">
                {[4, 8, 16].map((b) => (
                  <button
                    key={b}
                    onClick={() => setBars(b)}
                    className={`flex-1 rounded-lg border py-1.5 font-semibold ${
                      bars === b ? 'border-violet-400 bg-violet-600 text-white' : 'border-slate-700 bg-[#0b0d12] text-slate-400'
                    }`}
                  >
                    {b} Bars
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="text-[11px] font-semibold text-slate-300">Vibe / Prompt</label>
              <input
                value={moodPrompt}
                onChange={(e) => setMoodPrompt(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-700 bg-[#0b0d12] px-3 py-2 text-xs text-white outline-none"
              />
            </div>
          </div>
        </div>

        <button
          onClick={handleGenerateBeat}
          className="mt-4 flex w-full items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-violet-600 to-cyan-600 py-2.5 text-xs font-bold text-white hover:brightness-110"
        >
          <Sparkles className="h-4 w-4" /> Generate & Load into DAW
        </button>
      </div>

      {/* AI Stem Splitter & 1-Click Mastering */}
      <div className="flex flex-col justify-between rounded-xl border border-slate-800 bg-[#121622] p-4">
        <div>
          <div className="flex items-center gap-2 text-sm font-bold text-white">
            <Layers className="h-4 w-4 text-cyan-400" /> AI Stem Separation & Mastering
          </div>
          <p className="mt-1 text-slate-400">
            Isolate vocals, drums, bass, and instruments from any mix, or apply instant streaming-ready mastering.
          </p>

          <div className="mt-4 space-y-3">
            <div className="rounded-lg border border-slate-800 bg-[#0b0d12] p-3">
              <div className="flex items-center justify-between">
                <div className="text-[11px] font-semibold text-slate-300">Target Song / Mix</div>
                <button
                  onClick={() => stemFileRef.current?.click()}
                  className="flex items-center gap-1 rounded bg-slate-800 px-2 py-0.5 text-[10px] font-semibold text-cyan-300 hover:bg-slate-700"
                >
                  <Upload className="h-3 w-3" /> Load Audio File
                </button>
                <input
                  ref={stemFileRef}
                  type="file"
                  accept="audio/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleUploadStemAudio(f);
                  }}
                />
              </div>
              <input
                value={stemTarget}
                onChange={(e) => setStemTarget(e.target.value)}
                className="mt-1.5 w-full rounded border border-slate-700 bg-[#121622] px-2.5 py-1.5 text-xs text-white outline-none"
              />
              <div className="mt-2 flex items-center gap-1.5 text-[10px]">
                <button
                  onClick={() => setStemMode('6_neural')}
                  className={`flex-1 rounded border py-1 font-semibold ${
                    stemMode === '6_neural'
                      ? 'border-cyan-400 bg-cyan-500/20 text-cyan-200'
                      : 'border-slate-700 bg-[#121622] text-slate-400'
                  }`}
                >
                  6-Stem STFT-HPSS (Vocals/Drums/Bass/Guitar/Piano/Other)
                </button>
                <button
                  onClick={() => setStemMode('4_fast')}
                  className={`rounded border px-2.5 py-1 font-semibold ${
                    stemMode === '4_fast'
                      ? 'border-violet-400 bg-violet-500/20 text-violet-200'
                      : 'border-slate-700 bg-[#121622] text-slate-400'
                  }`}
                >
                  4-Stem Fast
                </button>
              </div>
              <details className="mt-2 text-[10px] text-slate-400">
                <summary className="cursor-pointer font-semibold text-slate-300 hover:text-cyan-300">
                  Optional: Cloud GPU HTDemucs API Endpoint
                </summary>
                <div className="mt-1.5 grid grid-cols-2 gap-1.5">
                  <input
                    value={demucsEndpoint}
                    onChange={(e) => setDemucsEndpoint(e.target.value)}
                    placeholder="https://your-demucs-gpu/split"
                    className="rounded border border-slate-700 bg-[#121622] px-2 py-1 text-[10px] text-white outline-none"
                  />
                  <input
                    type="password"
                    value={demucsApiKey}
                    onChange={(e) => setDemucsApiKey(e.target.value)}
                    placeholder="Bearer API key (optional)"
                    className="rounded border border-slate-700 bg-[#121622] px-2 py-1 text-[10px] text-white outline-none"
                  />
                </div>
              </details>
              <div className="mt-2.5 grid grid-cols-2 gap-2">
                <button
                  disabled={isSplitting}
                  onClick={() => void handleSeparateStems()}
                  className="flex items-center justify-center gap-1.5 rounded-lg border border-cyan-500/40 bg-cyan-500/15 py-2 font-semibold text-cyan-200 hover:bg-cyan-500/25 disabled:opacity-50"
                >
                  <Wand2 className="h-3.5 w-3.5" /> {isSplitting ? 'Separating...' : stemMode === '6_neural' ? 'Split 6 Stems' : 'Split 4 Stems'}
                </button>
                <button
                  onClick={handleAudioToMidi}
                  className="flex items-center justify-center gap-1.5 rounded-lg border border-violet-500/40 bg-violet-500/15 py-2 font-semibold text-violet-200 hover:bg-violet-500/25"
                  title="Transcribe pitched audio (vocals/guitar/synth) into editable Piano Roll MIDI notes"
                >
                  <Layers className="h-3.5 w-3.5" /> Audio → MIDI
                </button>
              </div>
              {stemStatus && (
                <div className="mt-2 rounded bg-emerald-500/10 p-2 text-[11px] text-emerald-300">
                  {stemStatus}
                </div>
              )}
            </div>

            <div className="rounded-lg border border-slate-800 bg-[#0b0d12] p-3">
              <div className="text-[11px] font-semibold text-slate-300">Instant AI Mastering (-14 LUFS)</div>
              <p className="mt-1 text-[11px] text-slate-400">
                Optimizes master bus EQ curve, glue compression, and brickwall limiter ceiling.
              </p>
              <button
                onClick={onApplyAiMaster}
                className="mt-2.5 flex w-full items-center justify-center gap-1.5 rounded-lg bg-emerald-600 py-2 font-semibold text-white hover:bg-emerald-500"
              >
                <Sparkles className="h-3.5 w-3.5" /> Run AI Master on Project
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* AI Songwriting & Rhyme Assistant */}
      <div className="flex flex-col justify-between rounded-xl border border-slate-800 bg-[#121622] p-4">
        <div className="flex flex-1 flex-col">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-bold text-white">
              <FileText className="h-4 w-4 text-amber-400" /> AI Lyric & Flow Pad
            </div>
            <button
              onClick={handleGenerateLyrics}
              className="rounded-md bg-amber-500/20 px-2.5 py-1 text-[11px] font-semibold text-amber-300 hover:bg-amber-500/30"
            >
              Generate Hook
            </button>
          </div>
          <p className="mt-1 text-slate-400">
            Write lyrics synced to {project.bpm} BPM in {project.globalKey} {project.globalScale}.
          </p>
          <textarea
            value={generatedLyrics}
            onChange={(e) => setGeneratedLyrics(e.target.value)}
            className="mt-3 flex-1 min-h-[210px] w-full resize-none rounded-lg border border-slate-700 bg-[#0b0d12] p-3 font-sans text-xs leading-relaxed text-slate-200 outline-none focus:border-amber-500"
          />
        </div>
      </div>
    </div>
  );
};
