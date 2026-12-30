import React, { useState } from 'react';
import { Disc, Drum, Grid, Layers, Plus, Sparkles, Volume2, Waves } from 'lucide-react';
import { audioEngine } from '../audio/audioEngine';
import { CHORD_TYPES, DEFAULT_PADS, DRUM_KITS, TRACK_COLORS, getChordNotes } from '../data/presets';
import {
  Bass808Params,
  BeatPattern,
  DrumVoice,
  SequencerLane,
  SequencerStep,
  StudioProject,
} from '../types/studio';

interface BeatSequencerViewProps {
  project: StudioProject;
  currentStep16: number;
  isPlaying: boolean;
  onUpdatePattern: (patternId: string, patch: Partial<BeatPattern>) => void;
  onSelectActivePattern: (patternId: string) => void;
  onCreatePattern: () => void;
  onUpdatePatternChain: (chain: string[]) => void;
  onApplyChainToTimeline: () => void;
  onUpdate808Params: (params: Bass808Params) => void;
}

export const BeatSequencerView: React.FC<BeatSequencerViewProps> = ({
  project,
  currentStep16,
  isPlaying,
  onUpdatePattern,
  onSelectActivePattern,
  onCreatePattern,
  onUpdatePatternChain,
  onApplyChainToTimeline,
  onUpdate808Params,
}) => {
  const [subTab, setSubTab] = useState<'sequencer' | 'pads' | '808'>('sequencer');
  const [showChainBar, setShowChainBar] = useState(false);
  const [selectedCell, setSelectedCell] = useState<{ laneId: string; stepIdx: number } | null>(null);
  const [chordMode, setChordMode] = useState(false);
  const [padChordType, setPadChordType] = useState<string>('Min7');
  const [activePadId, setActivePadId] = useState<number | null>(null);

  const activePattern =
    project.patterns.find((p) => p.id === project.activePatternId) ?? project.patterns[0];

  const track808 =
    project.tracks.find((t) => t.instrument === '808') ?? project.tracks[0];
  const bass808Params = track808?.bass808Params ?? {
    pitchEnvAmount: 24,
    pitchEnvDecay: 0.08,
    distortion: 25,
    decay: 0.95,
    tune: 0,
    subGain: 0.9,
  };

  const auditionLane = (lane: SequencerLane) => {
    const ctx = audioEngine.ensureContext();
    audioEngine.playDrumHit(
      ctx,
      audioEngine.getDestination(),
      activePattern.kitId,
      lane.voice,
      ctx.currentTime,
      Math.round(105 * lane.volume),
      0,
      1
    );
  };

  const toggleStep = (lane: SequencerLane, idx: number) => {
    const nextSteps = lane.steps.map((s, i) => (i === idx ? { ...s, active: !s.active } : s));
    const nextLanes = activePattern.lanes.map((l) => (l.id === lane.id ? { ...l, steps: nextSteps } : l));
    onUpdatePattern(activePattern.id, { lanes: nextLanes });
    setSelectedCell({ laneId: lane.id, stepIdx: idx });

    if (!lane.steps[idx].active) {
      const ctx = audioEngine.ensureContext();
      audioEngine.playDrumHit(
        ctx,
        audioEngine.getDestination(),
        activePattern.kitId,
        lane.voice,
        ctx.currentTime,
        lane.steps[idx].velocity * lane.volume,
        lane.steps[idx].pitchOffset,
        lane.steps[idx].length
      );
    }
  };

  const updateLane = (laneId: string, patch: Partial<SequencerLane>) => {
    const nextLanes = activePattern.lanes.map((l) => (l.id === laneId ? { ...l, ...patch } : l));
    onUpdatePattern(activePattern.id, { lanes: nextLanes });
  };

  const updateSelectedStep = (patch: Partial<SequencerStep>) => {
    if (!selectedCell) return;
    const nextLanes = activePattern.lanes.map((l) => {
      if (l.id !== selectedCell.laneId) return l;
      return {
        ...l,
        steps: l.steps.map((s, i) => (i === selectedCell.stepIdx ? { ...s, ...patch } : s)),
      };
    });
    onUpdatePattern(activePattern.id, { lanes: nextLanes });
  };

  const addLane = (voice: DrumVoice, name: string) => {
    const newLane: SequencerLane = {
      id: `lane-${Date.now()}`,
      name,
      voice,
      stepCount: activePattern.stepResolution,
      swing: 10,
      mute: false,
      solo: false,
      volume: 0.85,
      steps: Array.from({ length: 32 }, () => ({
        active: false,
        velocity: 100,
        pitchOffset: 0,
        length: 1,
        probability: 100,
      })),
    };
    onUpdatePattern(activePattern.id, { lanes: [...activePattern.lanes, newLane] });
  };

  const triggerPad = (padIndex: number) => {
    const pad = DEFAULT_PADS[padIndex];
    setActivePadId(pad.id);
    setTimeout(() => setActivePadId((cur) => (cur === pad.id ? null : cur)), 160);
    const ctx = audioEngine.ensureContext();
    const dest = audioEngine.getDestination();

    if (chordMode || padIndex >= 8) {
      const notes = chordMode ? getChordNotes(pad.midiNote, padChordType) : [pad.midiNote];
      const refTrack = project.tracks.find((t) => t.instrument === 'lofi' || t.instrument === 'epiano' || t.instrument === 'synth') ?? project.tracks[0];
      for (const n of notes) {
        audioEngine.playInstrumentNote(
          ctx,
          dest,
          refTrack.instrument === 'drums' ? 'epiano' : refTrack.instrument,
          n,
          100,
          ctx.currentTime,
          0.65,
          refTrack.synthParams,
          refTrack.bass808Params
        );
      }
    } else {
      audioEngine.playDrumHit(ctx, dest, activePattern.kitId, pad.voice, ctx.currentTime, 112);
    }
  };

  const selectedLane = activePattern.lanes.find((l) => l.id === selectedCell?.laneId);
  const selectedStep = selectedLane && selectedCell ? selectedLane.steps[selectedCell.stepIdx] : null;

  return (
    <div className="flex h-full flex-col bg-[#1e222a] text-zinc-200 select-none">
      {/* FL Studio Channel Rack Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#14171d] bg-[#262b35] px-3 py-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded border border-[#171a21] bg-[#181b22] p-0.5 text-[11px]">
            <button
              onClick={() => setSubTab('sequencer')}
              className={`flex items-center gap-1.5 rounded px-2.5 py-1 font-medium transition ${
                subTab === 'sequencer' ? 'bg-[#343a47] text-white shadow-sm' : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Grid className="h-3 w-3" /> Channel Rack
            </button>
            <button
              onClick={() => setSubTab('pads')}
              className={`flex items-center gap-1.5 rounded px-2.5 py-1 font-medium transition ${
                subTab === 'pads' ? 'bg-[#343a47] text-white shadow-sm' : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Disc className="h-3 w-3" /> FPC Pads
            </button>
            <button
              onClick={() => setSubTab('808')}
              className={`flex items-center gap-1.5 rounded px-2.5 py-1 font-medium transition ${
                subTab === '808' ? 'bg-[#343a47] text-white shadow-sm' : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Waves className="h-3 w-3" /> 808 Bass
            </button>
          </div>

          <div className="flex items-center gap-1">
            {project.patterns.map((p) => (
              <button
                key={p.id}
                onClick={() => onSelectActivePattern(p.id)}
                className={`rounded border px-2 py-1 text-[11px] font-medium transition ${
                  p.id === activePattern.id
                    ? 'border-[#ff922b]/60 bg-[#323846] text-white'
                    : 'border-[#181b22] bg-[#1b1e26] text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {p.name.split(' ')[0]} {p.name.split(' ')[1]}
              </button>
            ))}
            <button
              onClick={onCreatePattern}
              className="rounded border border-[#181b22] bg-[#1b1e26] px-1.5 py-1 text-xs text-zinc-400 hover:text-white"
              title="New Pattern"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
            <button
              onClick={() => setShowChainBar((v) => !v)}
              className={`flex items-center gap-1 rounded border px-2 py-1 text-[11px] font-medium transition ${
                showChainBar
                  ? 'border-[#ff922b]/50 bg-[#323846] text-[#ff922b]'
                  : 'border-[#181b22] bg-[#1b1e26] text-zinc-400 hover:text-zinc-200'
              }`}
              title="Toggle Pattern Chain Song Arranger"
            >
              <Layers className="h-3 w-3" /> Chain
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <div className="flex items-center gap-1.5 rounded border border-[#181b22] bg-[#1b1e26] px-2 py-1">
            <Drum className="h-3 w-3 text-[#ff922b]" />
            <span className="text-[10px] text-zinc-400">Kit</span>
            <select
              value={activePattern.kitId}
              onChange={(e) => onUpdatePattern(activePattern.id, { kitId: e.target.value })}
              className="bg-transparent text-[11px] font-medium text-zinc-100 outline-none cursor-pointer"
            >
              {DRUM_KITS.map((k) => (
                <option key={k.id} value={k.id} className="bg-zinc-900">
                  {k.name} ({k.genre})
                </option>
              ))}
            </select>
          </div>

          <div className="flex rounded border border-[#181b22] bg-[#181b22] p-0.5 text-[10px]">
            <button
              onClick={() => onUpdatePattern(activePattern.id, { stepResolution: 16 })}
              className={`rounded px-2 py-0.5 font-semibold ${
                activePattern.stepResolution === 16 ? 'bg-[#343a47] text-white' : 'text-zinc-500'
              }`}
            >
              16
            </button>
            <button
              onClick={() => onUpdatePattern(activePattern.id, { stepResolution: 32 })}
              className={`rounded px-2 py-0.5 font-semibold ${
                activePattern.stepResolution === 32 ? 'bg-[#343a47] text-white' : 'text-zinc-500'
              }`}
            >
              32
            </button>
          </div>
        </div>
      </div>

      {subTab === 'sequencer' && (
        <div className="flex flex-1 flex-col gap-2 overflow-auto p-2.5">
          {showChainBar && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-[#161920] bg-[#262b35] px-3 py-1.5">
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                <span className="flex items-center gap-1 font-medium text-zinc-400">
                  <Layers className="h-3.5 w-3.5" /> Chain:
                </span>
                {project.patternChain.map((patId, idx) => {
                  const pat = project.patterns.find((p) => p.id === patId);
                  return (
                    <div
                      key={`${patId}-${idx}`}
                      className="flex items-center gap-1 rounded border border-[#3a4150] bg-[#303644] px-2 py-0.5 text-[11px] font-medium text-zinc-200"
                    >
                      <span>{pat ? pat.name.slice(0, 9) : patId}</span>
                      <button
                        onClick={() =>
                          onUpdatePatternChain(project.patternChain.filter((_, i) => i !== idx))
                        }
                        className="text-zinc-400 hover:text-white"
                      >
                        ×
                      </button>
                    </div>
                  );
                })}
                <button
                  onClick={() => onUpdatePatternChain([...project.patternChain, activePattern.id])}
                  className="rounded border border-dashed border-zinc-600 px-2 py-0.5 text-[11px] text-zinc-300 hover:border-zinc-400 hover:text-white"
                >
                  + {activePattern.name.split(' ').slice(0, 2).join(' ')}
                </button>
              </div>
              <button
                onClick={onApplyChainToTimeline}
                className="rounded bg-[#ff922b] px-2.5 py-1 text-[11px] font-bold text-zinc-950 hover:bg-[#ffa94d]"
              >
                Sync Chain → Playlist
              </button>
            </div>
          )}

          {/* FL Studio Channel Rack Rows */}
          <div className="rounded border border-[#14171d] bg-[#242832] p-1.5 space-y-1 overflow-x-auto shadow-inner">
            {activePattern.lanes.map((lane, laneIdx) => {
              const visibleSteps = Math.min(
                lane.stepCount,
                activePattern.stepResolution === 32 ? 32 : lane.stepCount
              );
              const activePlayStep = isPlaying ? currentStep16 % lane.stepCount : -1;
              const accent = TRACK_COLORS[laneIdx % TRACK_COLORS.length];

              return (
                <div
                  key={lane.id}
                  className="flex items-center gap-2 rounded-sm border border-[#181b22] bg-[#2a2f3b] px-2 py-1"
                >
                  {/* FL Green Mute LED + Solo + Mini Volume/Swing + Channel Button */}
                  <div className="flex w-72 shrink-0 items-center gap-2">
                    <button
                      onClick={() => updateLane(lane.id, { mute: !lane.mute })}
                      className={`h-3 w-3 shrink-0 rounded-full border transition ${
                        !lane.mute
                          ? 'border-[#86efac]/60 bg-[#4ade80] shadow-[0_0_6px_rgba(74,222,128,0.65)]'
                          : 'border-[#252a34] bg-[#161a20]'
                      }`}
                      title={lane.mute ? 'Unmute Channel' : 'Mute Channel'}
                    />

                    <button
                      onClick={() => updateLane(lane.id, { solo: !lane.solo })}
                      className={`h-4 w-4 shrink-0 rounded-sm text-[8px] font-bold transition ${
                        lane.solo ? 'bg-[#38bdf8] text-zinc-950' : 'bg-[#1c2028] text-zinc-500 hover:text-white'
                      }`}
                      title="Solo Channel"
                    >
                      S
                    </button>

                    {/* Mini Volume slider */}
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={lane.volume}
                      onChange={(e) => updateLane(lane.id, { volume: Number(e.target.value) })}
                      className="daw-slider w-12 shrink-0"
                      title={`Channel Volume: ${Math.round(lane.volume * 100)}%`}
                    />

                    {/* Iconic FL Rectangular Channel Button */}
                    <button
                      type="button"
                      onClick={() => auditionLane(lane)}
                      className="relative flex h-7 flex-1 items-center overflow-hidden rounded-sm border border-[#161920] bg-gradient-to-b from-[#3d4352] to-[#323744] px-2.5 text-left text-[11px] font-semibold text-zinc-100 shadow-sm hover:from-[#464d5e] hover:to-[#393f4d] active:translate-y-px"
                      title="Click to audition channel sound"
                    >
                      <span
                        className="absolute inset-y-0 left-0 w-1"
                        style={{ backgroundColor: accent }}
                      />
                      <span className="truncate pl-1">{lane.name}</span>
                    </button>

                    <select
                      value={lane.stepCount}
                      onChange={(e) =>
                        updateLane(lane.id, {
                          stepCount: Number(e.target.value) as SequencerLane['stepCount'],
                        })
                      }
                      className="rounded border border-[#181b22] bg-[#1c2028] px-1 py-0.5 text-[9px] text-zinc-300 outline-none"
                      title="Channel Step Count"
                    >
                      <option value={8}>8</option>
                      <option value={12}>12</option>
                      <option value={16}>16</option>
                      <option value={24}>24</option>
                      <option value={32}>32</option>
                    </select>
                  </div>

                  {/* Iconic FL Studio Alternating 4-Step Slate & Burgundy Buttons */}
                  <div className="flex flex-1 items-center gap-[3px]">
                    {Array.from({ length: visibleSteps }, (_, idx) => {
                      const step = lane.steps[idx];
                      const isAltGroup = Math.floor(idx / 4) % 2 === 1;
                      const isPlayhead = idx === activePlayStep;
                      const isSelected = selectedCell?.laneId === lane.id && selectedCell?.stepIdx === idx;
                      return (
                        <button
                          key={idx}
                          onClick={() => toggleStep(lane, idx)}
                          onContextMenu={(e) => {
                            e.preventDefault();
                            setSelectedCell({ laneId: lane.id, stepIdx: idx });
                          }}
                          className={`relative h-8 min-w-[20px] flex-1 rounded-[3px] border text-[9px] font-mono tabular-nums transition ${
                            step?.active
                              ? 'border-[#e5e9f0]/70 bg-gradient-to-b from-[#dce1eb] to-[#b8c0cf] text-zinc-950 font-bold shadow-inner'
                              : isAltGroup
                                ? 'border-[#181b22] bg-gradient-to-b from-[#694852] to-[#573a43] text-zinc-300/60 hover:brightness-110'
                                : 'border-[#181b22] bg-gradient-to-b from-[#4f5767] to-[#414856] text-zinc-300/60 hover:brightness-110'
                          } ${isSelected ? 'ring-1 ring-[#ff922b]' : ''}`}
                          title={`Step ${idx + 1} · Vel ${step?.velocity ?? 100} · Prob ${step?.probability ?? 100}%`}
                        >
                          {/* Top FL step LED */}
                          <span
                            className={`absolute inset-x-1 top-1 h-[3px] rounded-full ${
                              step?.active ? 'bg-[#ff922b]' : 'bg-black/25'
                            }`}
                          />
                          {/* Bottom Playhead LED */}
                          {isPlayhead && (
                            <span className="absolute inset-x-1 bottom-0.5 h-[3px] rounded-full bg-[#4ade80] shadow-[0_0_5px_#4ade80]" />
                          )}
                          <span className="relative z-10 mt-1 block text-[8px]">
                            {step?.active && step.probability < 100 ? `${step.probability}%` : ''}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Add Channel + Step Inspector */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-[#14171d] bg-[#262b35] px-3 py-1.5 text-xs">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] text-zinc-400">Add Channel:</span>
              {(
                [
                  ['tom', 'Tom'],
                  ['crash', 'Crash'],
                  ['clap', 'Clap'],
                  ['perc', 'Rim / Perc'],
                ] as [DrumVoice, string][]
              ).map(([voice, label]) => (
                <button
                  key={voice}
                  onClick={() => addLane(voice, label)}
                  className="rounded border border-[#181b22] bg-[#333846] px-2 py-0.5 text-[11px] text-zinc-200 hover:bg-[#3e4556]"
                >
                  + {label}
                </button>
              ))}
            </div>

            {selectedStep && selectedCell && selectedLane ? (
              <div className="flex flex-wrap items-center gap-3 rounded border border-[#ff922b]/35 bg-[#1b1f27] px-2.5 py-1 text-[11px]">
                <span className="font-semibold text-[#ff922b]">
                  {selectedLane.name} · Step {selectedCell.stepIdx + 1}
                </span>
                <label className="flex items-center gap-1.5">
                  Vel {selectedStep.velocity}
                  <input
                    type="range"
                    min={10}
                    max={127}
                    value={selectedStep.velocity}
                    onChange={(e) => updateSelectedStep({ velocity: Number(e.target.value) })}
                    className="daw-slider w-14"
                  />
                </label>
                <label className="flex items-center gap-1.5">
                  Pitch {selectedStep.pitchOffset > 0 ? `+${selectedStep.pitchOffset}` : selectedStep.pitchOffset}st
                  <input
                    type="range"
                    min={-12}
                    max={12}
                    value={selectedStep.pitchOffset}
                    onChange={(e) => updateSelectedStep({ pitchOffset: Number(e.target.value) })}
                    className="daw-slider w-14"
                  />
                </label>
                <label className="flex items-center gap-1.5">
                  Swg {selectedLane.swing}%
                  <input
                    type="range"
                    min={0}
                    max={60}
                    value={selectedLane.swing}
                    onChange={(e) => updateLane(selectedLane.id, { swing: Number(e.target.value) })}
                    className="daw-slider w-14"
                  />
                </label>
                <label className="flex items-center gap-1.5">
                  Prob {selectedStep.probability}%
                  <input
                    type="range"
                    min={10}
                    max={100}
                    step={5}
                    value={selectedStep.probability}
                    onChange={(e) => updateSelectedStep({ probability: Number(e.target.value) })}
                    className="daw-slider w-14"
                  />
                </label>
              </div>
            ) : (
              <span className="text-[11px] text-zinc-400">
                Click steps to toggle · Right-click a step for Velocity / Pitch / Swing / Probability
              </span>
            )}
          </div>
        </div>
      )}

      {subTab === 'pads' && (
        <div className="flex flex-1 flex-col gap-3 overflow-auto p-3">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-[#14171d] bg-[#262b35] px-3 py-2 text-xs">
            <div className="flex items-center gap-3">
              <button
                onClick={() => setChordMode((v) => !v)}
                className={`flex items-center gap-1.5 rounded px-3 py-1 font-semibold transition ${
                  chordMode
                    ? 'bg-[#4ade80] text-zinc-950'
                    : 'border border-[#181b22] bg-[#323846] text-zinc-200'
                }`}
              >
                <Sparkles className="h-3.5 w-3.5" />
                Chord Mode: {chordMode ? 'ON (1-Tap Chords)' : 'OFF (One-Shots)'}
              </button>
              {chordMode && (
                <label className="flex items-center gap-1.5 text-zinc-300">
                  Voicing:
                  <select
                    value={padChordType}
                    onChange={(e) => setPadChordType(e.target.value)}
                    className="rounded border border-[#181b22] bg-[#181b22] px-2 py-1 text-xs outline-none"
                  >
                    {Object.keys(CHORD_TYPES).map((ct) => (
                      <option key={ct} value={ct}>{ct}</option>
                    ))}
                  </select>
                </label>
              )}
            </div>
            <span className="text-[11px] text-zinc-400">16-Pad FPC Drum & Chord Matrix</span>
          </div>

          <div className="grid max-w-2xl grid-cols-4 gap-2">
            {DEFAULT_PADS.map((pad, idx) => {
              const isHit = activePadId === pad.id;
              return (
                <button
                  key={pad.id}
                  onMouseDown={() => triggerPad(idx)}
                  className={`relative flex h-20 flex-col justify-between overflow-hidden rounded border p-2.5 text-left transition active:scale-95 ${
                    isHit
                      ? 'border-zinc-200 bg-[#3a404f]'
                      : 'border-[#161920] bg-gradient-to-b from-[#2c313d] to-[#232731] hover:border-zinc-500'
                  }`}
                >
                  <span
                    className="absolute inset-x-0 top-0 h-1"
                    style={{ backgroundColor: isHit ? '#ff922b' : pad.color }}
                  />
                  <div className="flex items-center justify-between text-[10px] font-mono text-zinc-400">
                    <span>PAD {idx + 1}</span>
                    <span className="rounded bg-[#161920] px-1.5 py-0.5 text-zinc-300">
                      {pad.keyHint}
                    </span>
                  </div>
                  <div className="text-xs font-semibold text-zinc-100">
                    {chordMode ? `${pad.label} (${padChordType})` : pad.label}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {subTab === '808' && (
        <div className="flex flex-1 flex-col gap-3 overflow-auto p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-zinc-100">808 Sub Bass Synthesizer</h3>
              <p className="text-xs text-zinc-400">
                Pitch punch envelope, harmonic drive, tail decay, and sub tuning.
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              {[36, 39, 41, 43, 48].map((midi) => (
                <button
                  key={midi}
                  onMouseDown={() => {
                    const ctx = audioEngine.ensureContext();
                    audioEngine.playInstrumentNote(
                      ctx,
                      audioEngine.getDestination(),
                      '808',
                      midi,
                      118,
                      ctx.currentTime,
                      0.8,
                      track808.synthParams,
                      bass808Params
                    );
                  }}
                  className="flex items-center gap-1 rounded border border-[#3a404f] bg-[#2a2f3b] px-2.5 py-1 text-xs font-semibold text-zinc-100 hover:bg-[#343a49] active:scale-95"
                >
                  <Volume2 className="h-3 w-3 text-[#ff922b]" />{' '}
                  {midi === 36 ? 'C2' : midi === 39 ? 'D#2' : midi === 41 ? 'F2' : midi === 43 ? 'G2' : 'C3'}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {[
              {
                label: 'Pitch Env Amt',
                val: `${bass808Params.pitchEnvAmount} st`,
                min: 0,
                max: 36,
                step: 1,
                value: bass808Params.pitchEnvAmount,
                onChange: (v: number) => onUpdate808Params({ ...bass808Params, pitchEnvAmount: v }),
              },
              {
                label: 'Pitch Decay',
                val: `${Math.round(bass808Params.pitchEnvDecay * 1000)} ms`,
                min: 0.02,
                max: 0.35,
                step: 0.01,
                value: bass808Params.pitchEnvDecay,
                onChange: (v: number) => onUpdate808Params({ ...bass808Params, pitchEnvDecay: v }),
              },
              {
                label: 'Saturation / Drive',
                val: `${bass808Params.distortion}%`,
                min: 0,
                max: 100,
                step: 1,
                value: bass808Params.distortion,
                onChange: (v: number) => onUpdate808Params({ ...bass808Params, distortion: v }),
              },
              {
                label: '808 Tail Decay',
                val: `${bass808Params.decay.toFixed(2)} s`,
                min: 0.15,
                max: 2.5,
                step: 0.05,
                value: bass808Params.decay,
                onChange: (v: number) => onUpdate808Params({ ...bass808Params, decay: v }),
              },
              {
                label: 'Fine Tune',
                val: `${bass808Params.tune > 0 ? `+${bass808Params.tune}` : bass808Params.tune} st`,
                min: -12,
                max: 12,
                step: 1,
                value: bass808Params.tune,
                onChange: (v: number) => onUpdate808Params({ ...bass808Params, tune: v }),
              },
              {
                label: 'Sub Punch Gain',
                val: `${Math.round(bass808Params.subGain * 100)}%`,
                min: 0.2,
                max: 1.2,
                step: 0.05,
                value: bass808Params.subGain,
                onChange: (v: number) => onUpdate808Params({ ...bass808Params, subGain: v }),
              },
            ].map((ctrl) => (
              <div
                key={ctrl.label}
                className="flex flex-col justify-between rounded border border-[#14171d] bg-[#262b35] p-3"
              >
                <div className="text-[11px] font-medium text-zinc-400">{ctrl.label}</div>
                <div className="my-2 font-mono text-base font-bold text-[#ff922b]">{ctrl.val}</div>
                <input
                  type="range"
                  min={ctrl.min}
                  max={ctrl.max}
                  step={ctrl.step}
                  value={ctrl.value}
                  onChange={(e) => ctrl.onChange(Number(e.target.value))}
                  className="daw-slider w-full"
                />
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
