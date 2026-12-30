import React, { useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Copy,
  FileAudio,
  Layers,
  Library,
  Mic,
  Music,
  Plus,
  Scissors,
  Trash2,
  TrendingUp,
} from 'lucide-react';
import { INSTRUMENTS } from '../data/presets';
import {
  Clip,
  InstrumentType,
  SnapResolution,
  StudioProject,
  Track,
  TrackAutomationParam,
  TrackType,
} from '../types/studio';

interface TimelineArrangementProps {
  project: StudioProject;
  playheadBeat: number;
  selectedTrackId: string;
  selectedClipId: string | null;
  copiedClip: Clip | null;
  showLoopBrowser?: boolean;
  onToggleLoopBrowser?: () => void;
  onSelectTrack: (trackId: string) => void;
  onSelectClip: (clipId: string | null, trackId?: string) => void;
  onSeek: (beat: number) => void;
  onAddTrack: (type: TrackType) => void;
  onDuplicateTrack: (trackId: string) => void;
  onUpdateTrack: (trackId: string, patch: Partial<Track>) => void;
  onDeleteTrack: (trackId: string) => void;
  onAddMidiClip: (trackId: string) => void;
  onAddPatternClip: (trackId: string, patternId: string) => void;
  onUploadAudioToTrack: (trackId: string, file: File) => void;
  onImportInstrumental: (file: File) => void;
  isProSubscriber: boolean;
  onUpdateClip: (trackId: string, clipId: string, patch: Partial<Clip>) => void;
  onReverseAudioClip: (trackId: string, clipId: string) => void;
  onWarpAudioClip?: (trackId: string, clipId: string, pitchSemitones: number, targetBpm?: number) => void;
  onStretchAudioClip?: (trackId: string, clipId: string, newDurationBeats: number) => void;
  onTranscribeClipToMidi?: (clip: Clip) => void;
  onSplitClipAtPlayhead: (trackId: string, clipId: string) => void;
  onDuplicateClip: (trackId: string, clipId: string) => void;
  onCopyClip: (clip: Clip) => void;
  onPasteClip: (trackId: string) => void;
  onDeleteClip: (trackId: string, clipId: string) => void;
  onUpdateLoopRange: (startBeat: number, endBeat: number) => void;
  onAddTempoPoint: (beat: number, bpm: number) => void;
  onRemoveTempoPoint: (id: string) => void;
}

function getSnapStep(snap: SnapResolution): number {
  switch (snap) {
    case 'bar':
      return 4;
    case 'beat':
      return 1;
    case '1/8':
      return 0.5;
    case '1/16':
      return 0.25;
    case '1/32':
      return 0.125;
  }
}

