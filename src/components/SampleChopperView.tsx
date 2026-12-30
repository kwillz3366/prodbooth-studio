import React, { useEffect, useMemo, useState } from 'react';
import { Scissors, Sparkles, Upload, Volume2 } from 'lucide-react';
import { audioEngine } from '../audio/audioEngine';
import {
  detectAudioTransients,
  extractSliceAudioBuffer,
  sliceAudioBufferEqual,
} from '../audio/dspProcessors';
import { Clip, SampleSlice, StudioProject, Track } from '../types/studio';

interface SampleChopperViewProps {
  project: StudioProject;
  onInsertChoppedTrack: (track: Track) => void;
  onNotify: (msg: string) => void;
}

const PAD_COLORS = [
  '#ec4899', '#8b5cf6', '#06b6d4', '#10b981',
  '#f59e0b', '#ef4444', '#3b82f6', '#a855f7',
  '#14b8a6', '#f97316', '#eab308', '#6366f1',
  '#d946ef', '#22c55e', '#0ea5e9', '#f43f5e',
];

export const SampleChopperView: React.FC<SampleChopperViewProps> = ({
  project,
  onInsertChoppedTrack,
  onNotify,
}) => {
  const audioClips = useMemo(() => {
    const out: { clip: Clip; trackName: string }[] = [];
    for (const tr of project.tracks) {
      for (const cl of tr.clips) {
        if (cl.kind === 'audio' && cl.audio?.bufferId) {
          out.push({ clip: cl, trackName: tr.name });
        }
      }
    }
    return out;
  }, [project.tracks]);

  const [selectedBufferId, setSelectedBufferId] = useState<string>(
    () => audioClips[0]?.clip.audio?.bufferId ?? ''
  );
  const [sampleName, setSampleName] = useState<string>(
    () => audioClips[0]?.clip.name ?? 'Uploaded Loop'
  );
  const [slices, setSlices] = useState<SampleSlice[]>([]);
  const [activePadIdx, setActivePadIdx] = useState<number | null>(null);
  const [sensitivity, setSensitivity] = useState<number>(0.55);
  const [pitchSemitones, setPitchSemitones] = useState<number>(0);

  const activeBuffer = selectedBufferId ? audioEngine.audioBuffers.get(selectedBufferId) ?? null : null;

  const peaks = useMemo(() => {
    if (!activeBuffer) return [];
    return audioEngine.computePeaks(activeBuffer, 160);
  }, [activeBuffer]);

  useEffect(() => {
    if (!activeBuffer && audioClips.length > 0 && !selectedBufferId) {
      setSelectedBufferId(audioClips[0].clip.audio!.bufferId);
      setSampleName(audioClips[0].clip.name);
    }
  }, [audioClips, activeBuffer, selectedBufferId]);

  useEffect(() => {
    if (!activeBuffer) {
      setSlices([]);
      return;
    }
    setSlices(detectAudioTransients(activeBuffer, sensitivity, 16));
  }, [activeBuffer, sensitivity]);

  const triggerSlice = (idx: number) => {
    const sl = slices[idx];
    if (!sl || !selectedBufferId) return;
    setActivePadIdx(idx);
    audioEngine.playBufferSlice(selectedBufferId, sl.startSec, sl.endSec, pitchSemitones, 0.95);
    window.setTimeout(() => setActivePadIdx((cur) => (cur === idx ? null : cur)), 180);
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      const key = e.key.toUpperCase();
      const idx = slices.findIndex((s) => s.keyHint.toUpperCase() === key);
      if (idx >= 0) {
        e.preventDefault();
        triggerSlice(idx);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const handleUploadSample = async (file: File) => {
    try {
      const res = await audioEngine.decodeFileToBuffer(file);
      setSelectedBufferId(res.bufferId);
      setSampleName(file.name.replace(/\.[^.]+$/, ''));
      onNotify(`Loaded "${file.name}" into MPC Sample Chopper!`);
    } catch {
      onNotify('Could not decode audio file for chopping.');
    }
  };

  const handleCreateChoppedSequence = () => {
    if (!activeBuffer || slices.length === 0) {
      onNotify('Load or select an audio clip first!');
      return;
    }
    const ctx = audioEngine.ensureContext();
    const secPerBeat = 60 / project.bpm;
    const trackId = `trk-chop-${Date.now()}`;
    const clips: Clip[] = [];
    const maxPadsToPlace = Math.min(8, slices.length);

    for (let i = 0; i < maxPadsToPlace; i++) {
      const sl = slices[i];
      const sliceBuf = extractSliceAudioBuffer(ctx, activeBuffer, sl.startSec, sl.endSec);
      const bufId = `chop-${Date.now()}-${i}`;
      const slicePeaks = audioEngine.registerBuffer(bufId, sliceBuf);
      const durBeats = Math.max(0.25, Math.min(2, Number((sliceBuf.duration / secPerBeat).toFixed(2))));
      clips.push({
        id: `clip-chop-${Date.now()}-${i}`,
        trackId,
        name: `${sampleName} #${i + 1}`,
        startBeat: i * 1,
        durationBeats: durBeats,
        color: PAD_COLORS[i % PAD_COLORS.length],
        kind: 'audio',
        fadeInBeats: 0.02,
        fadeOutBeats: 0.04,
        audio: {
          bufferId: bufId,
          durationSeconds: sliceBuf.duration,
          trimStartSeconds: 0,
          waveformPeaks: slicePeaks,
          gain: 0.95,
          pitchSemitones,
        },
      });
    }

    const newTrack: Track = {
      id: trackId,
      name: `MPC Chops (${sampleName})`,
      type: 'audio',
      color: '#ec4899',
      volume: 0.88,
      pan: 0,
      mute: false,
      solo: false,
      armed: false,
      instrument: 'sampler',
      synthParams: { ...project.tracks[0].synthParams },
      bass808Params: { ...project.tracks[0].bass808Params },
      clips,
    };
    onInsertChoppedTrack(newTrack);
    onNotify(`Bounced ${clips.length} chopped audio pads onto "${newTrack.name}"!`);
  };

  return (
    <div className="flex h-full flex-col gap-3 overflow-y-auto bg-[#0b0d12] p-3 text-xs text-slate-200">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-[#121622] px-3 py-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="flex items-center gap-1.5 font-bold text-pink-300">
            <Scissors className="h-4 w-4" /> MPC Sample Chopper
          </span>

          <select
            value={selectedBufferId}
            onChange={(e) => {
              const id = e.target.value;
              setSelectedBufferId(id);
              const found = audioClips.find((x) => x.clip.audio?.bufferId === id);
              if (found) setSampleName(found.clip.name);
            }}
            className="rounded border border-slate-700 bg-[#0b0d12] px-2 py-1 text-[11px] text-slate-200 outline-none"
          >
            {audioClips.length === 0 && <option value="">No timeline audio clips yet</option>}
            {audioClips.map(({ clip, trackName }) => (
              <option key={clip.id} value={clip.audio!.bufferId}>
                {trackName}: {clip.name}
              </option>
            ))}
            {selectedBufferId && !audioClips.some((x) => x.clip.audio?.bufferId === selectedBufferId) && (
              <option value={selectedBufferId}>{sampleName} (Loaded)</option>
            )}
          </select>

          <label className="flex cursor-pointer items-center gap-1 rounded border border-cyan-500/40 bg-cyan-500/15 px-2.5 py-1 text-[11px] font-semibold text-cyan-200 hover:bg-cyan-500/25">
            <Upload className="h-3.5 w-3.5" /> Load Sample
            <input
              type="file"
              accept="audio/*"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f) void handleUploadSample(f);
              }}
            />
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 rounded border border-slate-800 bg-[#0b0d12] px-2 py-1">
            <span className="text-[10px] text-slate-400">Sensitivity</span>
            <input
              type="range"
              min={0.15}
              max={0.9}
              step={0.05}
              value={sensitivity}
              onChange={(e) => setSensitivity(Number(e.target.value))}
              className="daw-slider w-16"
            />
          </div>

          <button
            onClick={() => {
              if (!activeBuffer) return;
              setSlices(detectAudioTransients(activeBuffer, sensitivity, 16));
            }}
            disabled={!activeBuffer}
            className="rounded border border-violet-500/40 bg-violet-500/15 px-2 py-1 text-[11px] font-semibold text-violet-200 hover:bg-violet-500/25 disabled:opacity-40"
          >
            Auto-Chop
          </button>

          {([4, 8, 16] as const).map((cnt) => (
            <button
              key={cnt}
              onClick={() => {
                if (!activeBuffer) return;
                setSlices(sliceAudioBufferEqual(activeBuffer, cnt));
              }}
              disabled={!activeBuffer}
              className="rounded border border-slate-700 bg-slate-800 px-2 py-1 text-[11px] font-semibold text-slate-200 hover:bg-slate-700 disabled:opacity-40"
            >
              1/{cnt} Grid
            </button>
          ))}

          <div className="flex items-center gap-1.5 rounded border border-slate-800 bg-[#0b0d12] px-2 py-1">
            <span className="text-[10px] text-slate-400">Pitch</span>
            <input
              type="range"
              min={-12}
              max={12}
              step={1}
              value={pitchSemitones}
              onChange={(e) => setPitchSemitones(Number(e.target.value))}
              className="daw-slider w-14"
            />
            <span className="font-mono text-[10px] text-amber-300">
              {pitchSemitones > 0 ? `+${pitchSemitones}` : pitchSemitones}st
            </span>
          </div>

          <button
            onClick={handleCreateChoppedSequence}
            disabled={!activeBuffer || slices.length === 0}
            className="flex items-center gap-1 rounded bg-gradient-to-r from-pink-600 to-violet-600 px-3 py-1 text-[11px] font-bold text-white hover:brightness-110 disabled:opacity-40"
          >
            <Sparkles className="h-3.5 w-3.5" /> Bounce Chops to Track
          </button>
        </div>
      </div>

      {/* Waveform + Slice Markers */}
      <div className="relative h-24 w-full overflow-hidden rounded-xl border border-slate-800 bg-[#080a10] p-2">
        {activeBuffer ? (
          <div className="relative flex h-full w-full items-center gap-[1px]">
            {peaks.map((p, i) => (
              <div
                key={i}
                className="flex-1 rounded-full bg-cyan-400/75"
                style={{ height: `${Math.max(8, p * 100)}%` }}
              />
            ))}
            {slices.map((sl, idx) => {
              const leftPct = (sl.startSec / Math.max(0.01, activeBuffer.duration)) * 100;
              const widthPct = ((sl.endSec - sl.startSec) / Math.max(0.01, activeBuffer.duration)) * 100;
              return (
                <div
                  key={sl.id}
                  onClick={() => triggerSlice(idx)}
                  style={{ left: `${leftPct}%`, width: `${widthPct}%`, borderColor: sl.color }}
                  className={`absolute inset-y-0 cursor-pointer border-l-2 transition ${
                    activePadIdx === idx ? 'bg-white/20' : 'hover:bg-white/5'
                  }`}
                  title={`${sl.label} (${sl.startSec.toFixed(2)}s – ${sl.endSec.toFixed(2)}s)`}
                >
                  <span
                    className="ml-1 rounded px-1 text-[9px] font-bold text-slate-950"
                    style={{ backgroundColor: sl.color }}
                  >
                    {idx + 1}
                  </span>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="flex h-full flex-col items-center justify-center text-slate-500">
            <Volume2 className="mb-1 h-5 w-5 text-slate-600" />
            <span>Upload a sample or record an audio clip in the Studio to auto-chop into 16 MPC pads.</span>
          </div>
        )}
      </div>

      {/* 16 MPC Chop Pads */}
      <div className="grid flex-1 grid-cols-4 gap-2 sm:grid-cols-8">
        {Array.from({ length: 16 }, (_, idx) => {
          const sl = slices[idx];
          const isLit = activePadIdx === idx;
          return (
            <button
              key={idx}
              type="button"
              disabled={!sl}
              onMouseDown={() => triggerSlice(idx)}
              style={{
                borderColor: sl ? sl.color : undefined,
                boxShadow: isLit && sl ? `0 0 18px ${sl.color}` : undefined,
              }}
              className={`flex flex-col justify-between rounded-xl border p-2 text-left transition ${
                sl
                  ? isLit
                    ? 'scale-[0.97] bg-slate-700 text-white'
                    : 'bg-[#131826] text-slate-100 hover:bg-[#1a2134]'
                  : 'border-slate-800/60 bg-[#0d1018] text-slate-600 opacity-50'
              }`}
            >
              <div className="flex items-center justify-between">
                <span
                  className="rounded px-1.5 py-0.5 text-[10px] font-extrabold text-slate-950"
                  style={{ backgroundColor: sl?.color ?? '#334155' }}
                >
                  PAD {idx + 1}
                </span>
                <span className="rounded bg-slate-900 px-1.5 py-0.5 font-mono text-[10px] text-slate-400">
                  {sl?.keyHint ?? '-'}
                </span>
              </div>
              <div className="mt-2 truncate text-[11px] font-semibold">
                {sl ? sl.label : 'Empty'}
              </div>
              <div className="font-mono text-[9px] text-slate-400">
                {sl ? `${(sl.endSec - sl.startSec).toFixed(2)}s` : '—'}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
};
