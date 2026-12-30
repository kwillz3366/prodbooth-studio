import React, { useEffect, useRef, useState } from 'react';
import { Keyboard, Music2, Upload } from 'lucide-react';
import { audioEngine } from '../audio/audioEngine';
import { INSTRUMENTS, midiToName } from '../data/presets';
import { InstrumentType, SynthParams, Track } from '../types/studio';

interface InstrumentRackViewProps {
  selectedTrack: Track;
  onUpdateTrack: (trackId: string, patch: Partial<Track>) => void;
  onLoadSampleForTrack: (trackId: string, file: File) => void;
  onLiveNotePlay?: (midi: number) => void;
}

const KEYBOARD_NOTES = Array.from({ length: 25 }, (_, i) => 48 + i); // C3 to C5
const QWERTY_MAP: Record<string, number> = {
  z: 48,
  s: 49,
  x: 50,
  d: 51,
  c: 52,
  v: 53,
  g: 54,
  b: 55,
  h: 56,
  n: 57,
  j: 58,
  m: 59,
  ',': 60,
  q: 60,
  '2': 61,
  w: 62,
  '3': 63,
  e: 64,
  r: 65,
  '5': 66,
  t: 67,
  '6': 68,
  y: 69,
  '7': 70,
  u: 71,
  i: 72,
};