export const TimelineArrangement: React.FC<TimelineArrangementProps> = ({
  project,
  playheadBeat,
  selectedTrackId,
  selectedClipId,
  copiedClip,
  showLoopBrowser = false,
  onToggleLoopBrowser,
  onSelectTrack,
  onSelectClip,
  onSeek,
  onAddTrack,
  onDuplicateTrack,
  onUpdateTrack,
  onDeleteTrack,
  onAddMidiClip,
  onAddPatternClip,
  onUploadAudioToTrack,
  onImportInstrumental,
  isProSubscriber,
  onUpdateClip,
  onReverseAudioClip,
  onWarpAudioClip,
  onStretchAudioClip,
  onTranscribeClipToMidi,
  onSplitClipAtPlayhead,
  onDuplicateClip,
  onCopyClip,
  onPasteClip,
  onDeleteClip,
  onUpdateLoopRange,
  onAddTempoPoint,
  onRemoveTempoPoint,
}) => {
  const [pxPerBeat, setPxPerBeat] = useState(32);
  const [showTempoLane, setShowTempoLane] = useState(false);
  const [autoTrackMap, setAutoTrackMap] = useState<Record<string, boolean>>({});
  const [autoParamMap, setAutoParamMap] = useState<Record<string, TrackAutomationParam>>({});
  const [newTrackType, setNewTrackType] = useState<TrackType>('instrument');
  const [stretchTool, setStretchTool] = useState(false);
  const [dragState, setDragState] = useState<{
    trackId: string;
    clipId: string;
    mode: 'move' | 'resize' | 'stretch';
    startX: number;
    origBeat: number;
    origDur: number;
    latestDur?: number;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const instrumentalInputRef = useRef<HTMLInputElement>(null);
  const [dragOverTrackId, setDragOverTrackId] = useState<string | null>(null);
  const maxTracks = isProSubscriber ? 128 : 32;
  const beatsPerBar = project.timeSignature === '3/4' ? 3 : project.timeSignature === '6/8' ? 6 : project.timeSignature === '7/8' ? 7 : 4;
  let maxClipEndBeat = project.loopEnabled ? project.loopEndBeat : 64;
  for (const t of project.tracks) {
    for (const c of t.clips) {
      maxClipEndBeat = Math.max(maxClipEndBeat, c.startBeat + c.durationBeats);
    }
  }
  const totalBars = Math.max(16, Math.ceil((maxClipEndBeat + beatsPerBar * 2) / beatsPerBar));
  const totalBeats = totalBars * beatsPerBar;
  const timelineWidth = totalBeats * pxPerBeat;

  const snapStep = getSnapStep(project.snapResolution);
  const snapBeat = (b: number) => Math.max(0, Math.round(b / snapStep) * snapStep);

  const selectedTrack = project.tracks.find((t) => t.id === selectedTrackId) ?? project.tracks[0];
  let selectedClip: Clip | null = null;
  for (const t of project.tracks) {
    const found = t.clips.find((c) => c.id === selectedClipId);
    if (found) {
      selectedClip = found;
      break;
    }
  }

  const handleRulerMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const rawBeat = x / pxPerBeat;
    onSeek(snapBeat(rawBeat));
  };

  const handleTimelineMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!dragState) return;
    const deltaBeats = (e.clientX - dragState.startX) / pxPerBeat;
    if (dragState.mode === 'move') {
      const nextStart = snapBeat(dragState.origBeat + deltaBeats);
      onUpdateClip(dragState.trackId, dragState.clipId, { startBeat: nextStart });
    } else if (dragState.mode === 'stretch') {
      const nextDur = Math.max(0.5, Math.min(dragState.origDur * 2, snapBeat(dragState.origDur + deltaBeats)));
      dragState.latestDur = nextDur;
      onUpdateClip(dragState.trackId, dragState.clipId, { durationBeats: nextDur });
    } else {
      const nextDur = Math.max(snapStep, snapBeat(dragState.origDur + deltaBeats));
      onUpdateClip(dragState.trackId, dragState.clipId, { durationBeats: nextDur });
    }
  };

  const handleTimelineMouseUp = () => {
    if (dragState?.mode === 'stretch' && dragState.latestDur && onStretchAudioClip) {
      onStretchAudioClip(dragState.trackId, dragState.clipId, dragState.latestDur);
    }
    if (dragState) setDragState(null);
  };

  return (
    <div
      className="flex flex-col border-b border-[#252832] bg-[#141519]"
      onMouseMove={handleTimelineMouseMove}
      onMouseUp={handleTimelineMouseUp}
      onMouseLeave={handleTimelineMouseUp}
    >
      {/* Slim BandLab Arrangement Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#232630] bg-[#191b22] px-3 py-1 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          {onToggleLoopBrowser && (
            <button
              type="button"
              onClick={onToggleLoopBrowser}
              className={`flex items-center gap-1 rounded border px-2 py-1 text-[11px] font-medium transition ${
                showLoopBrowser
                  ? 'border-zinc-500 bg-[#2a2e39] text-white'
                  : 'border-[#2b2f3a] bg-[#121419] text-zinc-300 hover:border-zinc-500 hover:text-white'
              }`}
              title="Toggle BandLab-style Sounds & Loops Browser"
            >
              <Library className="h-3.5 w-3.5 text-zinc-400" />
              <span>Sounds</span>
            </button>
          )}

          <div className="flex items-center overflow-hidden rounded border border-[#2b2f3a] bg-[#121419]">
            <select
              value={newTrackType}
              onChange={(e) => setNewTrackType(e.target.value as TrackType)}
              className="bg-transparent px-2 py-1 text-[11px] text-zinc-300 outline-none cursor-pointer"
            >
              <option value="instrument" className="bg-zinc-900">Instrument</option>
              <option value="midi" className="bg-zinc-900">MIDI</option>
              <option value="audio" className="bg-zinc-900">Voice / Mic</option>
              <option value="bus" className="bg-zinc-900">Bus</option>
            </select>
            <button
              onClick={() => onAddTrack(newTrackType)}
              disabled={project.tracks.length >= maxTracks}
              className="flex items-center gap-1 border-l border-[#2b2f3a] bg-[#242833] px-2.5 py-1 text-[11px] font-medium text-zinc-100 hover:bg-[#2f3442] disabled:opacity-40"
              title={`Add Track (${project.tracks.length}/${maxTracks})`}
            >
              <Plus className="h-3 w-3" />
              Add Track
            </button>
          </div>

          <button
            onClick={() => instrumentalInputRef.current?.click()}
            className="flex items-center gap-1 rounded border border-[#2b2f3a] bg-[#121419] px-2 py-1 text-[11px] text-zinc-300 hover:border-zinc-500 hover:text-white"
            title="Import MP3/WAV Beat or Instrumental onto its own track"
          >
            <FileAudio className="h-3 w-3 text-zinc-400" />
            Import Beat
          </button>
          <input
            ref={instrumentalInputRef}
            type="file"
            accept="audio/*,.mp3,.wav,.m4a,.ogg,.flac,.aac"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) onImportInstrumental(file);
              e.target.value = '';
            }}
          />

          {selectedTrack && (
            <>
              <button
                onClick={() =>
                  selectedTrack.instrument === 'drums'
                    ? onAddPatternClip(selectedTrack.id, project.activePatternId)
                    : onAddMidiClip(selectedTrack.id)
                }
                className="flex items-center gap-1 rounded border border-[#2b2f3a] bg-[#121419] px-2 py-1 text-[11px] text-zinc-300 hover:border-zinc-500 hover:text-white"
              >
                <Plus className="h-3 w-3 text-zinc-400" />
                {selectedTrack.instrument === 'drums' ? 'Add Pattern' : 'New Clip'}
              </button>

              <button
                onClick={() => fileInputRef.current?.click()}
                className="flex items-center gap-1 rounded border border-[#2b2f3a] bg-[#121419] px-2 py-1 text-[11px] text-zinc-300 hover:border-zinc-500 hover:text-white"
                title={`Import audio clip onto ${selectedTrack.name}`}
              >
                <FileAudio className="h-3 w-3 text-zinc-400" />
                Audio
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="audio/*,.mp3,.wav,.m4a,.ogg,.flac,.aac"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file && selectedTrack) onUploadAudioToTrack(selectedTrack.id, file);
                  e.target.value = '';
                }}
              />
            </>
          )}

          {copiedClip && selectedTrack && (
            <button
              onClick={() => onPasteClip(selectedTrack.id)}
              className="rounded border border-[#3a404f] bg-[#252934] px-2 py-1 text-[11px] text-zinc-200 hover:bg-[#303543]"
            >
              Paste Clip
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="hidden md:flex items-center gap-1 rounded border border-[#2b2f3a] bg-[#121419] px-2 py-0.5 text-[10px] text-zinc-400 tabular-nums">
            <span className="font-medium text-zinc-300">Loop</span>
            <input
              type="number"
              min={1}
              max={totalBars}
              value={Math.floor(project.loopStartBeat / beatsPerBar) + 1}
              onChange={(e) => {
                const startB = Math.max(0, (Number(e.target.value) - 1) * beatsPerBar);
                onUpdateLoopRange(startB, Math.max(startB + beatsPerBar, project.loopEndBeat));
              }}
              className="w-7 bg-transparent text-center text-zinc-200 outline-none"
            />
            <span>–</span>
            <input
              type="number"
              min={2}
              max={totalBars + 1}
              value={Math.max(2, Math.round(project.loopEndBeat / beatsPerBar) + 1)}
              onChange={(e) => {
                const endB = Math.max(project.loopStartBeat + beatsPerBar, (Number(e.target.value) - 1) * beatsPerBar);
                onUpdateLoopRange(project.loopStartBeat, endB);
              }}
              className="w-7 bg-transparent text-center text-zinc-200 outline-none"
            />
          </div>
          <button
            onClick={() => setShowTempoLane((v) => !v)}
            className={`flex items-center gap-1 rounded border px-2 py-1 text-[11px] font-medium transition ${
              showTempoLane
                ? 'border-[#ff922b]/50 bg-[#ff922b]/15 text-[#ff922b]'
                : 'border-[#2b2f3a] bg-[#121419] text-zinc-400 hover:text-white'
            }`}
          >
            <TrendingUp className="h-3 w-3" />
            Tempo
          </button>
          <div className="flex items-center gap-1.5 text-[10px] text-zinc-400">
            <span>Zoom</span>
            <input
              type="range"
              min={16}
              max={64}
              value={pxPerBeat}
              onChange={(e) => setPxPerBeat(Number(e.target.value))}
              className="daw-slider w-16"
            />
          </div>
        </div>
      </div>

      {/* Contextual Clip Strip (Only visible when a clip is selected) */}
      {selectedClip && (
        <div className="flex flex-wrap items-center gap-1.5 border-b border-[#232630] bg-[#14161c] px-3 py-1 text-[10px] text-zinc-300">
          <span className="mr-1 font-semibold text-zinc-400 truncate max-w-[140px]">
            Region: <span className="text-zinc-100">{selectedClip.name}</span>
          </span>
          <button
            onClick={() => onSplitClipAtPlayhead(selectedClip!.trackId, selectedClip!.id)}
            className="flex items-center gap-1 rounded border border-[#2b2f3a] bg-[#1c1f27] px-2 py-0.5 hover:border-zinc-500 hover:text-white"
            title="Split clip at playhead"
          >
            <Scissors className="h-2.5 w-2.5" /> Split
          </button>
          <button
            onClick={() => onCopyClip(selectedClip!)}
            className="flex items-center gap-1 rounded border border-[#2b2f3a] bg-[#1c1f27] px-2 py-0.5 hover:border-zinc-500 hover:text-white"
          >
            <Copy className="h-2.5 w-2.5" /> Copy
          </button>
          <button
            onClick={() => onDuplicateClip(selectedClip!.trackId, selectedClip!.id)}
            className="rounded border border-[#2b2f3a] bg-[#1c1f27] px-2 py-0.5 hover:border-zinc-500 hover:text-white"
          >
            Dup
          </button>
          <label className="flex items-center gap-1 rounded border border-[#262a34] bg-[#101217] px-1.5 py-0.5 text-zinc-400 tabular-nums">
            Fade In
            <input
              type="number"
              min={0}
              max={4}
              step={0.25}
              value={selectedClip.fadeInBeats}
              onChange={(e) =>
                onUpdateClip(selectedClip!.trackId, selectedClip!.id, {
                  fadeInBeats: Math.max(0, Number(e.target.value) || 0),
                })
              }
              className="w-9 bg-transparent text-zinc-200 outline-none"
            />
          </label>
          <label className="flex items-center gap-1 rounded border border-[#262a34] bg-[#101217] px-1.5 py-0.5 text-zinc-400 tabular-nums">
            Fade Out
            <input
              type="number"
              min={0}
              max={4}
              step={0.25}
              value={selectedClip.fadeOutBeats}
              onChange={(e) =>
                onUpdateClip(selectedClip!.trackId, selectedClip!.id, {
                  fadeOutBeats: Math.max(0, Number(e.target.value) || 0),
                })
              }
              className="w-9 bg-transparent text-zinc-200 outline-none"
            />
          </label>
          {selectedClip.kind === 'audio' && selectedClip.audio && (
            <>
              <button
                onClick={() => onReverseAudioClip(selectedClip!.trackId, selectedClip!.id)}
                className={`flex items-center gap-1 rounded border px-2 py-0.5 ${
                  selectedClip.audio.reversed
                    ? 'border-[#ff922b]/50 bg-[#ff922b]/15 text-[#ff922b]'
                    : 'border-[#2b2f3a] bg-[#1c1f27] hover:border-zinc-500'
                }`}
              >
                <ArrowLeftRight className="h-2.5 w-2.5" /> Rev
              </button>
              <label className="flex items-center gap-1 rounded border border-[#262a34] bg-[#101217] px-1.5 py-0.5 text-zinc-400 tabular-nums">
                Gain
                <input
                  type="number"
                  min={0.1}
                  max={2}
                  step={0.1}
                  value={selectedClip.audio.gain}
                  onChange={(e) =>
                    onUpdateClip(selectedClip!.trackId, selectedClip!.id, {
                      audio: { ...selectedClip!.audio!, gain: Math.max(0.1, Number(e.target.value) || 1) },
                    })
                  }
                  className="w-9 bg-transparent text-zinc-200 outline-none"
                />
              </label>
              <label className="flex items-center gap-1 rounded border border-[#262a34] bg-[#101217] px-1.5 py-0.5 text-zinc-400 tabular-nums">
                Sync ms
                <input
                  type="number"
                  min={0}
                  max={2000}
                  step={5}
                  value={Math.round((selectedClip.audio.trimStartSeconds ?? 0) * 1000)}
                  onChange={(e) => {
                    const ms = Math.max(0, Math.min(2000, Number(e.target.value) || 0));
                    onUpdateClip(selectedClip!.trackId, selectedClip!.id, {
                      audio: { ...selectedClip!.audio!, trimStartSeconds: ms / 1000 },
                    });
                  }}
                  className="w-11 bg-transparent text-zinc-200 outline-none"
                />
              </label>
              <label className="flex items-center gap-1 rounded border border-[#262a34] bg-[#101217] px-1.5 py-0.5 text-zinc-400 tabular-nums">
                Pitch
                <input
                  type="number"
                  min={-12}
                  max={12}
                  step={1}
                  value={selectedClip.audio.pitchSemitones ?? 0}
                  onChange={(e) => {
                    const st = Math.max(-12, Math.min(12, Number(e.target.value) || 0));
                    if (selectedClip!.audio?.preservePitch && onWarpAudioClip) {
                      onWarpAudioClip(selectedClip!.trackId, selectedClip!.id, st);
                    } else {
                      onUpdateClip(selectedClip!.trackId, selectedClip!.id, {
                        audio: { ...selectedClip!.audio!, pitchSemitones: st },
                      });
                    }
                  }}
                  className="w-9 bg-transparent text-zinc-200 outline-none"
                />
              </label>
              {onWarpAudioClip && (
                <button
                  onClick={() =>
                    onWarpAudioClip(
                      selectedClip!.trackId,
                      selectedClip!.id,
                      selectedClip!.audio!.pitchSemitones ?? 0,
                      project.bpm
                    )
                  }
                  className="rounded border border-[#2b2f3a] bg-[#1c1f27] px-2 py-0.5 font-medium text-zinc-200 hover:border-zinc-500"
                >
                  {selectedClip.audio.detectedBpm
                    ? `Warp ${selectedClip.audio.detectedBpm}→${project.bpm}`
                    : 'Warp BPM'}
                </button>
              )}
              <button
                onClick={() => setStretchTool((s) => !s)}
                className={`rounded border px-2 py-0.5 font-medium ${
                  stretchTool
                    ? 'border-[#ff922b]/50 bg-[#ff922b]/15 text-[#ff922b]'
                    : 'border-[#2b2f3a] bg-[#1c1f27] text-zinc-300 hover:border-zinc-500'
                }`}
                title="Time-Stretch Edge (or Alt+Drag right edge)"
              >
                {stretchTool ? 'Stretch: ON' : 'Stretch'}
              </button>
              {onTranscribeClipToMidi && (
                <button
                  onClick={() => onTranscribeClipToMidi(selectedClip!)}
                  className="rounded border border-[#2b2f3a] bg-[#1c1f27] px-2 py-0.5 font-medium text-zinc-200 hover:border-zinc-500"
                >
                  Audio→MIDI
                </button>
              )}
              {selectedClip.takes && selectedClip.takes.length > 1 && (
                <div className="flex items-center gap-1 rounded border border-[#2b2f3a] bg-[#1c1f27] px-1.5 py-0.5">
                  <span className="text-zinc-400">Takes:</span>
                  {selectedClip.takes.map((take, tidx) => {
                    const isActive = take.id === selectedClip!.activeTakeId;
                    return (
                      <button
                        key={take.id}
                        onClick={() =>
                          onUpdateClip(selectedClip!.trackId, selectedClip!.id, {
                            activeTakeId: take.id,
                            audio: { ...take.audio },
                            durationBeats: Math.max(
                              0.5,
                              Number(
                                (
                                  ((take.audio.durationSeconds - take.audio.trimStartSeconds) * project.bpm) /
                                  60
                                ).toFixed(2)
                              )
                            ),
                          })
                        }
                        className={`rounded px-1.5 py-0.5 font-semibold ${
                          isActive ? 'bg-zinc-200 text-zinc-950' : 'text-zinc-400 hover:text-white'
                        }`}
                      >
                        T{tidx + 1}
                      </button>
                    );
                  })}
                </div>
              )}
            </>
          )}
          <button
            onClick={() => onDeleteClip(selectedClip!.trackId, selectedClip!.id)}
            className="ml-auto rounded border border-[#2b2f3a] bg-[#1c1f27] p-1 text-zinc-400 hover:border-red-500/50 hover:text-red-400"
            title="Delete selected clip"
          >
            <Trash2 className="h-3 w-3" />
          </button>
        </div>
      )}

      {/* Main Scrollable Multitrack Grid */}
      <div className="flex max-h-[340px] overflow-auto">
        {/* Sticky BandLab-Style Track Headers */}
        <div className="sticky left-0 z-20 w-64 shrink-0 border-r border-[#252832] bg-[#181a20]">
          <div className="flex h-6 items-center justify-between border-b border-[#252832] bg-[#1d2028] px-3 text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
            <span>Tracks ({project.tracks.length})</span>
            <span>M · S · R</span>
          </div>

          {showTempoLane && (
            <div className="flex h-11 items-center justify-between border-b border-[#252832] bg-[#1b1e26] px-3 text-[11px] text-[#ff922b]">
              <span className="flex items-center gap-1.5 font-medium">
                <TrendingUp className="h-3.5 w-3.5" /> Tempo
              </span>
              <button
                onClick={() => onAddTempoPoint(Math.round(playheadBeat), project.bpm)}
                className="rounded border border-[#ff922b]/30 bg-[#ff922b]/10 px-1.5 py-0.5 text-[10px] hover:bg-[#ff922b]/20"
              >
                + Node @ {Math.round(playheadBeat)}
              </button>
            </div>
          )}

          {project.tracks.map((track) => {
            const isSelected = track.id === selectedTrackId;
            return (
              <div
                key={track.id}
                onClick={() => onSelectTrack(track.id)}
                className={`group relative flex h-20 cursor-pointer flex-col justify-between border-b border-[#232630] pl-3 pr-2 py-1.5 transition ${
                  isSelected ? 'bg-[#21242d]' : 'bg-[#181a20] hover:bg-[#1d2028]'
                }`}
              >
                {/* BandLab solid colored left track edge */}
                <div
                  className="absolute inset-y-0 left-0 w-1"
                  style={{ backgroundColor: track.color }}
                />

                {/* Row 1: Icon + Name + M / S / R */}
                <div className="flex items-center justify-between gap-1">
                  <div className="flex items-center gap-1.5 min-w-0">
                    {track.type === 'audio' ? (
                      <Mic className="h-3 w-3 shrink-0 text-zinc-400" />
                    ) : track.type === 'bus' ? (
                      <Layers className="h-3 w-3 shrink-0 text-zinc-400" />
                    ) : (
                      <Music className="h-3 w-3 shrink-0 text-zinc-400" />
                    )}
                    <input
                      value={track.name}
                      onChange={(e) => onUpdateTrack(track.id, { name: e.target.value })}
                      onClick={(e) => e.stopPropagation()}
                      className="min-w-0 truncate bg-transparent text-xs font-semibold text-zinc-100 outline-none focus:underline"
                    />
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onUpdateTrack(track.id, { mute: !track.mute });
                      }}
                      className={`h-5 w-5 rounded text-[9px] font-bold transition ${
                        track.mute ? 'bg-[#ff922b] text-zinc-950' : 'bg-[#262a34] text-zinc-400 hover:text-white'
                      }`}
                      title="Mute"
                    >
                      M
                    </button>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onUpdateTrack(track.id, { solo: !track.solo });
                      }}
                      className={`h-5 w-5 rounded text-[9px] font-bold transition ${
                        track.solo ? 'bg-[#38bdf8] text-zinc-950' : 'bg-[#262a34] text-zinc-400 hover:text-white'
                      }`}
                      title="Solo"
                    >
                      S
                    </button>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onUpdateTrack(track.id, { armed: !track.armed });
                      }}
                      className={`h-5 w-5 rounded text-[9px] font-bold transition ${
                        track.armed ? 'bg-[#e53935] text-white' : 'bg-[#262a34] text-zinc-400 hover:text-white'
                      }`}
                      title="Arm for Recording"
                    >
                      R
                    </button>
                  </div>
                </div>

                {/* Row 2: Instrument + Inline Fader + Auto + Actions */}
                <div className="flex items-center justify-between gap-1.5">
                  <select
                    value={track.instrument}
                    onClick={(e) => e.stopPropagation()}
                    onChange={(e) => onUpdateTrack(track.id, { instrument: e.target.value as InstrumentType })}
                    className="max-w-[82px] truncate rounded border border-[#282c37] bg-[#121419] px-1 py-0.5 text-[10px] text-zinc-300 outline-none cursor-pointer"
                  >
                    {INSTRUMENTS.map((inst) => (
                      <option key={inst.id} value={inst.id} className="bg-zinc-900">
                        {inst.name}
                      </option>
                    ))}
                  </select>

                  <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                    <input
                      type="range"
                      min={0}
                      max={1.2}
                      step={0.02}
                      value={track.volume}
                      onChange={(e) => onUpdateTrack(track.id, { volume: Number(e.target.value) })}
                      className="daw-slider w-16"
                      title={`Volume: ${Math.round(track.volume * 100)}%`}
                    />
                    <button
                      onClick={() =>
                        setAutoTrackMap((m) => ({ ...m, [track.id]: !m[track.id] }))
                      }
                      className={`rounded px-1 py-0.5 text-[8px] font-bold ${
                        autoTrackMap[track.id]
                          ? 'bg-[#4ade80] text-zinc-950'
                          : (track.automation?.length ?? 0) > 0
                            ? 'border border-[#4ade80]/50 text-[#4ade80]'
                            : 'bg-[#262a34] text-zinc-500 hover:text-zinc-200'
                      }`}
                      title="Automation Lane"
                    >
                      AUTO
                    </button>
                    <button
                      onClick={() => onDuplicateTrack(track.id)}
                      className="hidden group-hover:inline-flex rounded p-0.5 text-zinc-500 hover:text-white"
                      title="Duplicate Track"
                    >
                      <Copy className="h-3 w-3" />
                    </button>
                    {project.tracks.length > 1 && (
                      <button
                        onClick={() => onDeleteTrack(track.id)}
                        className="hidden group-hover:inline-flex rounded p-0.5 text-zinc-600 hover:text-red-400"
                        title="Remove Track"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                </div>

                {autoTrackMap[track.id] && (
                  <div className="flex items-center justify-end gap-1" onClick={(e) => e.stopPropagation()}>
                    <select
                      value={autoParamMap[track.id] ?? 'volume'}
                      onChange={(e) =>
                        setAutoParamMap((m) => ({
                          ...m,
                          [track.id]: e.target.value as TrackAutomationParam,
                        }))
                      }
                      className="rounded border border-[#4ade80]/40 bg-[#111318] px-1 py-0 text-[9px] text-[#4ade80] outline-none"
                    >
                      <option value="volume">Vol Curve</option>
                      <option value="pan">Pan Curve</option>
                      <option value="filter">Filter Curve</option>
                      <option value="reverb">Reverb Curve</option>
                    </select>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Right Timeline Grid */}
        <div className="relative flex-1" style={{ minWidth: `${timelineWidth}px` }}>
          {/* Ruler */}
          <div
            onMouseDown={handleRulerMouseDown}
            className="sticky top-0 z-10 flex h-6 cursor-pointer items-end border-b border-[#252832] bg-[#1a1c23] select-none"
          >
            {project.loopEnabled && (
              <div
                className="pointer-events-none absolute top-0 h-1 bg-[#ff922b]"
                style={{
                  left: `${project.loopStartBeat * pxPerBeat}px`,
                  width: `${(project.loopEndBeat - project.loopStartBeat) * pxPerBeat}px`,
                }}
              />
            )}
            {project.recordingSync?.punchInEnabled && (
              <div
                className="pointer-events-none absolute bottom-0 h-1 bg-[#e53935]"
                style={{
                  left: `${(project.recordingSync.punchInBeat ?? 4) * pxPerBeat}px`,
                  width: `${Math.max(
                    1,
                    (project.recordingSync.punchOutBeat ?? 12) - (project.recordingSync.punchInBeat ?? 4)
                  ) * pxPerBeat}px`,
                }}
                title="Punch-In / Punch-Out Zone"
              />
            )}

            {Array.from({ length: totalBars }, (_, barIdx) => (
              <div
                key={barIdx}
                className="relative h-full border-l border-[#2c303b] pl-1.5 pt-0.5 text-[10px] font-mono text-zinc-400"
                style={{ width: `${beatsPerBar * pxPerBeat}px` }}
              >
                {barIdx + 1}
              </div>
            ))}
          </div>

          {showTempoLane && (
            <div className="relative h-11 border-b border-[#252832] bg-[#16181f]">
              {project.tempoAutomation.map((tp) => (
                <div
                  key={tp.id}
                  className="absolute top-2 flex items-center gap-1 rounded border border-[#ff922b]/40 bg-[#ff922b]/15 px-1.5 py-0.5 text-[10px] text-[#ff922b]"
                  style={{ left: `${tp.beat * pxPerBeat}px` }}
                >
                  <span>{tp.bpm} BPM</span>
                  {project.tempoAutomation.length > 1 && (
                    <button
                      onClick={() => onRemoveTempoPoint(tp.id)}
                      className="text-zinc-300 hover:text-white"
                    >
                      ×
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* Track Lanes */}
          {project.tracks.map((track) => {
            const isSelected = track.id === selectedTrackId;
            const isDragOver = dragOverTrackId === track.id;
            return (
              <div
                key={track.id}
                onClick={() => onSelectTrack(track.id)}
                onDragOver={(e) => {
                  e.preventDefault();
                  if (dragOverTrackId !== track.id) setDragOverTrackId(track.id);
                }}
                onDragLeave={() => {
                  if (dragOverTrackId === track.id) setDragOverTrackId(null);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOverTrackId(null);
                  const file = e.dataTransfer.files?.[0];
                  if (file) onUploadAudioToTrack(track.id, file);
                }}
                className={`relative h-20 border-b border-[#232630] transition ${
                  isDragOver
                    ? 'bg-amber-500/15 ring-1 ring-inset ring-amber-400'
                    : isSelected
                      ? 'bg-[#171920]'
                      : 'bg-[#12141a]'
                }`}
                style={{
                  backgroundImage: `linear-gradient(to right, rgba(63,70,86,0.28) 1px, transparent 1px), linear-gradient(to right, rgba(40,44,56,0.25) 1px, transparent 1px)`,
                  backgroundSize: `${beatsPerBar * pxPerBeat}px 100%, ${pxPerBeat}px 100%`,
                }}
              >
                {track.clips.map((clip) => {
                  const isClipSelected = clip.id === selectedClipId;
                  const widthPx = Math.max(24, clip.durationBeats * pxPerBeat);
                  return (
                    <div
                      key={clip.id}
                      onMouseDown={(e) => {
                        e.stopPropagation();
                        onSelectClip(clip.id, track.id);
                        setDragState({
                          trackId: track.id,
                          clipId: clip.id,
                          mode: 'move',
                          startX: e.clientX,
                          origBeat: clip.startBeat,
                          origDur: clip.durationBeats,
                        });
                      }}
                      className={`group absolute top-1 bottom-1 cursor-grab active:cursor-grabbing overflow-hidden rounded-md border transition ${
                        isClipSelected
                          ? 'border-white/90 ring-1 ring-white/25'
                          : 'border-white/10 hover:border-white/30'
                      }`}
                      style={{
                        left: `${clip.startBeat * pxPerBeat}px`,
                        width: `${widthPx}px`,
                        backgroundColor: `${clip.color}22`,
                      }}
                    >
                      {/* BandLab solid top clip bar */}
                      <div
                        className="flex items-center justify-between px-1.5 py-0.5 text-[10px] font-semibold text-white truncate"
                        style={{ backgroundColor: `${clip.color}b8` }}
                      >
                        <span className="truncate drop-shadow-sm">{clip.name}</span>
                      </div>

                      <div className="relative h-[calc(100%-19px)] w-full px-1 py-1">
                        {clip.kind === 'midi' && clip.notes && (
                          <svg className="h-full w-full" preserveAspectRatio="none" viewBox={`0 0 ${clip.durationBeats * 10} 48`}>
                            {clip.notes.map((n) => {
                              const y = Math.max(2, Math.min(44, 46 - ((n.pitch - 30) / 55) * 44));
                              return (
                                <rect
                                  key={n.id}
                                  x={n.startBeat * 10}
                                  y={y}
                                  width={Math.max(2, n.durationBeats * 10)}
                                  height={3}
                                  rx={1}
                                  fill="#eef0f5"
                                  fillOpacity={0.85}
                                />
                              );
                            })}
                          </svg>
                        )}

                        {clip.kind === 'pattern' && (
                          <div className="flex h-full items-center gap-0.5 opacity-80">
                            {Array.from({ length: Math.min(32, Math.floor(clip.durationBeats * 2)) }, (_, i) => (
                              <div
                                key={i}
                                className="flex-1 rounded-sm bg-zinc-200/80"
                                style={{
                                  height: i % 4 === 0 ? '78%' : i % 2 === 0 ? '52%' : '28%',
                                }}
                              />
                            ))}
                          </div>
                        )}

                        {clip.kind === 'audio' && clip.audio && (
                          <div className="flex h-full items-center gap-[1px]">
                            {clip.audio.waveformPeaks.map((p, idx) => (
                              <div
                                key={idx}
                                className="flex-1 rounded-full bg-zinc-100/85"
                                style={{ height: `${Math.max(12, p * 100)}%` }}
                              />
                            ))}
                          </div>
                        )}

                        {(() => {
                          let autoIn = clip.fadeInBeats;
                          let autoOut = clip.fadeOutBeats;
                          if (clip.kind === 'audio') {
                            const cS = clip.startBeat;
                            const cE = clip.startBeat + clip.durationBeats;
                            for (const oth of track.clips) {
                              if (oth.id === clip.id || oth.kind !== 'audio') continue;
                              const oS = oth.startBeat;
                              const oE = oth.startBeat + oth.durationBeats;
                              if (oS < cS && oE > cS && oE < cE) autoIn = Math.max(autoIn, Math.min(2, oE - cS));
                              if (oS > cS && oS < cE && oE > cE) autoOut = Math.max(autoOut, Math.min(2, cE - oS));
                            }
                          }
                          return (
                            <>
                              {autoIn > 0 && (
                                <div
                                  className="pointer-events-none absolute inset-y-0 left-0 bg-gradient-to-r from-black/65 to-transparent"
                                  style={{ width: `${Math.min(widthPx, autoIn * pxPerBeat)}px` }}
                                />
                              )}
                              {autoOut > 0 && (
                                <div
                                  className="pointer-events-none absolute inset-y-0 right-0 bg-gradient-to-l from-black/65 to-transparent"
                                  style={{ width: `${Math.min(widthPx, autoOut * pxPerBeat)}px` }}
                                />
                              )}
                            </>
                          );
                        })()}
                      </div>

                      <div
                        onMouseDown={(e) => {
                          e.stopPropagation();
                          onSelectClip(clip.id, track.id);
                          const isStretch = clip.kind === 'audio' && (stretchTool || e.altKey);
                          setDragState({
                            trackId: track.id,
                            clipId: clip.id,
                            mode: isStretch ? 'stretch' : 'resize',
                            startX: e.clientX,
                            origBeat: clip.startBeat,
                            origDur: clip.durationBeats,
                          });
                        }}
                        className={`absolute inset-y-0 right-0 w-2 cursor-ew-resize ${
                          clip.kind === 'audio' && stretchTool
                            ? 'bg-[#ff922b]/50 hover:bg-[#ff922b]'
                            : 'bg-white/0 hover:bg-white/25'
                        }`}
                        title={
                          clip.kind === 'audio'
                            ? 'Drag to trim (Alt+Drag or Stretch toggle to time-stretch)'
                            : 'Drag to resize clip'
                        }
                      />
                    </div>
                  );
                })}

                {autoTrackMap[track.id] && (() => {
                  const activeParam: TrackAutomationParam = autoParamMap[track.id] ?? 'volume';
                  const lanePts = (track.automation ?? [])
                    .filter((p) => p.param === activeParam)
                    .sort((a, b) => a.beat - b.beat);
                  const strokeColor =
                    activeParam === 'volume'
                      ? '#4ade80'
                      : activeParam === 'pan'
                        ? '#38bdf8'
                        : activeParam === 'filter'
                          ? '#ff922b'
                          : '#c084fc';
                  const polyPoints = lanePts
                    .map((p) => `${p.beat * pxPerBeat},${(1 - p.value) * 76 + 2}`)
                    .join(' ');
                  return (
                    <svg
                      className="absolute inset-0 z-20 h-full w-full cursor-crosshair bg-black/35"
                      onClick={(e) => {
                        e.stopPropagation();
                        const rect = e.currentTarget.getBoundingClientRect();
                        const beat = Math.max(0, Number(((e.clientX - rect.left) / pxPerBeat).toFixed(2)));
                        const val = Math.max(0, Math.min(1, Number((1 - (e.clientY - rect.top) / rect.height).toFixed(2))));
                        const nextPts = [
                          ...(track.automation ?? []).filter(
                            (p) => !(p.param === activeParam && Math.abs(p.beat - beat) < 0.2)
                          ),
                          { id: `auto-${Date.now()}`, param: activeParam, beat, value: val },
                        ].sort((a, b) => a.beat - b.beat);
                        onUpdateTrack(track.id, { automation: nextPts });
                      }}
                    >
                      {lanePts.length > 1 && (
                        <polyline
                          fill="none"
                          stroke={strokeColor}
                          strokeWidth={2}
                          points={polyPoints}
                        />
                      )}
                      {lanePts.map((p) => (
                        <circle
                          key={p.id}
                          cx={p.beat * pxPerBeat}
                          cy={(1 - p.value) * 76 + 2}
                          r={4.5}
                          fill={strokeColor}
                          stroke="#0b0d12"
                          strokeWidth={1.5}
                          className="cursor-pointer"
                          onDoubleClick={(e) => {
                            e.stopPropagation();
                            onUpdateTrack(track.id, {
                              automation: (track.automation ?? []).filter((x) => x.id !== p.id),
                            });
                          }}
                        />
                      ))}
                    </svg>
                  );
                })()}
              </div>
            );
          })}

          {/* Crisp BandLab Playhead */}
          <div
            className="pointer-events-none absolute top-0 bottom-0 z-30 w-px bg-white/90"
            style={{ left: `${playheadBeat * pxPerBeat}px` }}
          >
            <div className="-ml-1.5 h-2.5 w-3 bg-[#e53935] [clip-path:polygon(0_0,100%_0,50%_100%)]" />
          </div>
        </div>
      </div>
    </div>
  );
};
