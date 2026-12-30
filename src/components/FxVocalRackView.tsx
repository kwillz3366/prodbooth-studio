import React, { useEffect, useRef, useState } from 'react';
import { Crown, Lock, Mic, Mic2, RotateCcw, Sliders, Sparkles, Unlock, Volume2, Wand2 } from 'lucide-react';
import { audioEngine, MicTunerReading } from '../audio/audioEngine';
import { extractVocalNoteBlobs } from '../audio/autoTuneEngine';
import {
  BridgedPlugin,
  downloadLocalVstBridgeScript,
  fetchBridgedVstPlugins,
} from '../audio/vstBridgeClient';
import {
  DEFAULT_MASTER_FX,
  DEFAULT_TRACK_FX,
  EXCLUSIVE_PRO_CHAINS,
  MASTERING_PRESETS,
  VOCAL_PRESETS,
} from '../data/presets';
import {
  ExclusiveProChain,
  MasterFXParams,
  StudioProject,
  Track,
  TrackFXParams,
  VocalNoteOverride,
} from '../types/studio';

interface FxVocalRackViewProps {
  project: StudioProject;
  brandName: string;
  selectedTrack: Track;
  isProSubscriber: boolean;
  ownedChainIds: string[];
  onToggleProSubscription: () => void;
  onBuyProChain: (chain: ExclusiveProChain) => void;
  onGenerateVocalHarmonies?: (track: Track) => void;
  onApplyAutoTuneToTrack?: (trackId: string, overrides?: VocalNoteOverride[]) => void;
  onBypassAutoTuneOnTrack?: (trackId: string) => void;
  onUpdateTrack: (trackId: string, patch: Partial<Track>) => void;
  onUpdateProject: (patch: Partial<StudioProject>) => void;
  onNotify: (msg: string) => void;
}

