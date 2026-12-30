import React, { useRef, useState } from 'react';
import { Download, Eye, Lock, Magnet, Shuffle, Sparkles, Upload, Wand2 } from 'lucide-react';
import { audioEngine } from '../audio/audioEngine';
import { exportNotesToMidiBlob, parseMidiBytes } from '../audio/midiFileCodec';
import {
  CHORD_TYPES,
  getChordNotes,
  isNoteInScale,
  midiToName,
  snapNoteToScale,
} from '../data/presets';
import {
  ArpeggiatorSettings,
  Clip,
  MidiCCPoint,
  MidiCCType,
  MidiNote,
  StudioProject,
  Track,
} from '../types/studio';

interface PianoRollViewProps {
  project: StudioProject;
  selectedTrack: Track;
  selectedClip: Clip | null;
  onUpdateClip: (trackId: string, clipId: string, patch: Partial<Clip>) => void;
  onUpdateProject: (patch: Partial<StudioProject>) => void;
  onCreateMidiClipOnTrack: (trackId: string) => void;
}

const MIN_MIDI = 36; // C2
const MAX_MIDI = 84; // C6
const PITCH_ROWS = Array.from({ length: MAX_MIDI - MIN_MIDI + 1 }, (_, i) => MAX_MIDI - i);

export const PianoRollView: React.FC<PianoRollViewProps> = ({
  project,
  selectedTrack,
  selectedClip,
  onUpdateClip,
  onUpdateProject,
  onCreateMidiClipOnTrack,
}) => {
  const [chordBuilderEnabled, setChordBuilderEnabled] = useState(false);
  const [chordType, setChordType] = useState<string>('Min7');
  const [quantizeGrid, setQuantizeGrid] = useState<number>(0.25); // 1/16
  const [showGhostNotes, setShowGhostNotes] = useState(true);
  const midiUploadRef = useRef<HTMLInputElement | null>(null);
  const [bottomLane, setBottomLane] = useState<'velocity' | 'cc'>('velocity');
  const [activeCC, setActiveCC] = useState<MidiCCType>('cutoff');

  const midiClip =
    selectedClip && selectedClip.kind === 'midi'
      ? selectedClip
      : selectedTrack.clips.find((c) => c.kind === 'midi') ?? null;

  if (!midiClip) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 bg-[#0e1119] p-6 text-center">
        <p className="text-sm text-slate-300">
          No MIDI clip selected on <span className="font-semibold text-white">{selectedTrack.name}</span>.
        </p>
        <button
          onClick={() => onCreateMidiClipOnTrack(selectedTrack.id)}
          className="rounded-lg bg-violet-600 px-4 py-2 text-xs font-semibold text-white hover:bg-violet-500"
        >
          + Create 4-Bar MIDI Clip on {selectedTrack.name}
        </button>
      </div>
    );
  }

  const notes = midiClip.notes ?? [];
  const ghostNotes = showGhostNotes
    ? project.tracks
        .filter((t) => t.id !== selectedTrack.id)
        .flatMap((t) =>
          t.clips
            .filter((c) => c.kind === 'midi' && c.notes)
            .flatMap((c) =>
              (c.notes ?? []).map((n) => ({
                ...n,
                trackColor: t.color,
                trackName: t.name,
              }))
            )
        )
    : [];
  const ccPoints = midiClip.ccPoints ?? [];
  const beats = Math.max(4, Math.ceil(midiClip.durationBeats));
  const stepWidth = 22; // per 1/4 of a beat (16th note)
  const totalCols = beats * 4;
  const rowHeight = 16;

  const auditionPitch = (midi: number) => {
    const ctx = audioEngine.ensureContext();
    audioEngine.playInstrumentNote(
      ctx,
      audioEngine.getDestination(),
      selectedTrack.instrument === 'drums' ? 'synth' : selectedTrack.instrument,
      midi,
      100,
      ctx.currentTime,
      0.35,
      selectedTrack.synthParams,
      selectedTrack.bass808Params,
      selectedTrack.sampleBufferId
    );
  };

  const handleGridClick = (pitch: number, colIdx: number) => {
    const targetPitch = project.scaleLock
      ? snapNoteToScale(pitch, project.globalKey, project.globalScale)
      : pitch;
    const startBeat = colIdx * 0.25;

    // Check if clicking an existing note to remove it
    const existing = notes.find(
      (n) => n.pitch === targetPitch && startBeat >= n.startBeat && startBeat < n.startBeat + n.durationBeats
    );
    if (existing) {
      onUpdateClip(selectedTrack.id, midiClip.id, {
        notes: notes.filter((n) => n.id !== existing.id),
      });
      return;
    }

    if (chordBuilderEnabled) {
      const chordPitches = getChordNotes(targetPitch, chordType).map((p) =>
        project.scaleLock ? snapNoteToScale(p, project.globalKey, project.globalScale) : p
      );
      const added: MidiNote[] = chordPitches.map((p, i) => ({
        id: `n-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 5)}`,
        pitch: p,
        startBeat,
        durationBeats: 1,
        velocity: 92,
      }));
      added.forEach((n) => auditionPitch(n.pitch));
      onUpdateClip(selectedTrack.id, midiClip.id, { notes: [...notes, ...added] });
    } else {
      const newNote: MidiNote = {
        id: `n-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        pitch: targetPitch,
        startBeat,
        durationBeats: 0.5,
        velocity: 98,
      };
      auditionPitch(targetPitch);
      onUpdateClip(selectedTrack.id, midiClip.id, { notes: [...notes, newNote] });
    }
  };

  const handleQuantize = () => {
    const quantized = notes.map((n) => ({
      ...n,
      startBeat: Math.max(0, Math.round(n.startBeat / quantizeGrid) * quantizeGrid),
      durationBeats: Math.max(quantizeGrid, Math.round(n.durationBeats / quantizeGrid) * quantizeGrid),
    }));
    onUpdateClip(selectedTrack.id, midiClip.id, { notes: quantized });
  };

  const handleHumanize = () => {
    const humanized = notes.map((n) => ({
      ...n,
      startBeat: Math.max(0, Number((n.startBeat + (Math.random() - 0.5) * 0.06).toFixed(3))),
      velocity: Math.max(30, Math.min(127, Math.round(n.velocity + (Math.random() - 0.5) * 20))),
    }));
    onUpdateClip(selectedTrack.id, midiClip.id, { notes: humanized });
  };

  const handleArpeggiateClip = () => {
    if (notes.length === 0) return;
    const arp = project.arpeggiator;
    const stepDur = arp.rate === '1/4' ? 1 : arp.rate === '1/8' ? 0.5 : arp.rate === '1/16' ? 0.25 : 0.125;
    // Group notes by startBeat chord clusters or arp all unique pitches across clip
    const uniquePitches = Array.from(new Set(notes.map((n) => n.pitch))).sort((a, b) => a - b);
    const expanded: number[] = [];
    for (let o = 0; o < arp.octaves; o++) {
      for (const p of uniquePitches) expanded.push(p + o * 12);
    }
    let sequence = [...expanded];
    if (arp.pattern === 'down') sequence = [...expanded].reverse();
    if (arp.pattern === 'up-down' && expanded.length > 1) {
      sequence = [...expanded, ...expanded.slice(1, -1).reverse()];
    }

    const totalSteps = Math.floor(midiClip.durationBeats / stepDur);
    const newNotes: MidiNote[] = [];
    for (let i = 0; i < totalSteps; i++) {
      const pitch =
        arp.pattern === 'random'
          ? expanded[Math.floor(Math.random() * expanded.length)]
          : sequence[i % sequence.length];
      newNotes.push({
        id: `arp-${Date.now()}-${i}`,
        pitch: Math.min(MAX_MIDI, pitch),
        startBeat: i * stepDur,
        durationBeats: stepDur * 0.85,
        velocity: i % 4 === 0 ? 108 : 86,
      });
    }
    onUpdateClip(selectedTrack.id, midiClip.id, { notes: newNotes });
  };

  const handleAddCCPoint = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const beat = Math.max(0, Math.min(beats, Number(((x / (totalCols * stepWidth)) * beats).toFixed(2))));
    const value = Math.max(0, Math.min(1, Number((1 - y / rect.height).toFixed(2))));
    const newPoint: MidiCCPoint = {
      id: `cc-${Date.now()}`,
      ccType: activeCC,
      beat,
      value,
    };
    const filtered = ccPoints.filter((p) => !(p.ccType === activeCC && Math.abs(p.beat - beat) < 0.25));
    onUpdateClip(selectedTrack.id, midiClip.id, {
      ccPoints: [...filtered, newPoint].sort((a, b) => a.beat - b.beat),
    });
  };

  return (
    <div className="flex h-full flex-col bg-[#0e1119] text-slate-200">
      {/* Piano Roll Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-[#121622] px-3 py-1.5 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded bg-violet-500/20 px-2 py-0.5 font-semibold text-violet-300">
            {selectedTrack.name} — {midiClip.name}
          </span>

          {/* Scale Lock */}
          <button
            onClick={() => onUpdateProject({ scaleLock: !project.scaleLock })}
            className={`flex items-center gap-1 rounded px-2 py-1 font-semibold transition ${
              project.scaleLock
                ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/40'
                : 'bg-slate-800 text-slate-400'
            }`}
          >
            <Lock className="h-3 w-3" />
            Scale Lock ({project.globalKey} {project.globalScale})
          </button>

          {/* Ghost Notes (FL Studio 2026 workflow) */}
          <button
            onClick={() => setShowGhostNotes((v) => !v)}
            className={`flex items-center gap-1 rounded px-2 py-1 font-semibold transition ${
              showGhostNotes
                ? 'bg-violet-500/20 text-violet-300 ring-1 ring-violet-500/40'
                : 'bg-slate-800 text-slate-400'
            }`}
            title="Show Ghost Notes from other MIDI tracks"
          >
            <Eye className="h-3 w-3" />
            Ghost Notes
          </button>

          {/* Chord Builder */}
          <div className="flex items-center gap-1 rounded border border-slate-700 bg-[#0b0d12] px-1.5 py-0.5">
            <button
              onClick={() => setChordBuilderEnabled((v) => !v)}
              className={`flex items-center gap-1 rounded px-2 py-0.5 font-semibold ${
                chordBuilderEnabled ? 'bg-cyan-500 text-slate-950' : 'text-slate-300 hover:text-white'
              }`}
            >
              <Sparkles className="h-3 w-3" /> Chord Builder
            </button>
            <select
              value={chordType}
              onChange={(e) => setChordType(e.target.value)}
              className="bg-transparent text-xs text-cyan-300 outline-none cursor-pointer"
            >
              {Object.keys(CHORD_TYPES).map((ct) => (
                <option key={ct} value={ct} className="bg-slate-900">{ct}</option>
              ))}
            </select>
          </div>

          {/* Quantize & Humanize */}
          <div className="flex items-center gap-1">
            <select
              value={quantizeGrid}
              onChange={(e) => setQuantizeGrid(Number(e.target.value))}
              className="rounded border border-slate-700 bg-[#0b0d12] px-1.5 py-1 text-[11px] text-slate-300 outline-none"
            >
              <option value={1}>1/4</option>
              <option value={0.5}>1/8</option>
              <option value={0.25}>1/16</option>
              <option value={0.125}>1/32</option>
            </select>
            <button
              onClick={handleQuantize}
              className="flex items-center gap-1 rounded border border-slate-700 bg-slate-800 px-2 py-1 text-[11px] hover:bg-slate-700"
            >
              <Magnet className="h-3 w-3 text-cyan-400" /> Quantize
            </button>
            <button
              onClick={handleHumanize}
              className="flex items-center gap-1 rounded border border-slate-700 bg-slate-800 px-2 py-1 text-[11px] hover:bg-slate-700"
            >
              <Shuffle className="h-3 w-3 text-emerald-400" /> Humanize
            </button>

            <input
              ref={midiUploadRef}
              type="file"
              accept=".mid,.midi"
              className="hidden"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (!f) return;
                const parsed = parseMidiBytes(new Uint8Array(await f.arrayBuffer()));
                const importedNotes = parsed.tracks.flatMap((t) => t.notes);
                if (importedNotes.length > 0) {
                  const maxBeat = Math.max(
                    midiClip.durationBeats,
                    ...importedNotes.map((n) => n.startBeat + n.durationBeats)
                  );
                  onUpdateClip(selectedTrack.id, midiClip.id, {
                    notes: importedNotes,
                    durationBeats: Math.ceil(maxBeat / 4) * 4,
                  });
                }
              }}
            />
            <button
              onClick={() => midiUploadRef.current?.click()}
              className="flex items-center gap-1 rounded border border-slate-700 bg-slate-800 px-2 py-1 text-[11px] hover:bg-slate-700"
              title="Import Standard MIDI (.mid) into current clip"
            >
              <Upload className="h-3 w-3 text-cyan-300" /> Import .mid
            </button>
            <button
              onClick={() => {
                const blob = exportNotesToMidiBlob(notes, project.bpm, midiClip.name);
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `${midiClip.name.replace(/[^a-z0-9-_]+/gi, '_')}.mid`;
                a.click();
                URL.revokeObjectURL(url);
              }}
              className="flex items-center gap-1 rounded border border-violet-500/40 bg-violet-500/15 px-2 py-1 text-[11px] font-semibold text-violet-200 hover:bg-violet-500/25"
              title="Export clip as Standard MIDI (.mid)"
            >
              <Download className="h-3 w-3" /> Export .mid
            </button>
          </div>
        </div>

        {/* Arpeggiator */}
        <div className="flex flex-wrap items-center gap-1.5 rounded border border-slate-700 bg-[#0b0d12] px-2 py-0.5">
          <Wand2 className="h-3.5 w-3.5 text-pink-400" />
          <span className="text-[11px] font-semibold text-pink-300">Arp:</span>
          <select
            value={project.arpeggiator.rate}
            onChange={(e) =>
              onUpdateProject({
                arpeggiator: { ...project.arpeggiator, rate: e.target.value as ArpeggiatorSettings['rate'] },
              })
            }
            className="bg-transparent text-[11px] text-slate-200 outline-none"
          >
            <option value="1/4" className="bg-slate-900">1/4</option>
            <option value="1/8" className="bg-slate-900">1/8</option>
            <option value="1/16" className="bg-slate-900">1/16</option>
            <option value="1/32" className="bg-slate-900">1/32</option>
          </select>
          <select
            value={project.arpeggiator.pattern}
            onChange={(e) =>
              onUpdateProject({
                arpeggiator: {
                  ...project.arpeggiator,
                  pattern: e.target.value as ArpeggiatorSettings['pattern'],
                },
              })
            }
            className="bg-transparent text-[11px] text-slate-200 outline-none"
          >
            <option value="up" className="bg-slate-900">Up</option>
            <option value="down" className="bg-slate-900">Down</option>
            <option value="up-down" className="bg-slate-900">Up-Down</option>
            <option value="random" className="bg-slate-900">Random</option>
          </select>
          <select
            value={project.arpeggiator.octaves}
            onChange={(e) =>
              onUpdateProject({
                arpeggiator: { ...project.arpeggiator, octaves: Number(e.target.value) as 1 | 2 | 3 },
              })
            }
            className="bg-transparent text-[11px] text-slate-200 outline-none"
          >
            <option value={1} className="bg-slate-900">1 Oct</option>
            <option value={2} className="bg-slate-900">2 Oct</option>
            <option value={3} className="bg-slate-900">3 Oct</option>
          </select>
          <button
            onClick={handleArpeggiateClip}
            className="rounded bg-pink-600 px-2 py-0.5 text-[10px] font-semibold text-white hover:bg-pink-500"
          >
            Arpeggiate Notes
          </button>
        </div>
      </div>

      {/* Piano Grid */}
      <div className="flex flex-1 overflow-auto">
        {/* Piano Keys */}
        <div className="sticky left-0 z-10 w-16 shrink-0 border-r border-slate-800 bg-[#141824]">
          {PITCH_ROWS.map((midi) => {
            const name = midiToName(midi);
            const isSharp = name.includes('#');
            const inScale = isNoteInScale(midi, project.globalKey, project.globalScale);
            return (
              <button
                key={midi}
                onMouseDown={() => auditionPitch(midi)}
                className={`flex w-full items-center justify-between border-b border-slate-800/80 px-1.5 text-[10px] font-mono transition hover:bg-violet-500/30 ${
                  isSharp ? 'bg-[#0c0e14] text-slate-400' : 'bg-[#1a1f2e] text-slate-200'
                }`}
                style={{ height: `${rowHeight}px` }}
              >
                <span>{name}</span>
                {inScale && <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />}
              </button>
            );
          })}
        </div>

        {/* Note Grid */}
        <div className="relative" style={{ width: `${totalCols * stepWidth}px` }}>
          {PITCH_ROWS.map((midi) => {
            const inScale = isNoteInScale(midi, project.globalKey, project.globalScale);
            const isC = midi % 12 === 0;
            return (
              <div
                key={midi}
                className={`flex border-b ${
                  isC ? 'border-slate-700' : 'border-slate-800/50'
                } ${inScale ? 'bg-[#121726]' : 'bg-[#0a0c12] opacity-75'}`}
                style={{ height: `${rowHeight}px` }}
              >
                {Array.from({ length: totalCols }, (_, colIdx) => (
                  <div
                    key={colIdx}
                    onClick={() => handleGridClick(midi, colIdx)}
                    className={`h-full shrink-0 cursor-crosshair border-r ${
                      colIdx % 4 === 0 ? 'border-slate-700/70' : 'border-slate-800/40'
                    } hover:bg-violet-500/20`}
                    style={{ width: `${stepWidth}px` }}
                  />
                ))}
              </div>
            );
          })}

          {/* Render Ghost Notes from Other Tracks */}
          {ghostNotes.map((g, idx) => {
            const rowIdx = MAX_MIDI - g.pitch;
            if (rowIdx < 0 || rowIdx >= PITCH_ROWS.length) return null;
            return (
              <div
                key={`ghost-${g.id}-${idx}`}
                className="pointer-events-none absolute rounded-sm border border-slate-500/30 bg-slate-400/15"
                style={{
                  top: `${rowIdx * rowHeight + 2}px`,
                  left: `${g.startBeat * 4 * stepWidth}px`,
                  width: `${Math.max(10, g.durationBeats * 4 * stepWidth - 1)}px`,
                  height: `${rowHeight - 4}px`,
                }}
              />
            );
          })}

          {/* Render Placed MIDI Notes */}
          {notes.map((note) => {
            const rowIdx = MAX_MIDI - note.pitch;
            if (rowIdx < 0 || rowIdx >= PITCH_ROWS.length) return null;
            return (
              <div
                key={note.id}
                onClick={(e) => {
                  e.stopPropagation();
                  onUpdateClip(selectedTrack.id, midiClip.id, {
                    notes: notes.filter((n) => n.id !== note.id),
                  });
                }}
                className="absolute flex cursor-pointer items-center justify-between rounded-sm border border-cyan-200/80 bg-gradient-to-r from-violet-500 to-cyan-500 px-1 text-[9px] font-bold text-white shadow hover:brightness-110"
                style={{
                  top: `${rowIdx * rowHeight + 1}px`,
                  left: `${note.startBeat * 4 * stepWidth}px`,
                  width: `${Math.max(12, note.durationBeats * 4 * stepWidth - 1)}px`,
                  height: `${rowHeight - 2}px`,
                  opacity: 0.45 + (note.velocity / 127) * 0.55,
                }}
                title={`${midiToName(note.pitch)} • Vel ${note.velocity} (click to remove)`}
              >
                <span className="truncate">{midiToName(note.pitch)}</span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Bottom Lane: Velocity & MIDI CC Automation */}
      <div className="border-t border-slate-800 bg-[#10131c]">
        <div className="flex items-center justify-between border-b border-slate-800 px-3 py-1 text-[11px]">
          <div className="flex items-center gap-2">
            <button
              onClick={() => setBottomLane('velocity')}
              className={`rounded px-2 py-0.5 font-semibold ${
                bottomLane === 'velocity' ? 'bg-violet-600 text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              Velocity Lane
            </button>
            <button
              onClick={() => setBottomLane('cc')}
              className={`rounded px-2 py-0.5 font-semibold ${
                bottomLane === 'cc' ? 'bg-cyan-600 text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              MIDI CC Automation
            </button>
            {bottomLane === 'cc' && (
              <select
                value={activeCC}
                onChange={(e) => setActiveCC(e.target.value as MidiCCType)}
                className="rounded border border-slate-700 bg-slate-900 px-2 py-0.5 text-[11px] text-cyan-300 outline-none"
              >
                <option value="cutoff">Filter Cutoff (CC 74)</option>
                <option value="vibrato">Vibrato / Mod (CC 1)</option>
                <option value="expression">Expression (CC 11)</option>
              </select>
            )}
          </div>
          <span className="text-slate-500">
            {bottomLane === 'velocity'
              ? 'Click any velocity bar to adjust note dynamics'
              : 'Click anywhere in the automation lane to add CC curve points'}
          </span>
        </div>

        <div className="h-16 overflow-x-auto px-16 py-1">
          {bottomLane === 'velocity' ? (
            <div className="relative h-full bg-[#0b0d12] rounded" style={{ width: `${totalCols * stepWidth}px` }}>
              {notes.map((n) => (
                <div
                  key={n.id}
                  onClick={(e) => {
                    const rect = e.currentTarget.parentElement!.getBoundingClientRect();
                    const relY = e.clientY - rect.top;
                    const nextVel = Math.max(15, Math.min(127, Math.round((1 - relY / rect.height) * 127)));
                    onUpdateClip(selectedTrack.id, midiClip.id, {
                      notes: notes.map((item) => (item.id === n.id ? { ...item, velocity: nextVel } : item)),
                    });
                  }}
                  className="absolute bottom-0 w-2.5 cursor-ns-resize rounded-t bg-violet-500/80 hover:bg-cyan-400"
                  style={{
                    left: `${n.startBeat * 4 * stepWidth}px`,
                    height: `${Math.max(12, (n.velocity / 127) * 100)}%`,
                  }}
                  title={`Velocity: ${n.velocity}`}
                />
              ))}
            </div>
          ) : (
            <div
              onClick={handleAddCCPoint}
              className="relative h-full cursor-crosshair rounded bg-[#0b0d12]"
              style={{ width: `${totalCols * stepWidth}px` }}
            >
              {ccPoints
                .filter((p) => p.ccType === activeCC)
                .map((pt) => (
                  <div
                    key={pt.id}
                    className="absolute h-2.5 w-2.5 -translate-x-1/2 translate-y-1/2 rounded-full border border-white bg-cyan-400"
                    style={{
                      left: `${(pt.beat / beats) * 100}%`,
                      bottom: `${pt.value * 100}%`,
                    }}
                    title={`Beat ${pt.beat}: ${Math.round(pt.value * 100)}%`}
                  />
                ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
