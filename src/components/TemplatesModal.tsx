import React, { useRef } from 'react';
import { Download, FileJson, Keyboard, Sparkles, Upload, X } from 'lucide-react';
import {
  createDefaultProject,
  createLane,
  DEFAULT_808_PARAMS,
  DEFAULT_MASTER_FX,
  DEFAULT_SYNTH_PARAMS,
  DEFAULT_TRACK_FX,
  TRACK_COLORS,
} from '../data/presets';
import { BeatPattern, StudioProject } from '../types/studio';

interface TemplatesModalProps {
  project: StudioProject;
  onClose: () => void;
  onLoadProject: (proj: StudioProject) => void;
  onNotify: (msg: string) => void;
}

function makeTemplate(kind: 'demo' | 'trap' | 'lofi' | 'afro' | 'podcast' | 'blank'): StudioProject {
  if (kind === 'demo') return createDefaultProject();

  const base = createDefaultProject();
  if (kind === 'blank') {
    return {
      ...base,
      id: `proj-blank-${Date.now()}`,
      name: 'Untitled Session',
      bpm: 120,
      tracks: [
        {
          id: 'trk-b1',
          name: 'Drums',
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
          fx: { ...DEFAULT_TRACK_FX },
          clips: [],
        },
        {
          id: 'trk-b2',
          name: 'Keys / Synth',
          type: 'instrument',
          color: TRACK_COLORS[1],
          volume: 0.78,
          pan: 0,
          mute: false,
          solo: false,
          armed: true,
          instrument: 'epiano',
          synthParams: { ...DEFAULT_SYNTH_PARAMS },
          bass808Params: { ...DEFAULT_808_PARAMS },
          fx: { ...DEFAULT_TRACK_FX },
          clips: [],
        },
        {
          id: 'trk-b3',
          name: 'Bass / 808',
          type: 'instrument',
          color: TRACK_COLORS[4],
          volume: 0.85,
          pan: 0,
          mute: false,
          solo: false,
          armed: false,
          instrument: '808',
          synthParams: { ...DEFAULT_SYNTH_PARAMS },
          bass808Params: { ...DEFAULT_808_PARAMS },
          fx: { ...DEFAULT_TRACK_FX },
          clips: [],
        },
        {
          id: 'trk-b4',
          name: 'Lead Vocal / Mic',
          type: 'audio',
          color: TRACK_COLORS[3],
          volume: 0.9,
          pan: 0,
          mute: false,
          solo: false,
          armed: true,
          instrument: 'sampler',
          synthParams: { ...DEFAULT_SYNTH_PARAMS },
          bass808Params: { ...DEFAULT_808_PARAMS },
          fx: { ...DEFAULT_TRACK_FX, vocalPreset: 'pop_crisp' },
          clips: [],
        },
      ],
    };
  }

  if (kind === 'trap') {
    const pat: BeatPattern = {
      id: 'pat-trap-tmpl',
      name: 'Pattern A (Atlanta Trap)',
      kitId: 'trap',
      stepResolution: 16,
      lanes: [
        createLane('tk', 'Kick', 'kick', [0, 3, 7, 10, 14]),
        createLane('ts', 'Snare', 'snare', [4, 12]),
        createLane('th', 'Hi-Hat', 'hihat_closed', [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]),
        createLane('to', 'Open Hat', 'hihat_open', [6, 14]),
      ],
    };
    return {
      ...base,
      id: `proj-trap-${Date.now()}`,
      name: 'Atlanta 808 Starter',
      bpm: 140,
      globalKey: 'C',
      globalScale: 'Minor',
      patterns: [pat],
      activePatternId: pat.id,
      patternChain: [pat.id, pat.id],
      masterFx: { ...DEFAULT_MASTER_FX, preset: 'club_punch', lowDb: 2.5 },
      tracks: base.tracks.map((t) =>
        t.id === 'trk-drums'
          ? {
              ...t,
              clips: [
                {
                  id: 'c-trap-d',
                  trackId: t.id,
                  name: 'Trap Drums',
                  startBeat: 0,
                  durationBeats: 16,
                  color: t.color,
                  kind: 'pattern',
                  patternId: pat.id,
                  fadeInBeats: 0,
                  fadeOutBeats: 0,
                },
              ],
            }
          : t
      ),
    };
  }

  if (kind === 'lofi') {
    return {
      ...base,
      id: `proj-lofi-${Date.now()}`,
      name: 'Kyoto Rain Lo-Fi',
      bpm: 84,
      masterFx: { ...DEFAULT_MASTER_FX, preset: 'lofi_cassette', highDb: -3 },
      patterns: base.patterns.map((p) => ({ ...p, kitId: 'lofi' })),
    };
  }

  if (kind === 'afro') {
    const pat: BeatPattern = {
      id: 'pat-afro-tmpl',
      name: 'Pattern A (Afro Bounce)',
      kitId: 'afrobeats',
      stepResolution: 16,
      lanes: [
        createLane('ak', 'Kick', 'kick', [0, 3, 6, 8, 11, 14]),
        createLane('ap', 'Log / Perc', 'perc', [2, 5, 7, 10, 13, 15]),
        createLane('ac', 'Clap', 'clap', [4, 12]),
        createLane('ah', 'Shaker Hat', 'hihat_closed', [0, 2, 4, 6, 8, 10, 12, 14]),
      ],
    };
    return {
      ...base,
      id: `proj-afro-${Date.now()}`,
      name: 'Lagos Sunset Groove',
      bpm: 108,
      patterns: [pat],
      activePatternId: pat.id,
      patternChain: [pat.id, pat.id],
      tracks: base.tracks.map((t) =>
        t.id === 'trk-drums'
          ? {
              ...t,
              clips: [
                {
                  id: 'c-afro-d',
                  trackId: t.id,
                  name: 'Afro Drums',
                  startBeat: 0,
                  durationBeats: 16,
                  color: t.color,
                  kind: 'pattern',
                  patternId: pat.id,
                  fadeInBeats: 0,
                  fadeOutBeats: 0,
                },
              ],
            }
          : t
      ),
    };
  }

  // Podcast + Intro Beat
  return {
    ...base,
    id: `proj-pod-${Date.now()}`,
    name: 'Creator Podcast + Intro',
    bpm: 95,
    tracks: [
      {
        id: 'trk-host',
        name: 'Host Mic (Broadcast)',
        type: 'audio',
        color: TRACK_COLORS[3],
        volume: 1.0,
        pan: 0,
        mute: false,
        solo: false,
        armed: true,
        instrument: 'sampler',
        synthParams: { ...DEFAULT_SYNTH_PARAMS },
        bass808Params: { ...DEFAULT_808_PARAMS },
        fx: { ...DEFAULT_TRACK_FX, vocalPreset: 'broadcast', compThreshold: -22, compRatio: 5 },
        clips: [],
      },
      {
        id: 'trk-guest',
        name: 'Guest Mic',
        type: 'audio',
        color: TRACK_COLORS[1],
        volume: 0.95,
        pan: 0,
        mute: false,
        solo: false,
        armed: false,
        instrument: 'sampler',
        synthParams: { ...DEFAULT_SYNTH_PARAMS },
        bass808Params: { ...DEFAULT_808_PARAMS },
        fx: { ...DEFAULT_TRACK_FX, vocalPreset: 'broadcast' },
        clips: [],
      },
      ...base.tracks.slice(0, 2),
    ],
  };
}