export const FxVocalRackView: React.FC<FxVocalRackViewProps> = ({
  project,
  brandName,
  selectedTrack,
  isProSubscriber,
  ownedChainIds,
  onToggleProSubscription,
  onBuyProChain,
  onGenerateVocalHarmonies,
  onApplyAutoTuneToTrack,
  onBypassAutoTuneOnTrack,
  onUpdateTrack,
  onUpdateProject,
  onNotify,
}) => {
  const [rackMode, setRackMode] = useState<'mixing' | 'pro_vault'>('mixing');
  const [previewChainId, setPreviewChainId] = useState<string | null>(null);
  const [micTunerOn, setMicTunerOn] = useState(false);
  const [vstPlugins, setVstPlugins] = useState<BridgedPlugin[]>([]);
  const [diskVstCount, setDiskVstCount] = useState(0);
  const [vstBridgeConnected, setVstBridgeConnected] = useState(false);
  const [loadedVstId, setLoadedVstId] = useState<string | null>(null);
  const [vstParamVals, setVstParamVals] = useState<Record<string, number>>({});
  const [tunerReading, setTunerReading] = useState<MicTunerReading>({
    active: false,
    db: -60,
    hz: null,
    noteName: '--',
    cents: 0,
  });
  const previewBackupRef = useRef<{ trackId: string; fx: TrackFXParams } | null>(null);
  const previewTimerRef = useRef<number | null>(null);

  const fx: TrackFXParams = { ...DEFAULT_TRACK_FX, ...(selectedTrack.fx ?? {}) };
  const masterFx: MasterFXParams = project.masterFx ?? DEFAULT_MASTER_FX;

  useEffect(() => {
    return () => {
      if (previewTimerRef.current) window.clearTimeout(previewTimerRef.current);
      audioEngine.stopMicMonitor();
    };
  }, []);

  const handleScanVstBridge = async () => {
    const res = await fetchBridgedVstPlugins();
    setVstBridgeConnected(res.bridgeConnected);
    setVstPlugins([...res.builtinPlugins, ...res.diskPlugins]);
    setDiskVstCount(res.diskPlugins.length);
    if (res.bridgeConnected) {
      onNotify(
        `VST3/AU Bridge connected (${res.builtinPlugins.length} DSP bridge plugins + ${res.diskPlugins.length} desktop VST3/AU scanned).`
      );
    } else {
      onNotify('VST3 Bridge offline — start ProdBooth API server or run prodbooth-vst-bridge.mjs locally.');
    }
  };

  const handleLoadVstPlugin = (plugin: BridgedPlugin) => {
    setLoadedVstId(plugin.id);
    const defaults: Record<string, number> = {};
    for (const p of plugin.params ?? []) defaults[p.id] = p.default;
    setVstParamVals(defaults);
    onNotify(`Loaded ${plugin.format} plugin "${plugin.name}" onto ${selectedTrack.name} insert slot!`);
  };

  const handleChangeVstParam = (plugin: BridgedPlugin, paramId: string, val: number) => {
    setVstParamVals((prev) => ({ ...prev, [paramId]: val }));
    // Route bridged plugin parameters into real live Web Audio DSP bus
    if (plugin.id === 'vst-aurora-plate') {
      if (paramId === 'decay') updateFx({ reverbDecay: val });
      if (paramId === 'mix') updateFx({ reverbMix: val / 100 });
      if (paramId === 'tone') updateFx({ eqHighDb: Number((((val - 7500) / 6500) * 6).toFixed(1)) });
    } else if (plugin.id === 'vst-ott-multiband') {
      if (paramId === 'depth') updateFx({ compRatio: Number((1 + (val / 100) * 9).toFixed(1)) });
      if (paramId === 'threshold') updateFx({ compThreshold: val });
      if (paramId === 'drive') updateFx({ drive: val });
    } else if (plugin.id === 'vst-analog-tape') {
      if (paramId === 'drive') updateFx({ drive: val });
      if (paramId === 'warmth') updateFx({ eqLowDb: val });
      if (paramId === 'mix') updateFx({ chorusMix: Number(((val / 100) * 0.25).toFixed(2)) });
    }
  };

  useEffect(() => {
    if (!micTunerOn) return;
    const id = window.setInterval(() => {
      setTunerReading(audioEngine.getMicTunerReading());
    }, 100);
    return () => window.clearInterval(id);
  }, [micTunerOn]);

  const handleToggleMicTuner = async () => {
    if (micTunerOn) {
      audioEngine.stopMicMonitor();
      setMicTunerOn(false);
      setTunerReading({ active: false, db: -60, hz: null, noteName: '--', cents: 0 });
      return;
    }
    try {
      await audioEngine.startMicMonitor();
      setMicTunerOn(true);
      onNotify('Live Mic Input Check & Chromatic Tuner active!');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Microphone permission required for Live Tuner.');
    }
  };

  const handleTryDemoChain = (chain: ExclusiveProChain) => {
    if (previewTimerRef.current) {
      window.clearTimeout(previewTimerRef.current);
    }
    if (!previewBackupRef.current) {
      previewBackupRef.current = { trackId: selectedTrack.id, fx: { ...fx } };
    }
    const backup = previewBackupRef.current;
    setPreviewChainId(chain.id);
    onUpdateTrack(selectedTrack.id, { fx: { ...fx, ...chain.fxPatch } });
    onNotify(`6s Pro Preview: "${chain.name}" active on ${selectedTrack.name} — Buy or Start Pro to keep!`);

    previewTimerRef.current = window.setTimeout(() => {
      onUpdateTrack(backup.trackId, { fx: backup.fx });
      previewBackupRef.current = null;
      setPreviewChainId(null);
      onNotify(`6s preview ended for "${chain.name}". Unlock with Pro Pass or buy to keep!`);
    }, 6000);
  };

  const updateFx = (patch: Partial<TrackFXParams>) => {
    onUpdateTrack(selectedTrack.id, { fx: { ...fx, ...patch } });
  };

  const updateMasterFx = (patch: Partial<MasterFXParams>) => {
    onUpdateProject({ masterFx: { ...masterFx, ...patch } });
  };

  const handleAutoMaster = () => {
    onUpdateProject({ masterFx: { ...MASTERING_PRESETS.streaming.params } });
    onNotify('AI Auto-Master applied: Balanced EQ, Glue Compression & -1.0 dB Limiter!');
  };

  const retuneSpeed = fx.retuneSpeedMs ?? 18;
  const retuneLabel = retuneSpeed <= 6 ? 'Hard Robotic' : retuneSpeed <= 28 ? 'Modern Pop/Rap' : 'Natural Studio';

  return (
    <div className="flex h-full flex-col overflow-hidden bg-[#0e1119] text-xs text-slate-200">
      {/* Top Rack Mode Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-[#121622] px-3 py-1.5">
        <div className="flex items-center gap-2">
          <button
            onClick={() => setRackMode('mixing')}
            className={`flex items-center gap-1.5 rounded-md px-3 py-1 font-semibold transition ${
              rackMode === 'mixing' ? 'bg-cyan-600 text-white' : 'text-slate-400 hover:text-white'
            }`}
          >
            <Sliders className="h-3.5 w-3.5" /> Pro Mixing, Auto-Tune & Mastering
          </button>
          <button
            onClick={() => setRackMode('pro_vault')}
            className={`flex items-center gap-1.5 rounded-md px-3 py-1 font-semibold transition ${
              rackMode === 'pro_vault'
                ? 'bg-gradient-to-r from-amber-500 to-pink-500 text-slate-950'
                : 'border border-amber-500/40 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20'
            }`}
          >
            <Crown className="h-3.5 w-3.5" /> Exclusive Pro Vocal Chains & FX Vault
          </button>
        </div>

        <div className="flex items-center gap-2">
          <span className="rounded bg-violet-500/20 px-2 py-0.5 font-semibold text-violet-300">
            Track: {selectedTrack.name}
          </span>
          <button
            onClick={onToggleProSubscription}
            className={`flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px] font-bold transition ${
              isProSubscriber
                ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/40'
                : 'bg-gradient-to-r from-amber-500 to-orange-500 text-slate-950'
            }`}
          >
            <Crown className="h-3.5 w-3.5" />
            {isProSubscriber ? 'Pro Pass Active ($9.99/mo)' : 'Unlock Pro ($9.99/mo)'}
          </button>
        </div>
      </div>

      {rackMode === 'mixing' ? (
        <div className="grid flex-1 grid-cols-1 gap-3 overflow-auto p-3 lg:grid-cols-12">
          {/* Left 7 Cols: Easy Mix Helpers + Auto-Tune + Full FX */}
          <div className="lg:col-span-7 flex flex-col gap-3">
            {/* Easy 1-Click Mix Assistants */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-[#121622] px-3 py-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="flex items-center gap-1 font-bold text-cyan-300">
                  <Wand2 className="h-3.5 w-3.5" /> Easy Mix:
                </span>
                <button
                  onClick={() => {
                    updateFx({ hpfHz: 100, eqLowDb: -2, eqHighDb: 2.5 });
                    onNotify('Cut low-end mud (HPF 100Hz) & added vocal clarity!');
                  }}
                  className="rounded border border-slate-700 bg-[#0b0d12] px-2 py-1 text-[11px] hover:border-cyan-400"
                >
                  Clear Mud
                </button>
                <button
                  onClick={() => {
                    updateFx({ chorusMix: 0.35, reverbMix: 0.25, delayMix: 0.16 });
                    onNotify('Added Wide Stereo Hook FX!');
                  }}
                  className="rounded border border-slate-700 bg-[#0b0d12] px-2 py-1 text-[11px] hover:border-cyan-400"
                >
                  Wide Stereo Hook
                </button>
                <button
                  onClick={() => {
                    updateFx({ compThreshold: -20, compRatio: 5, drive: 18, eqHighDb: 3 });
                    onNotify('Applied Punchy Sit-in-Mix compression!');
                  }}
                  className="rounded border border-slate-700 bg-[#0b0d12] px-2 py-1 text-[11px] hover:border-cyan-400"
                >
                  Sit in Mix
                </button>
              </div>
              <button
                onClick={() => updateFx({ ...DEFAULT_TRACK_FX })}
                className="flex items-center gap-1 rounded border border-slate-700 px-2 py-1 text-[11px] text-slate-300 hover:bg-slate-800"
              >
                <RotateCcw className="h-3 w-3" /> Reset FX
              </button>
            </div>

            {/* State-of-the-Art Auto-Tune & Vocal Studio */}
            <div className="rounded-xl border border-amber-500/30 bg-[#121622] p-3">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-bold text-amber-300">
                  <Mic2 className="h-4 w-4" />
                  <span>Pro Auto-Tune & Vocal Chain</span>
                  <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] text-emerald-300">
                    Key: {project.globalKey} {project.globalScale}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1">
                  {(Object.keys(VOCAL_PRESETS) as TrackFXParams['vocalPreset'][]).map((key) => (
                    <button
                      key={key}
                      onClick={() => updateFx(VOCAL_PRESETS[key].patch)}
                      className={`rounded-md px-2 py-0.5 text-[10px] font-medium transition ${
                        fx.vocalPreset === key
                          ? 'bg-amber-500 text-slate-950 font-semibold'
                          : 'border border-slate-700 bg-[#0b0d12] text-slate-300 hover:border-slate-500'
                      }`}
                    >
                      {VOCAL_PRESETS[key].name}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                <div className="rounded-lg border border-slate-800 bg-[#0b0d12] p-2">
                  <div className="flex justify-between text-[10px]">
                    <span className="text-slate-400">Auto-Tune Mix</span>
                    <span className="font-mono text-amber-300">{fx.autoTuneStrength}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={fx.autoTuneStrength}
                    onChange={(e) => updateFx({ autoTuneStrength: Number(e.target.value) })}
                    className="daw-slider mt-1.5 w-full"
                  />
                </div>

                <div className="rounded-lg border border-slate-800 bg-[#0b0d12] p-2">
                  <div className="flex justify-between text-[10px]">
                    <span className="text-slate-400">Retune ({retuneLabel})</span>
                    <span className="font-mono text-amber-300">{retuneSpeed} ms</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={retuneSpeed}
                    onChange={(e) => updateFx({ retuneSpeedMs: Number(e.target.value) })}
                    className="daw-slider mt-1.5 w-full"
                  />
                </div>

                <div className="rounded-lg border border-slate-800 bg-[#0b0d12] p-2">
                  <div className="flex justify-between text-[10px]">
                    <span className="text-slate-400">Humanize (Vibrato)</span>
                    <span className="font-mono text-cyan-300">{fx.autoTuneHumanize ?? 25}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={fx.autoTuneHumanize ?? 25}
                    onChange={(e) => updateFx({ autoTuneHumanize: Number(e.target.value) })}
                    className="daw-slider mt-1.5 w-full"
                  />
                </div>

                <div className="rounded-lg border border-slate-800 bg-[#0b0d12] p-2">
                  <div className="flex justify-between text-[10px]">
                    <span className="text-slate-400">Formant / Throat</span>
                    <span className="font-mono text-amber-300">
                      {(fx.formantShift ?? 0) > 0 ? `+${fx.formantShift}` : fx.formantShift ?? 0} st
                    </span>
                  </div>
                  <input
                    type="range"
                    min={-12}
                    max={12}
                    step={1}
                    value={fx.formantShift ?? 0}
                    onChange={(e) => updateFx({ formantShift: Number(e.target.value) })}
                    className="daw-slider mt-1.5 w-full"
                  />
                </div>

                <div className="rounded-lg border border-slate-800 bg-[#0b0d12] p-2">
                  <div className="flex justify-between text-[10px]">
                    <span className="text-slate-400">De-Esser</span>
                    <span className="font-mono text-amber-300">{fx.deEsser}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={fx.deEsser}
                    onChange={(e) => updateFx({ deEsser: Number(e.target.value) })}
                    className="daw-slider mt-1.5 w-full"
                  />
                </div>

                <div className="rounded-lg border border-slate-800 bg-[#0b0d12] p-2">
                  <div className="flex justify-between text-[10px]">
                    <span className="text-slate-400">Noise Gate</span>
                    <span className="font-mono text-amber-300">{fx.noiseGateDb} dB</span>
                  </div>
                  <input
                    type="range"
                    min={-70}
                    max={-15}
                    value={fx.noiseGateDb}
                    onChange={(e) => updateFx({ noiseGateDb: Number(e.target.value) })}
                    className="daw-slider mt-1.5 w-full"
                  />
                </div>

                <div className="rounded-lg border border-slate-800 bg-[#0b0d12] p-2 sm:col-span-2">
                  <div className="flex justify-between text-[10px]">
                    <span className="text-slate-400">Vocal Doubler (Haas Stereo Width)</span>
                    <span className="font-mono text-amber-300">{fx.vocalDoubler}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={fx.vocalDoubler}
                    onChange={(e) => updateFx({ vocalDoubler: Number(e.target.value) })}
                    className="daw-slider mt-1.5 w-full"
                  />
                </div>
              </div>

              {/* Pro YIN + TD-PSOLA Auto-Tune Processing Bar & Pitch Graph */}
              <div className="mt-2.5 rounded-lg border border-cyan-500/30 bg-[#080b12] p-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-[10px]">
                    <span className="font-bold text-cyan-300">
                      ProdBooth Auto-Tune Pro (YIN Pitch Tracker + TD-PSOLA)
                    </span>
                    <span className="ml-2 text-slate-400">
                      Key: {project.globalKey} {project.globalScale} • Auto-tunes on vocal rec + non-destructive clip re-tune
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {onApplyAutoTuneToTrack && (
                      <button
                        onClick={() => onApplyAutoTuneToTrack(selectedTrack.id)}
                        className="rounded-md bg-cyan-500 px-2.5 py-1 text-[10px] font-bold text-slate-950 hover:bg-cyan-400"
                        title="Process all vocal/audio clips on this track with current Strength, Retune Speed, Humanize & Key"
                      >
                        Apply Auto-Tune to Vocals
                      </button>
                    )}
                    {onBypassAutoTuneOnTrack && (
                      <button
                        onClick={() => onBypassAutoTuneOnTrack(selectedTrack.id)}
                        className="rounded-md border border-slate-700 bg-slate-900 px-2 py-1 text-[10px] font-semibold text-slate-300 hover:border-slate-500"
                        title="Restore original raw un-tuned vocal audio non-destructively"
                      >
                        Restore Raw
                      </button>
                    )}
                  </div>
                </div>

                {(() => {
                  const tunedClip = selectedTrack.clips.find(
                    (c) => c.kind === 'audio' && c.audio?.autoTuneTelemetry && c.audio.autoTuneTelemetry.length > 0
                  );
                  const pts = tunedClip?.audio?.autoTuneTelemetry;
                  if (!pts || pts.length === 0) return null;
                  const W = 560;
                  const H = 68;
                  const voicedPts = pts.filter((p) => p.voiced);
                  if (voicedPts.length < 2) return null;
                  const minM = Math.min(...voicedPts.map((p) => Math.min(p.detectedMidi, p.correctedMidi))) - 2;
                  const maxM = Math.max(...voicedPts.map((p) => Math.max(p.detectedMidi, p.correctedMidi))) + 2;
                  const span = Math.max(6, maxM - minM);
                  const toY = (m: number) => H - ((m - minM) / span) * (H - 10) - 5;

                  const rawSegs: string[] = [];
                  const tunedSegs: string[] = [];
                  pts.forEach((p, idx) => {
                    if (!p.voiced) return;
                    const x = (idx / Math.max(1, pts.length - 1)) * W;
                    const prevVoiced = idx > 0 && pts[idx - 1].voiced;
                    rawSegs.push(`${prevVoiced ? 'L' : 'M'} ${x.toFixed(1)},${toY(p.detectedMidi).toFixed(1)}`);
                    tunedSegs.push(`${prevVoiced ? 'L' : 'M'} ${x.toFixed(1)},${toY(p.correctedMidi).toFixed(1)}`);
                  });
                  return (
                    <div className="mt-2">
                      <div className="mb-1 flex items-center justify-between text-[9px] text-slate-400">
                        <span>Pitch Correction Graph ({tunedClip?.name})</span>
                        <span className="flex items-center gap-3">
                          <span className="text-amber-400">--- Raw Pitch</span>
                          <span className="text-cyan-300">━━ Auto-Tuned ({project.globalKey} {project.globalScale})</span>
                        </span>
                      </div>
                      <svg viewBox={`0 0 ${W} ${H}`} className="h-16 w-full rounded bg-[#05070b] border border-slate-800/80">
                        <path d={rawSegs.join(' ')} fill="none" stroke="#f59e0b" strokeWidth="1.4" strokeDasharray="3 3" opacity="0.75" />
                        <path d={tunedSegs.join(' ')} fill="none" stroke="#22d3ee" strokeWidth="2" />
                      </svg>

                      {/* Flex-Pitch / Melodyne Note Blob Pitch Editor */}
                      {(() => {
                        const blobs = extractVocalNoteBlobs(pts).slice(0, 12);
                        if (blobs.length === 0 || !tunedClip?.audio) return null;
                        const curOverrides = tunedClip.audio.noteOverrides ?? [];
                        const shiftBlob = (blob: typeof blobs[number], delta: number) => {
                          const existing = curOverrides.find(
                            (o) => Math.abs(o.startSec - blob.startSec) < 0.02
                          );
                          const nextSemi = Math.max(-12, Math.min(12, (existing?.semitoneOffset ?? 0) + delta));
                          const nextOverrides = [
                            ...curOverrides.filter((o) => Math.abs(o.startSec - blob.startSec) >= 0.02),
                            ...(nextSemi !== 0
                              ? [
                                  {
                                    id: existing?.id ?? `ov-${blob.id}`,
                                    startSec: blob.startSec,
                                    endSec: blob.endSec,
                                    semitoneOffset: nextSemi,
                                  },
                                ]
                              : []),
                          ];
                          onApplyAutoTuneToTrack?.(selectedTrack.id, nextOverrides);
                        };
                        return (
                          <div className="mt-2 rounded border border-slate-800 bg-[#05070b] p-2">
                            <div className="mb-1 flex items-center justify-between text-[9px] text-slate-400">
                              <span className="font-semibold text-cyan-300">
                                Flex-Pitch Note Blobs (Click −/+ st to manually re-pitch individual vocal notes)
                              </span>
                              <span>{blobs.length} detected notes</span>
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {blobs.map((b) => {
                                const ov = curOverrides.find(
                                  (o) => Math.abs(o.startSec - b.startSec) < 0.02
                                );
                                const semi = ov?.semitoneOffset ?? 0;
                                return (
                                  <div
                                    key={b.id}
                                    className="flex items-center gap-1 rounded border border-slate-700 bg-slate-900/90 px-1.5 py-0.5 text-[10px]"
                                  >
                                    <span className="font-mono font-bold text-white">{b.noteName}</span>
                                    <span className="text-[9px] text-slate-500">{b.startSec.toFixed(1)}s</span>
                                    <button
                                      type="button"
                                      onClick={() => shiftBlob(b, -1)}
                                      className="rounded bg-slate-800 px-1 text-slate-300 hover:bg-slate-700"
                                      title="Drop note 1 semitone"
                                    >
                                      −
                                    </button>
                                    <span
                                      className={`min-w-[22px] text-center font-mono text-[9px] ${
                                        semi !== 0 ? 'text-amber-300 font-bold' : 'text-slate-400'
                                      }`}
                                    >
                                      {semi > 0 ? `+${semi}` : semi}st
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => shiftBlob(b, 1)}
                                      className="rounded bg-slate-800 px-1 text-slate-300 hover:bg-slate-700"
                                      title="Raise note 1 semitone"
                                    >
                                      +
                                    </button>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })()}
                    </div>
                  );
                })()}
              </div>

              {/* Live Mic Tuner & AI Vocal Harmonies */}
              <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800 bg-[#0b0d12] px-2.5 py-2">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    onClick={handleToggleMicTuner}
                    className={`flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px] font-bold transition ${
                      micTunerOn
                        ? 'bg-emerald-500 text-slate-950'
                        : 'border border-slate-700 bg-slate-900 text-slate-200 hover:border-emerald-400'
                    }`}
                  >
                    <Mic className="h-3 w-3" />
                    {micTunerOn ? 'Stop Mic Tuner' : 'Live Mic Tuner'}
                  </button>
                  {micTunerOn && (
                    <div className="flex items-center gap-2 font-mono text-[11px]">
                      <span className="rounded bg-slate-900 px-2 py-0.5 font-black text-cyan-300">
                        {tunerReading.noteName}
                      </span>
                      <span className="text-slate-400">
                        {tunerReading.hz ? `${tunerReading.hz} Hz` : 'Listening...'}
                      </span>
                      <span
                        className={
                          Math.abs(tunerReading.cents) <= 12
                            ? 'text-emerald-400'
                            : 'text-amber-300'
                        }
                      >
                        {tunerReading.cents > 0 ? `+${tunerReading.cents}c` : `${tunerReading.cents}c`}
                      </span>
                      <span className="text-slate-400">{Math.round(tunerReading.db)} dB</span>
                    </div>
                  )}
                </div>

                {onGenerateVocalHarmonies && (
                  <button
                    onClick={() => onGenerateVocalHarmonies(selectedTrack)}
                    className="flex items-center gap-1.5 rounded-md border border-fuchsia-500/40 bg-fuchsia-500/15 px-2.5 py-1 text-[11px] font-bold text-fuchsia-200 hover:bg-fuchsia-500/25"
                    title="Creates stereo-panned +3rd & +5th pitch-shifted vocal harmony tracks from your audio clips"
                  >
                    <Sparkles className="h-3 w-3" /> Generate +3rd/+5th Harmonies
                  </button>
                )}
              </div>
            </div>

            {/* Live 4-Band Parametric EQ Curve Visualizer */}
            <div className="mb-3 rounded-lg border border-slate-800 bg-[#080a0f] p-2.5">
              <div className="mb-1 flex items-center justify-between text-[10px]">
                <span className="font-bold uppercase tracking-wider text-cyan-300">
                  Visual Parametric EQ (HPF + 3-Band Curve)
                </span>
                <span className="font-mono text-slate-400">
                  HPF {fx.hpfHz ?? 30}Hz • L {fx.eqLowDb > 0 ? `+${fx.eqLowDb}` : fx.eqLowDb}dB • M{' '}
                  {fx.eqMidDb > 0 ? `+${fx.eqMidDb}` : fx.eqMidDb}dB • H{' '}
                  {fx.eqHighDb > 0 ? `+${fx.eqHighDb}` : fx.eqHighDb}dB
                </span>
              </div>
              {(() => {
                const W = 560;
                const H = 84;
                const pts: string[] = [];
                const hpf = fx.hpfHz ?? 30;
                for (let x = 0; x <= W; x += 8) {
                  const freq = 20 * Math.pow(1000, x / W); // 20Hz..20kHz log scale
                  const hpfAtten = freq < hpf ? -18 * Math.min(1, Math.log2(hpf / Math.max(15, freq)) * 0.85) : 0;
                  const lowGain = fx.eqLowDb / (1 + Math.pow(freq / 180, 2));
                  const midDist = Math.log2(freq / 1200);
                  const midGain = fx.eqMidDb * Math.exp(-(midDist * midDist) / 0.85);
                  const highGain = fx.eqHighDb / (1 + Math.pow(5200 / freq, 2));
                  const db = Math.max(-18, Math.min(14, hpfAtten + lowGain + midGain + highGain));
                  const y = H * 0.45 - (db / 18) * (H * 0.42);
                  pts.push(`${x},${y.toFixed(1)}`);
                }
                const linePath = `M ${pts.join(' L ')}`;
                const areaPath = `${linePath} L ${W},${H} L 0,${H} Z`;
                return (
                  <svg viewBox={`0 0 ${W} ${H}`} className="h-20 w-full overflow-visible">
                    <line x1="0" y1={H * 0.45} x2={W} y2={H * 0.45} stroke="#1e293b" strokeDasharray="3 3" />
                    {[50, 120, 400, 1200, 4000, 10000].map((f) => {
                      const gx = (Math.log10(f / 20) / 3) * W;
                      return (
                        <g key={f}>
                          <line x1={gx} y1="0" x2={gx} y2={H} stroke="#151c2c" />
                          <text x={gx + 2} y={H - 3} fill="#475569" fontSize="8">
                            {f >= 1000 ? `${f / 1000}k` : f}
                          </text>
                        </g>
                      );
                    })}
                    <path d={areaPath} fill="rgba(34,211,238,0.14)" />
                    <path d={linePath} fill="none" stroke="#22d3ee" strokeWidth="2" />
                  </svg>
                );
              })()}
            </div>

            {/* Full Studio Mixing Rack */}
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              {[
                { label: 'HPF Mud Cut', val: `${fx.hpfHz ?? 30} Hz`, min: 20, max: 300, step: 5, v: fx.hpfHz ?? 30, set: (v: number) => updateFx({ hpfHz: v }) },
                { label: 'EQ Low (120Hz)', val: `${fx.eqLowDb > 0 ? '+' : ''}${fx.eqLowDb} dB`, min: -12, max: 12, step: 0.5, v: fx.eqLowDb, set: (v: number) => updateFx({ eqLowDb: v }) },
                { label: 'EQ Mid (1.2kHz)', val: `${fx.eqMidDb > 0 ? '+' : ''}${fx.eqMidDb} dB`, min: -12, max: 12, step: 0.5, v: fx.eqMidDb, set: (v: number) => updateFx({ eqMidDb: v }) },
                { label: 'EQ High (7.8kHz)', val: `${fx.eqHighDb > 0 ? '+' : ''}${fx.eqHighDb} dB`, min: -12, max: 12, step: 0.5, v: fx.eqHighDb, set: (v: number) => updateFx({ eqHighDb: v }) },
                { label: 'Comp Threshold', val: `${fx.compThreshold} dB`, min: -40, max: 0, step: 1, v: fx.compThreshold, set: (v: number) => updateFx({ compThreshold: v }) },
                { label: 'Comp Ratio', val: `${fx.compRatio}:1`, min: 1, max: 12, step: 0.5, v: fx.compRatio, set: (v: number) => updateFx({ compRatio: v }) },
                { label: 'Analog Drive', val: `${fx.drive}%`, min: 0, max: 100, step: 1, v: fx.drive, set: (v: number) => updateFx({ drive: v }) },
                { label: 'Stereo Chorus', val: `${Math.round((fx.chorusMix ?? 0) * 100)}%`, min: 0, max: 0.8, step: 0.02, v: fx.chorusMix ?? 0, set: (v: number) => updateFx({ chorusMix: v }) },
                { label: 'Reverb Mix', val: `${Math.round(fx.reverbMix * 100)}%`, min: 0, max: 0.8, step: 0.02, v: fx.reverbMix, set: (v: number) => updateFx({ reverbMix: v }) },
                { label: 'Reverb Decay', val: `${fx.reverbDecay.toFixed(1)}s`, min: 0.4, max: 4.0, step: 0.1, v: fx.reverbDecay, set: (v: number) => updateFx({ reverbDecay: v }) },
                { label: 'Delay Mix', val: `${Math.round(fx.delayMix * 100)}%`, min: 0, max: 0.7, step: 0.02, v: fx.delayMix, set: (v: number) => updateFx({ delayMix: v }) },
                { label: 'Sidechain Pump', val: `${fx.sidechainDuck ?? 0}%`, min: 0, max: 100, step: 5, v: fx.sidechainDuck ?? 0, set: (v: number) => updateFx({ sidechainDuck: v }) },
              ].map((ctrl) => (
                <div key={ctrl.label} className="rounded-xl border border-slate-800 bg-[#121622] p-2.5">
                  <div className="flex justify-between text-[10px]">
                    <span className="text-slate-400">{ctrl.label}</span>
                    <span className="font-mono font-semibold text-cyan-300">{ctrl.val}</span>
                  </div>
                  <input
                    type="range"
                    min={ctrl.min}
                    max={ctrl.max}
                    step={ctrl.step}
                    value={ctrl.v}
                    onChange={(e) => ctrl.set(Number(e.target.value))}
                    className="daw-slider mt-1.5 w-full"
                  />
                </div>
              ))}
            </div>

            {/* External VST3 / AU Plugin Bridge */}
            <div className="rounded-xl border border-indigo-500/30 bg-[#101423] p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-[11px]">
                  <span className="font-bold text-indigo-300">VST3 / AU External Plugin Bridge</span>
                  <span className="ml-2 text-slate-400">
                    {vstBridgeConnected
                      ? `Online • ${vstPlugins.length} plugins (${diskVstCount} local disk)`
                      : 'Scan bridged DSP plugins or download local Mac/Win VST3 bridge'}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => void handleScanVstBridge()}
                    className="rounded-md bg-indigo-500 px-2.5 py-1 text-[10px] font-bold text-white hover:bg-indigo-400"
                  >
                    Scan VST3 / AU
                  </button>
                  <button
                    onClick={downloadLocalVstBridgeScript}
                    className="rounded-md border border-slate-700 bg-slate-900 px-2 py-1 text-[10px] font-semibold text-slate-300 hover:border-indigo-400"
                    title="Download prodbooth-vst-bridge.mjs to scan local Mac/Windows VST3/AU folders"
                  >
                    Get Desktop Helper
                  </button>
                </div>
              </div>

              {vstPlugins.length > 0 && (
                <div className="mt-2.5 space-y-2">
                  <div className="flex flex-wrap gap-1.5">
                    {vstPlugins.map((plg) => (
                      <button
                        key={plg.id}
                        onClick={() => handleLoadVstPlugin(plg)}
                        className={`rounded-md border px-2.5 py-1 text-[10px] font-semibold transition ${
                          loadedVstId === plg.id
                            ? 'border-indigo-400 bg-indigo-500/25 text-indigo-100'
                            : 'border-slate-700 bg-[#0b0d12] text-slate-300 hover:border-slate-500'
                        }`}
                      >
                        [{plg.format}] {plg.name}
                      </button>
                    ))}
                  </div>
                  {(() => {
                    const activePlg = vstPlugins.find((p) => p.id === loadedVstId);
                    if (!activePlg || !activePlg.params?.length) return null;
                    return (
                      <div className="grid grid-cols-3 gap-2 rounded-lg border border-slate-800 bg-[#0b0d12] p-2">
                        {activePlg.params.map((pm) => {
                          const v = vstParamVals[pm.id] ?? pm.default;
                          return (
                            <div key={pm.id}>
                              <div className="flex justify-between text-[10px]">
                                <span className="text-slate-400">{pm.label}</span>
                                <span className="font-mono text-indigo-300">
                                  {v} {pm.unit}
                                </span>
                              </div>
                              <input
                                type="range"
                                min={pm.min}
                                max={pm.max}
                                step={pm.step}
                                value={v}
                                onChange={(e) => handleChangeVstParam(activePlg, pm.id, Number(e.target.value))}
                                className="daw-slider mt-1 w-full"
                              />
                            </div>
                          );
                        })}
                      </div>
                    );
                  })()}
                </div>
              )}
            </div>
          </div>

          {/* Right 5 Cols: Master Bus Mastering Suite */}
          <div className="lg:col-span-5 flex flex-col gap-3 rounded-xl border border-violet-500/30 bg-gradient-to-b from-[#151929] to-[#10131d] p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="flex items-center gap-1.5 text-sm font-bold text-white">
                  <Volume2 className="h-4 w-4 text-violet-400" /> Master Bus Mastering
                </div>
                <p className="text-[11px] text-slate-400">
                  Real-time mastering EQ, glue compression & brickwall limiter.
                </p>
              </div>
              <button
                onClick={handleAutoMaster}
                className="flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-violet-600 to-cyan-600 px-3 py-1.5 text-xs font-semibold text-white hover:brightness-110"
              >
                <Sparkles className="h-3.5 w-3.5" /> 1-Click Auto-Master
              </button>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {(Object.keys(MASTERING_PRESETS) as MasterFXParams['preset'][]).map((key) => (
                <button
                  key={key}
                  onClick={() => updateMasterFx(MASTERING_PRESETS[key].params)}
                  className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition ${
                    masterFx.preset === key
                      ? 'bg-violet-600 text-white'
                      : 'border border-slate-700 bg-[#0b0d12] text-slate-300 hover:border-slate-500'
                  }`}
                >
                  {MASTERING_PRESETS[key].name}
                </button>
              ))}
            </div>

            {/* Loudness Target Calibration */}
            <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-slate-800 bg-[#0b0d12] px-2.5 py-2">
              <span className="text-[10px] font-bold uppercase tracking-wide text-slate-400">
                Loudness Target:
              </span>
              {[
                {
                  label: '-14 LUFS Spotify/YT',
                  patch: { compThreshold: -12, limiterCeilingDb: -1.0, highDb: 1.5, stereoWidth: 1.1 },
                  msg: 'Calibrated Master Bus for -14 LUFS Spotify / YouTube (-1.0 dBTP ceiling)!',
                },
                {
                  label: '-11 LUFS Apple Music',
                  patch: { compThreshold: -15, limiterCeilingDb: -0.8, highDb: 2.0, stereoWidth: 1.15 },
                  msg: 'Calibrated Master Bus for -11 LUFS Apple Music!',
                },
                {
                  label: '-9 LUFS Club / SoundCloud',
                  patch: { compThreshold: -18, limiterCeilingDb: -0.3, lowDb: 2.0, stereoWidth: 1.25 },
                  msg: 'Calibrated Master Bus for -9 LUFS Club / SoundCloud punch!',
                },
              ].map((t) => (
                <button
                  key={t.label}
                  onClick={() => {
                    updateMasterFx(t.patch);
                    onNotify(t.msg);
                  }}
                  className="rounded border border-violet-500/30 bg-violet-500/10 px-2 py-0.5 text-[10px] font-semibold text-violet-200 hover:bg-violet-500/25"
                >
                  {t.label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              {[
                { label: 'Master Low', val: `${masterFx.lowDb > 0 ? '+' : ''}${masterFx.lowDb} dB`, min: -6, max: 6, step: 0.5, v: masterFx.lowDb, set: (v: number) => updateMasterFx({ lowDb: v }) },
                { label: 'Master Mid', val: `${masterFx.midDb > 0 ? '+' : ''}${masterFx.midDb} dB`, min: -6, max: 6, step: 0.5, v: masterFx.midDb, set: (v: number) => updateMasterFx({ midDb: v }) },
                { label: 'Master High', val: `${masterFx.highDb > 0 ? '+' : ''}${masterFx.highDb} dB`, min: -6, max: 6, step: 0.5, v: masterFx.highDb, set: (v: number) => updateMasterFx({ highDb: v }) },
                { label: 'Bus Glue Comp', val: `${masterFx.compThreshold} dB`, min: -24, max: 0, step: 1, v: masterFx.compThreshold, set: (v: number) => updateMasterFx({ compThreshold: v }) },
                { label: 'Limiter Ceiling', val: `${masterFx.limiterCeilingDb} dB`, min: -6, max: -0.1, step: 0.1, v: masterFx.limiterCeilingDb, set: (v: number) => updateMasterFx({ limiterCeilingDb: v }) },
                { label: 'Stereo Width', val: `${Math.round(masterFx.stereoWidth * 100)}%`, min: 0.5, max: 1.5, step: 0.05, v: masterFx.stereoWidth, set: (v: number) => updateMasterFx({ stereoWidth: v }) },
              ].map((m) => (
                <div key={m.label} className="rounded-lg border border-slate-800 bg-[#0b0d12] p-2.5">
                  <div className="flex justify-between text-[11px]">
                    <span className="text-slate-400">{m.label}</span>
                    <span className="font-mono font-semibold text-violet-300">{m.val}</span>
                  </div>
                  <input
                    type="range"
                    min={m.min}
                    max={m.max}
                    step={m.step}
                    value={m.v}
                    onChange={(e) => m.set(Number(e.target.value))}
                    className="daw-slider mt-1.5 w-full"
                  />
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : (
        /* Exclusive Pro Vocal Chains & FX Vault */
        <div className="flex-1 overflow-auto p-4">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/30 bg-gradient-to-r from-[#1f1912] via-[#171625] to-[#111522] p-4">
            <div>
              <div className="flex items-center gap-2">
                <Crown className="h-5 w-5 text-amber-400" />
                <h3 className="text-sm font-bold text-white">
                  {brandName} Signature Pro Vocal Chains & Exclusive FX
                </h3>
              </div>
              <p className="mt-1 text-xs text-slate-300">
                Studio-engineered vocal chains & mixing racks exclusive to {brandName}. Buy individually forever OR subscribe to <strong>Pro Pass ($9.99/mo)</strong> to unlock every exclusive chain + 128 tracks + 100% DSP royalties.
              </p>
            </div>
            <button
              onClick={onToggleProSubscription}
              className={`rounded-lg px-4 py-2 text-xs font-bold shadow transition ${
                isProSubscriber
                  ? 'bg-emerald-500 text-slate-950'
                  : 'bg-gradient-to-r from-amber-400 to-orange-500 text-slate-950 hover:brightness-110'
              }`}
            >
              {isProSubscriber ? '✓ Pro Pass Active (All Unlocked)' : 'Start Pro Pass — $9.99/mo'}
            </button>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {EXCLUSIVE_PRO_CHAINS.map((chain) => {
              const unlocked = isProSubscriber || ownedChainIds.includes(chain.id);
              const isApplied = fx.proChainId === chain.id;
              return (
                <div
                  key={chain.id}
                  className={`flex flex-col justify-between rounded-xl border p-3.5 transition ${
                    isApplied
                      ? 'border-amber-400 bg-amber-500/10'
                      : 'border-slate-800 bg-[#121622] hover:border-slate-700'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="rounded bg-amber-500/20 px-2 py-0.5 text-[10px] font-bold text-amber-300">
                        {chain.badge}
                      </span>
                      <span className="text-[11px] font-semibold text-slate-400">{chain.category}</span>
                    </div>
                    <h4 className="mt-2 text-sm font-bold text-white">{chain.name}</h4>
                    <p className="mt-1 text-xs text-slate-400">{chain.description}</p>
                  </div>

                  <div className="mt-3 flex items-center justify-between gap-2 border-t border-slate-800 pt-3">
                    {unlocked ? (
                      <button
                        onClick={() => {
                          updateFx(chain.fxPatch);
                          onNotify(`Applied Pro Chain "${chain.name}" to ${selectedTrack.name}!`);
                        }}
                        className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-emerald-600 py-1.5 font-semibold text-white hover:bg-emerald-500"
                      >
                        <Unlock className="h-3.5 w-3.5" />
                        {isApplied ? 'Active on Track' : `Apply to ${selectedTrack.name}`}
                      </button>
                    ) : (
                      <>
                        <button
                          onClick={() => handleTryDemoChain(chain)}
                          className={`rounded-lg border px-3 py-1.5 font-semibold transition ${
                            previewChainId === chain.id
                              ? 'border-cyan-400 bg-cyan-500/20 text-cyan-200 animate-pulse'
                              : 'border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700'
                          }`}
                        >
                          {previewChainId === chain.id ? 'Previewing (6s)...' : '6s Demo'}
                        </button>
                        <button
                          onClick={() => {
                            if (previewTimerRef.current) window.clearTimeout(previewTimerRef.current);
                            previewBackupRef.current = null;
                            setPreviewChainId(null);
                            onBuyProChain(chain);
                          }}
                          className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-amber-500 py-1.5 font-bold text-slate-950 hover:bg-amber-400"
                        >
                          <Lock className="h-3.5 w-3.5" /> Buy ${chain.priceUsd} (or Pro)
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