export const InstrumentRackView: React.FC<InstrumentRackViewProps> = ({
  selectedTrack,
  onUpdateTrack,
  onLoadSampleForTrack,
  onLiveNotePlay,
}) => {
  const [activeKey, setActiveKey] = useState<number | null>(null);
  const [qwertyEnabled, setQwertyEnabled] = useState(true);
  const sampleInputRef = useRef<HTMLInputElement>(null);

  const playNote = (midi: number) => {
    setActiveKey(midi);
    setTimeout(() => setActiveKey((cur) => (cur === midi ? null : cur)), 180);
    const ctx = audioEngine.ensureContext();
    const bus = audioEngine.getOrUpdateLiveTrackBus(selectedTrack);
    audioEngine.playInstrumentNote(
      ctx,
      bus,
      selectedTrack.instrument,
      midi,
      105,
      ctx.currentTime,
      0.55,
      selectedTrack.synthParams,
      selectedTrack.bass808Params,
      selectedTrack.sampleBufferId
    );
    onLiveNotePlay?.(midi);
  };

  useEffect(() => {
    if (!qwertyEnabled) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      const midi = QWERTY_MAP[e.key.toLowerCase()];
      if (midi !== undefined) {
        playNote(midi);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const sp = selectedTrack.synthParams;
  const updateSynth = (patch: Partial<SynthParams>) => {
    onUpdateTrack(selectedTrack.id, {
      synthParams: { ...sp, ...patch },
    });
  };

  return (
    <div className="flex h-full flex-col justify-between gap-3 overflow-auto bg-[#0e1119] p-3 text-slate-200">
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
        {/* Instrument Picker (All Free) */}
        <div className="lg:col-span-5 rounded-xl border border-slate-800 bg-[#121622] p-3">
          <div className="mb-2 flex items-center justify-between">
            <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-300">
              <Music2 className="h-3.5 w-3.5 text-violet-400" /> Virtual Instruments (All Free)
            </h3>
            <span className="text-[11px] text-emerald-400 font-semibold">
              Track: {selectedTrack.name}
            </span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
            {INSTRUMENTS.map((inst) => {
              const active = selectedTrack.instrument === inst.id;
              return (
                <button
                  key={inst.id}
                  onClick={() => onUpdateTrack(selectedTrack.id, { instrument: inst.id as InstrumentType })}
                  className={`rounded-lg border p-2 text-left transition ${
                    active
                      ? 'border-violet-400 bg-violet-600/25 text-white'
                      : 'border-slate-800 bg-[#0b0d12] text-slate-400 hover:border-slate-600 hover:text-slate-200'
                  }`}
                  title={inst.desc}
                >
                  <div className="text-[10px] uppercase tracking-wider text-cyan-400">{inst.category}</div>
                  <div className="truncate text-xs font-semibold">{inst.name}</div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Synth / Sampler / Lo-Fi Controls */}
        <div className="lg:col-span-7 rounded-xl border border-slate-800 bg-[#121622] p-3">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300">
              {selectedTrack.instrument === 'sampler'
                ? 'Custom Sampler Engine'
                : selectedTrack.instrument === 'lofi'
                ? 'Lo-Fi Vinyl & Analog Warmth Engine'
                : '2-Oscillator Synth & Filter Rack'}
            </h3>
            {selectedTrack.instrument === 'sampler' && (
              <div className="flex items-center gap-2">
                <button
                  onClick={() => sampleInputRef.current?.click()}
                  className="flex items-center gap-1.5 rounded-md bg-amber-500 px-2.5 py-1 text-xs font-semibold text-slate-950 hover:bg-amber-400"
                >
                  <Upload className="h-3.5 w-3.5" />
                  Load Sample Audio
                </button>
                <span className="text-xs text-slate-400">
                  {selectedTrack.sampleName ?? 'No file loaded yet'}
                </span>
                <input
                  ref={sampleInputRef}
                  type="file"
                  accept="audio/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) onLoadSampleForTrack(selectedTrack.id, f);
                    e.target.value = '';
                  }}
                />
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 text-xs">
            <div className="rounded-lg border border-slate-800 bg-[#0b0d12] p-2">
              <div className="text-[10px] text-slate-400 mb-1">Osc 1 Wave</div>
              <select
                value={sp.osc1Wave}
                onChange={(e) => updateSynth({ osc1Wave: e.target.value as OscillatorType })}
                className="w-full rounded bg-slate-900 px-2 py-1 text-xs text-violet-300 outline-none"
              >
                <option value="sawtooth">Sawtooth</option>
                <option value="square">Square</option>
                <option value="triangle">Triangle</option>
                <option value="sine">Sine</option>
              </select>
            </div>

            <div className="rounded-lg border border-slate-800 bg-[#0b0d12] p-2">
              <div className="text-[10px] text-slate-400 mb-1">Osc 2 Wave</div>
              <select
                value={sp.osc2Wave}
                onChange={(e) => updateSynth({ osc2Wave: e.target.value as OscillatorType })}
                className="w-full rounded bg-slate-900 px-2 py-1 text-xs text-cyan-300 outline-none"
              >
                <option value="triangle">Triangle</option>
                <option value="sawtooth">Sawtooth</option>
                <option value="square">Square</option>
                <option value="sine">Sine</option>
              </select>
            </div>

            {[
              { label: 'Filter Cutoff', val: `${Math.round(sp.filterCutoff)} Hz`, min: 120, max: 12000, step: 50, v: sp.filterCutoff, set: (v: number) => updateSynth({ filterCutoff: v }) },
              { label: 'Resonance', val: sp.filterRes.toFixed(1), min: 0.2, max: 14, step: 0.2, v: sp.filterRes, set: (v: number) => updateSynth({ filterRes: v }) },
              { label: 'Attack', val: `${Math.round(sp.attack * 1000)}ms`, min: 0.002, max: 0.8, step: 0.01, v: sp.attack, set: (v: number) => updateSynth({ attack: v }) },
              { label: 'Decay', val: `${Math.round(sp.decay * 1000)}ms`, min: 0.03, max: 1.5, step: 0.02, v: sp.decay, set: (v: number) => updateSynth({ decay: v }) },
              { label: 'Sustain', val: `${Math.round(sp.sustain * 100)}%`, min: 0.05, max: 1, step: 0.05, v: sp.sustain, set: (v: number) => updateSynth({ sustain: v }) },
              { label: 'Release', val: `${Math.round(sp.release * 1000)}ms`, min: 0.03, max: 2, step: 0.03, v: sp.release, set: (v: number) => updateSynth({ release: v }) },
              { label: 'Osc 2 Detune', val: `${sp.osc2Detune} ct`, min: -40, max: 40, step: 1, v: sp.osc2Detune, set: (v: number) => updateSynth({ osc2Detune: v }) },
              { label: 'LFO Rate', val: `${sp.lfoRate.toFixed(1)} Hz`, min: 0.2, max: 14, step: 0.2, v: sp.lfoRate, set: (v: number) => updateSynth({ lfoRate: v }) },
              { label: 'LFO / Warble', val: `${Math.round((selectedTrack.instrument === 'lofi' ? sp.lofiWarble : sp.lfoDepth) * 100)}%`, min: 0, max: 1, step: 0.05, v: selectedTrack.instrument === 'lofi' ? sp.lofiWarble : sp.lfoDepth, set: (v: number) => updateSynth(selectedTrack.instrument === 'lofi' ? { lofiWarble: v } : { lfoDepth: v }) },
              { label: 'Vinyl Crackle', val: `${Math.round(sp.lofiCrackle * 100)}%`, min: 0, max: 1, step: 0.05, v: sp.lofiCrackle, set: (v: number) => updateSynth({ lofiCrackle: v }) },
            ].map((item) => (
              <div key={item.label} className="rounded-lg border border-slate-800 bg-[#0b0d12] p-2">
                <div className="flex justify-between text-[10px]">
                  <span className="text-slate-400">{item.label}</span>
                  <span className="font-mono text-slate-200">{item.val}</span>
                </div>
                <input
                  type="range"
                  min={item.min}
                  max={item.max}
                  step={item.step}
                  value={item.v}
                  onChange={(e) => item.set(Number(e.target.value))}
                  className="daw-slider mt-1.5 w-full"
                />
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Playable On-Screen Musical Keyboard */}
      <div className="rounded-xl border border-slate-800 bg-[#121622] p-3">
        <div className="mb-2 flex items-center justify-between text-xs">
          <div className="flex items-center gap-2 font-semibold text-slate-300">
            <Keyboard className="h-4 w-4 text-cyan-400" />
            In-App Playable Keyboard (C3 – C5)
          </div>
          <button
            onClick={() => setQwertyEnabled((v) => !v)}
            className={`rounded px-2 py-0.5 text-[11px] font-semibold ${
              qwertyEnabled ? 'bg-emerald-500/20 text-emerald-300' : 'bg-slate-800 text-slate-400'
            }`}
          >
            QWERTY Play: {qwertyEnabled ? 'ON (Z–M / Q–U)' : 'OFF'}
          </button>
        </div>

        <div className="flex h-24 gap-1 overflow-x-auto">
          {KEYBOARD_NOTES.map((midi) => {
            const name = midiToName(midi);
            const isSharp = name.includes('#');
            const isActive = activeKey === midi;
            return (
              <button
                key={midi}
                onMouseDown={() => playNote(midi)}
                className={`flex flex-1 min-w-[28px] flex-col justify-end rounded-b-md border p-1 text-center text-[10px] font-mono transition ${
                  isActive
                    ? 'border-cyan-300 bg-cyan-400 text-slate-950 font-bold'
                    : isSharp
                    ? 'border-slate-700 bg-slate-950 text-slate-400 hover:bg-slate-800'
                    : 'border-slate-600 bg-slate-100 text-slate-900 hover:bg-violet-100'
                }`}
              >
                {name}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