export const TemplatesModal: React.FC<TemplatesModalProps> = ({
  project,
  onClose,
  onLoadProject,
  onNotify,
}) => {
  const fileRef = useRef<HTMLInputElement>(null);

  const exportJson = () => {
    const blob = new Blob([JSON.stringify(project, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${project.name.replace(/[^a-z0-9-_]+/gi, '_')}.prodbooth.json`;
    a.click();
    URL.revokeObjectURL(url);
    onNotify('Exported ProdBooth project backup (.json)');
  };

  const importJson = async (file: File) => {
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as StudioProject;
      if (!parsed || !Array.isArray(parsed.tracks)) throw new Error('Invalid');
      onLoadProject(parsed);
      onNotify(`Loaded project "${parsed.name}"`);
      onClose();
    } catch {
      onNotify('Invalid .prodbooth.json project file.');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="w-full max-w-3xl rounded-2xl border border-slate-800 bg-[#111520] p-5 text-xs text-slate-200 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-violet-400" />
            <h2 className="text-sm font-bold text-white">Studio Templates, Backup & Shortcuts</h2>
          </div>
          <button onClick={onClose} className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white">
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Starter Templates */}
        <div className="mt-4">
          <div className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-400">
            Start From Studio Template
          </div>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            {[
              { id: 'demo' as const, title: 'Midnight Pocket Demo', sub: '124 BPM • C Min • 5 Tracks' },
              { id: 'trap' as const, title: 'Atlanta 808 Trap', sub: '140 BPM • Club Punch Master' },
              { id: 'lofi' as const, title: 'Kyoto Rain Lo-Fi', sub: '84 BPM • Tape Cassette' },
              { id: 'afro' as const, title: 'Lagos Afrobeats', sub: '108 BPM • Log Drum Pocket' },
              { id: 'podcast' as const, title: 'Podcast + Intro Beat', sub: '95 BPM • Broadcast Vocal EQ' },
              { id: 'blank' as const, title: 'Blank 4-Track Studio', sub: '120 BPM • Clean Slate' },
            ].map((t) => (
              <button
                key={t.id}
                onClick={() => {
                  onLoadProject(makeTemplate(t.id));
                  onNotify(`Loaded template: ${t.title}`);
                  onClose();
                }}
                className="rounded-xl border border-slate-800 bg-[#0b0d12] p-3 text-left transition hover:border-violet-500/60 hover:bg-[#161b2a]"
              >
                <div className="font-bold text-white">{t.title}</div>
                <div className="mt-0.5 text-[11px] text-cyan-300">{t.sub}</div>
              </button>
            ))}
          </div>
        </div>

        {/* Backup / Restore + Shortcuts */}
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="rounded-xl border border-slate-800 bg-[#0b0d12] p-3">
            <div className="flex items-center gap-1.5 font-bold text-white">
              <FileJson className="h-4 w-4 text-emerald-400" /> Project Backup & Restore
            </div>
            <p className="mt-1 text-[11px] text-slate-400">
              Save or share your entire multitrack project as a portable JSON file.
            </p>
            <div className="mt-3 flex gap-2">
              <button
                onClick={exportJson}
                className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-emerald-600 py-1.5 font-semibold text-white hover:bg-emerald-500"
              >
                <Download className="h-3.5 w-3.5" /> Save .json
              </button>
              <button
                onClick={() => fileRef.current?.click()}
                className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 py-1.5 font-semibold text-slate-200 hover:bg-slate-700"
              >
                <Upload className="h-3.5 w-3.5" /> Open .json
              </button>
              <input
                ref={fileRef}
                type="file"
                accept=".json,application/json"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void importJson(f);
                  e.target.value = '';
                }}
              />
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-[#0b0d12] p-3">
            <div className="flex items-center gap-1.5 font-bold text-white">
              <Keyboard className="h-4 w-4 text-cyan-400" /> Pro Keyboard Shortcuts
            </div>
            <div className="mt-2 space-y-1 text-[11px] text-slate-300">
              <div className="flex justify-between"><span>Play / Pause</span><kbd className="rounded bg-slate-800 px-1.5">Space</kbd></div>
              <div className="flex justify-between"><span>Undo (100 levels)</span><kbd className="rounded bg-slate-800 px-1.5">Ctrl / Cmd + Z</kbd></div>
              <div className="flex justify-between"><span>Redo</span><kbd className="rounded bg-slate-800 px-1.5">Ctrl / Cmd + Shift + Z</kbd></div>
              <div className="flex justify-between"><span>Play / Record MIDI Keys</span><kbd className="rounded bg-slate-800 px-1.5">Z–M / Q–U</kbd></div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
