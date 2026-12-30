import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  Bot,
  ChevronDown,
  Download,
  FileText,
  FolderOpen,
  Globe,
  GraduationCap,
  Home,
  LayoutGrid,
  Library,
  Lock,
  Menu,
  Mic,
  Pause,
  Play,
  Redo2,
  Repeat,
  RotateCcw,
  Save,
  Sliders,
  SlidersHorizontal,
  Sparkles,
  Square,
  Undo2,
  Users,
  Volume2,
  Wand2,
} from 'lucide-react';
import { audioEngine } from '../audio/audioEngine';
import { DEFAULT_METRONOME_SETTINGS, DEFAULT_RECORDING_SYNC, NOTE_NAMES, SCALES } from '../data/presets';
import {
  BitDepth,
  MetronomeSound,
  MetronomeSubdivision,
  SampleRate,
  ScaleName,
  SnapResolution,
  StudioProject,
  TimeSignature,
} from '../types/studio';

export const BRAND_NAME = 'PRODBOOTH';

interface TopTransportBarProps {
  project: StudioProject;
  isProSubscriber: boolean;
  onOpenProCheckout: () => void;
  isPlaying: boolean;
  isRecording: boolean;
  countInBeatLabel?: string | null;
  midiDevices?: string[];
  onConnectMidi?: () => void;
  playheadBeat: number;
  canUndo: boolean;
  canRedo: boolean;
  undoCount: number;
  lastSavedText: string;
  masterLevel: number;
  isExporting: boolean;
  statusMessage?: string | null;
  currentMainTab?: string;
  onNavigateTab?: (tab: string) => void;
  onOpenTemplates?: () => void;
  onToggleQuickstart?: () => void;
  onResetSession?: () => void;
  onTogglePlay: () => void;
  onStop: () => void;
  onRewind: () => void;
  onToggleRecord: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onManualSave: () => void;
  onExportWav: () => void;
  onExportMp3?: () => void;
  onExportMidi?: () => void;
  onUpdateProject: (patch: Partial<StudioProject>) => void;
  onNotify?: (msg: string) => void;
}

export const TopTransportBar: React.FC<TopTransportBarProps> = ({
  project,
  isProSubscriber,
  onOpenProCheckout,
  isPlaying,
  isRecording,
  countInBeatLabel,
  midiDevices = [],
  onConnectMidi,
  playheadBeat,
  canUndo,
  canRedo,
  undoCount,
  lastSavedText,
  masterLevel,
  isExporting,
  statusMessage,
  currentMainTab = 'studio',
  onNavigateTab,
  onOpenTemplates,
  onToggleQuickstart,
  onResetSession,
  onTogglePlay,
  onStop,
  onRewind,
  onToggleRecord,
  onUndo,
  onRedo,
  onManualSave,
  onExportWav,
  onExportMp3,
  onExportMidi,
  onUpdateProject,
  onNotify,
}) => {
  const [exportFormat, setExportFormat] = useState<'wav' | 'mp3' | 'midi'>('wav');
  const tapTimesRef = useRef<number[]>([]);
  const [showSyncPopover, setShowSyncPopover] = useState(false);
  const [showStudioMenu, setShowStudioMenu] = useState(false);
  const [isCalibrating, setIsCalibrating] = useState(false);
  const [inputDevices, setInputDevices] = useState<{ deviceId: string; label: string }[]>([]);
  const [inputMeterOn, setInputMeterOn] = useState(false);
  const [inputDb, setInputDb] = useState(-60);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const metro = { ...DEFAULT_METRONOME_SETTINGS, ...(project.metronome ?? {}) };
  const recSync = { ...DEFAULT_RECORDING_SYNC, ...(project.recordingSync ?? {}) };
  const hwLatencyMs = recSync.autoHardwareSync ? audioEngine.getHardwareLatencyMs() : 0;
  const totalSyncMs = Math.max(0, hwLatencyMs + recSync.latencyCompMs);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setShowStudioMenu(false);
      }
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        setShowSyncPopover(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, []);

  useEffect(() => {
    if (!showSyncPopover) {
      if (inputMeterOn) {
        audioEngine.stopMicMonitor();
        setInputMeterOn(false);
      }
      return;
    }
    void audioEngine.listAudioInputDevices().then(setInputDevices);
  }, [showSyncPopover, inputMeterOn]);

  useEffect(() => {
    if (!inputMeterOn) return;
    const id = window.setInterval(() => {
      const reading = audioEngine.getMicTunerReading();
      setInputDb(reading.db);
    }, 65);
    return () => window.clearInterval(id);
  }, [inputMeterOn]);

  const handleToggleInputMeter = async () => {
    if (inputMeterOn) {
      audioEngine.stopMicMonitor();
      setInputMeterOn(false);
      return;
    }
    try {
      await audioEngine.startMicMonitor(recSync.inputDeviceId || undefined);
      setInputMeterOn(true);
      const list = await audioEngine.listAudioInputDevices();
      setInputDevices(list);
    } catch {
      onNotify?.('Allow mic permission to inspect live input level & device names.');
    }
  };

  const handleTestClick = () => {
    const ctx = audioEngine.ensureContext();
    if (ctx.state === 'suspended') void ctx.resume();
    const now = ctx.currentTime + 0.03;
    const beatSec = 60 / project.bpm;
    audioEngine.playMetronomeClick(now, 'downbeat', metro);
    audioEngine.playMetronomeClick(now + beatSec, 'beat', metro);
    audioEngine.playMetronomeClick(now + beatSec * 2, 'beat', metro);
  };

  const handleCalibrateLoopback = async () => {
    setIsCalibrating(true);
    try {
      const measuredTotal = await audioEngine.measureAcousticLoopbackMs(recSync.rawMicInput);
      const hw = recSync.autoHardwareSync ? audioEngine.getHardwareLatencyMs() : 0;
      const manualPart = Math.max(-80, Math.min(350, measuredTotal - hw));
      onUpdateProject({
        recordingSync: { ...recSync, latencyCompMs: manualPart },
      });
      onNotify?.(`Calibrated round-trip sync: ${measuredTotal}ms (HW ${hw}ms + Offset ${manualPart}ms)`);
    } catch {
      onNotify?.('Could not access microphone for loopback sync test.');
    } finally {
      setIsCalibrating(false);
    }
  };

  const handleTapTempo = () => {
    const now = performance.now();
    const recent = tapTimesRef.current.filter((t) => now - t < 2500);
    recent.push(now);
    tapTimesRef.current = recent.slice(-6);
    if (recent.length >= 2) {
      let sum = 0;
      for (let i = 1; i < recent.length; i++) {
        sum += recent[i] - recent[i - 1];
      }
      const avgMs = sum / (recent.length - 1);
      const bpm = Math.round(Math.max(40, Math.min(240, 60000 / avgMs)));
      onUpdateProject({ bpm });
    }
  };

  const beatsPerBar = project.timeSignature === '3/4' ? 3 : project.timeSignature === '6/8' ? 6 : project.timeSignature === '7/8' ? 7 : 4;
  const bar = Math.floor(playheadBeat / beatsPerBar) + 1;
  const beat = Math.floor(playheadBeat % beatsPerBar) + 1;
  const sub = Math.floor((playheadBeat % 1) * 4) + 1;
  const totalSec = (playheadBeat * 60) / project.bpm;
  const mins = Math.floor(totalSec / 60);
  const secs = Math.floor(totalSec % 60);

  return (
    <header className="border-b border-[#252832] bg-[#15161b] px-3 py-1.5 select-none">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {/* Left: BandLab-style Studio Menu + Project Name */}
        <div className="flex items-center gap-2">
          <div className="relative" ref={menuRef}>
            <button
              type="button"
              onClick={() => setShowStudioMenu((s) => !s)}
              className="flex h-7 items-center gap-1.5 rounded border border-[#2b2f3a] bg-[#1c1e26] px-2 text-[11px] font-semibold text-zinc-200 hover:border-zinc-600 hover:text-white"
              title="Studio Navigation, AI Tools, Templates & Settings"
            >
              <Menu className="h-3.5 w-3.5 text-zinc-400" />
              <span className="tracking-tight">ProdBooth</span>
              <ChevronDown className="h-3 w-3 text-zinc-500" />
            </button>

            {showStudioMenu && (
              <div className="absolute left-0 top-full z-50 mt-1.5 w-56 rounded-lg border border-[#2e323f] bg-[#181a21] p-1.5 text-[11px] shadow-2xl shadow-black/80">
                <div className="px-2 py-1 text-[9px] font-semibold uppercase tracking-wider text-zinc-500">
                  Workspace
                </div>
                {[
                  { id: 'studio', label: 'Studio (Timeline & Rack)', icon: Sliders },
                  { id: 'session', label: 'Live Clip Launcher', icon: LayoutGrid },
                  { id: 'loops', label: 'Sound & Loop Library', icon: Library },
                  { id: 'ai_producer', label: 'AI Beat Generator', icon: Wand2 },
                  { id: 'ai', label: '6-Stem AI Splitter', icon: Bot },
                ].map((item) => {
                  const Icon = item.icon;
                  const active = currentMainTab === item.id;
                  return (
                    <button
                      key={item.id}
                      onClick={() => {
                        onNavigateTab?.(item.id);
                        setShowStudioMenu(false);
                      }}
                      className={`flex w-full items-center gap-2 rounded px-2 py-1.5 text-left transition ${
                        active ? 'bg-[#2a2e39] text-white font-semibold' : 'text-zinc-300 hover:bg-[#22252e] hover:text-white'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5 text-zinc-400" />
                      <span>{item.label}</span>
                    </button>
                  );
                })}

                <div className="my-1 border-t border-[#262a34]" />
                <div className="px-2 py-1 text-[9px] font-semibold uppercase tracking-wider text-zinc-500">
                  Project & Community
                </div>
                {onOpenTemplates && (
                  <button
                    onClick={() => {
                      onOpenTemplates();
                      setShowStudioMenu(false);
                    }}
                    className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-zinc-300 hover:bg-[#22252e] hover:text-white"
                  >
                    <FolderOpen className="h-3.5 w-3.5 text-zinc-400" /> Templates & Backup
                  </button>
                )}
                {[
                  { id: 'collab', label: 'Collab & Community Feed', icon: Users },
                  { id: 'distribute', label: 'Release & Distribution', icon: Globe },
                  { id: 'home', label: 'Home & Pricing', icon: Home },
                  { id: 'academy', label: 'Studio Academy', icon: GraduationCap },
                  { id: 'blueprint', label: 'Engine Spec', icon: FileText },
                ].map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.id}
                      onClick={() => {
                        onNavigateTab?.(item.id);
                        setShowStudioMenu(false);
                      }}
                      className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-zinc-300 hover:bg-[#22252e] hover:text-white"
                    >
                      <Icon className="h-3.5 w-3.5 text-zinc-400" />
                      <span>{item.label}</span>
                    </button>
                  );
                })}

                {(onToggleQuickstart || onResetSession) && <div className="my-1 border-t border-[#262a34]" />}
                {onToggleQuickstart && (
                  <button
                    onClick={() => {
                      onToggleQuickstart();
                      setShowStudioMenu(false);
                    }}
                    className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-zinc-300 hover:bg-[#22252e] hover:text-white"
                  >
                    <Sparkles className="h-3.5 w-3.5 text-zinc-400" /> Toggle Quickstart Guide
                  </button>
                )}
                {onResetSession && (
                  <button
                    onClick={() => {
                      onResetSession();
                      setShowStudioMenu(false);
                    }}
                    className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-red-400 hover:bg-red-950/40"
                  >
                    <RotateCcw className="h-3.5 w-3.5" /> New / Reset Session
                  </button>
                )}
              </div>
            )}
          </div>

          <input
            value={project.name}
            onChange={(e) => onUpdateProject({ name: e.target.value })}
            className="w-36 sm:w-44 bg-transparent text-xs font-semibold text-zinc-200 outline-none focus:text-white border-b border-transparent focus:border-zinc-500 truncate"
            title="Click to rename project"
          />

          <button
            type="button"
            onClick={onOpenProCheckout}
            className={`rounded px-1.5 py-0.5 text-[9px] font-bold tracking-wide transition cursor-pointer ${
              isProSubscriber
                ? 'border border-amber-500/40 bg-amber-500/15 text-amber-300'
                : 'border border-[#2e323f] bg-[#1d2029] text-zinc-300 hover:border-zinc-500 hover:text-white'
            }`}
            title={isProSubscriber ? 'Manage ProdBooth Pro Pass' : 'Upgrade to ProdBooth Pro'}
          >
            {isProSubscriber ? 'PRO' : 'GO PRO'}
          </button>

          {statusMessage && (
            <span className="hidden lg:inline-block max-w-[200px] truncate rounded border border-[#2b2f3a] bg-[#1b1e26] px-2 py-0.5 text-[10px] text-zinc-300">
              {statusMessage}
            </span>
          )}
        </div>

        {/* Center: BandLab Transport + FL Studio Recessed LCD */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 rounded-md border border-[#252832] bg-[#0e1014] p-0.5">
            <button
              onClick={onRewind}
              className="rounded p-1.5 text-zinc-400 hover:bg-[#1f222b] hover:text-white transition"
              title="Return to Start"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
            <button
              onClick={onTogglePlay}
              className={`flex h-7 items-center gap-1 rounded px-2.5 text-[11px] font-semibold transition ${
                isPlaying
                  ? 'bg-[#4ade80]/20 text-[#4ade80] ring-1 ring-[#4ade80]/40'
                  : 'bg-[#232731] text-zinc-100 hover:bg-[#2d323e]'
              }`}
              title="Play / Pause (Space)"
            >
              {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5 fill-current" />}
            </button>
            <button
              onClick={onStop}
              className="rounded p-1.5 text-zinc-400 hover:bg-[#1f222b] hover:text-white transition"
              title="Stop"
            >
              <Square className="h-3.5 w-3.5 fill-current" />
            </button>
            {/* Signature BandLab Coral-Red Record Button */}
            <button
              onClick={onToggleRecord}
              className={`flex h-7 items-center gap-1.5 rounded-full px-2.5 text-[11px] font-bold transition ${
                isRecording
                  ? 'animate-pulse bg-[#ff3b2f] text-white shadow-[0_0_10px_rgba(255,59,47,0.5)]'
                  : 'bg-[#e53935] text-white hover:bg-[#f44336]'
              }`}
              title="Record from Device/USB Mic onto armed Audio Track"
            >
              <span className="h-2 w-2 rounded-full bg-white" />
              <Mic className="h-3 w-3" />
            </button>
            <button
              onClick={() => onUpdateProject({ loopEnabled: !project.loopEnabled })}
              className={`rounded p-1.5 transition ${
                project.loopEnabled ? 'bg-[#ff922b]/20 text-[#ff922b]' : 'text-zinc-500 hover:bg-[#1f222b] hover:text-zinc-200'
              }`}
              title="Toggle Loop"
            >
              <Repeat className="h-3.5 w-3.5" />
            </button>
            <button
              onClick={() => onUpdateProject({ metronomeEnabled: !project.metronomeEnabled })}
              className={`rounded px-2 py-1 text-[10px] font-bold tracking-wide transition ${
                project.metronomeEnabled ? 'bg-[#ff922b]/20 text-[#ff922b]' : 'text-zinc-500 hover:bg-[#1f222b] hover:text-zinc-200'
              }`}
              title="Toggle Metronome Click"
            >
              CLICK
            </button>

            <div className="relative" ref={popoverRef}>
              <button
                type="button"
                onClick={() => setShowSyncPopover((s) => !s)}
                className={`flex items-center gap-1 rounded px-1.5 py-1 text-[10px] font-medium transition ${
                  showSyncPopover
                    ? 'bg-[#2a2e3a] text-white'
                    : 'text-zinc-400 hover:bg-[#1f222b] hover:text-white'
                }`}
                title="Metronome Sound, Count-In & Mic/Instrument Recording Latency Sync"
              >
                <SlidersHorizontal className="h-3 w-3" />
                <span className="hidden md:inline tabular-nums">
                  {metro.countInBars > 0 ? `${metro.countInBars}B` : '0B'}·{totalSyncMs}ms
                </span>
                <ChevronDown className="h-2.5 w-2.5 opacity-70" />
              </button>

              {showSyncPopover && (
                <div className="absolute left-0 top-full z-50 mt-2 w-80 rounded-lg border border-[#2f3441] bg-[#181b22] p-3 text-xs shadow-2xl shadow-black/80">
                  <div className="mb-2 flex items-center justify-between border-b border-[#262a35] pb-1.5">
                    <span className="font-bold text-zinc-100">Metronome & Count-In</span>
                    <button
                      type="button"
                      onClick={handleTestClick}
                      className="rounded bg-[#282c37] px-2 py-0.5 text-[10px] font-semibold text-[#ff922b] hover:bg-[#323745]"
                    >
                      Test Click
                    </button>
                  </div>

                  <div className="space-y-2">
                    <div className="grid grid-cols-2 gap-2">
                      <label className="block">
                        <span className="text-[10px] text-zinc-400">Click Sound</span>
                        <select
                          value={metro.sound}
                          onChange={(e) =>
                            onUpdateProject({
                              metronome: { ...metro, sound: e.target.value as MetronomeSound },
                            })
                          }
                          className="mt-0.5 w-full rounded border border-[#2c303b] bg-[#0e1014] px-2 py-1 text-[11px] text-zinc-200 outline-none"
                        >
                          <option value="woodblock">Studio Woodblock</option>
                          <option value="classic">Classic Digital</option>
                          <option value="hihat">Tight Hi-Hat</option>
                          <option value="cowbell">808 Cowbell</option>
                          <option value="soft">Soft Sine (Low Bleed)</option>
                        </select>
                      </label>

                      <label className="block">
                        <span className="text-[10px] text-zinc-400">Subdivision</span>
                        <select
                          value={metro.subdivision}
                          onChange={(e) =>
                            onUpdateProject({
                              metronome: { ...metro, subdivision: e.target.value as MetronomeSubdivision },
                            })
                          }
                          className="mt-0.5 w-full rounded border border-[#2c303b] bg-[#0e1014] px-2 py-1 text-[11px] text-zinc-200 outline-none"
                        >
                          <option value="1/4">1/4 Quarter Beat</option>
                          <option value="1/8">1/8 Eighth Notes</option>
                          <option value="1/16">1/16 Sixteenth Grid</option>
                        </select>
                      </label>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <span className="text-[10px] text-zinc-400">Rec Count-In</span>
                        <div className="mt-0.5 flex gap-1">
                          {([0, 1, 2] as const).map((bars) => (
                            <button
                              key={bars}
                              type="button"
                              onClick={() =>
                                onUpdateProject({ metronome: { ...metro, countInBars: bars } })
                              }
                              className={`flex-1 rounded py-1 text-[10px] font-semibold transition ${
                                metro.countInBars === bars
                                  ? 'bg-[#ff922b] text-zinc-950'
                                  : 'border border-[#2c303b] bg-[#0e1014] text-zinc-300 hover:bg-[#232732]'
                              }`}
                            >
                              {bars === 0 ? 'Off' : `${bars}B`}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div>
                        <span className="text-[10px] text-zinc-400">Click Mode</span>
                        <div className="mt-0.5 flex gap-1">
                          <button
                            type="button"
                            onClick={() =>
                              onUpdateProject({ metronome: { ...metro, mode: 'always' } })
                            }
                            className={`flex-1 rounded py-1 text-[10px] font-semibold ${
                              metro.mode === 'always'
                                ? 'bg-zinc-200 text-zinc-950'
                                : 'border border-[#2c303b] bg-[#0e1014] text-zinc-300'
                            }`}
                          >
                            Always
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onUpdateProject({ metronome: { ...metro, mode: 'record_only' } })
                            }
                            className={`flex-1 rounded py-1 text-[10px] font-semibold ${
                              metro.mode === 'record_only'
                                ? 'bg-[#e53935] text-white'
                                : 'border border-[#2c303b] bg-[#0e1014] text-zinc-300'
                            }`}
                          >
                            Rec Only
                          </button>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] text-zinc-400">
                        Click Vol ({Math.round(metro.volume * 100)}%)
                      </span>
                      <input
                        type="range"
                        min={0.1}
                        max={1.5}
                        step={0.05}
                        value={metro.volume}
                        onChange={(e) =>
                          onUpdateProject({
                            metronome: { ...metro, volume: Number(e.target.value) },
                          })
                        }
                        className="daw-slider w-40"
                      />
                    </div>

                    <label className="flex items-center justify-between text-[11px] text-zinc-300 cursor-pointer">
                      <span>Accent Bar Downbeat (Beat 1)</span>
                      <input
                        type="checkbox"
                        checked={metro.accentDownbeat}
                        onChange={(e) =>
                          onUpdateProject({
                            metronome: { ...metro, accentDownbeat: e.target.checked },
                          })
                        }
                      />
                    </label>
                  </div>

                  {/* Recording Latency Sync Section */}
                  <div className="mt-3 border-t border-[#262a35] pt-2.5">
                    <div className="mb-1.5 flex items-center justify-between">
                      <span className="flex items-center gap-1 font-bold text-zinc-100">
                        <Activity className="h-3.5 w-3.5 text-[#4ade80]" /> Recording Sync
                      </span>
                      <span className="rounded bg-[#0e1014] px-1.5 py-0.5 font-mono text-[10px] text-zinc-300">
                        {totalSyncMs} ms
                      </span>
                    </div>

                    <div className="space-y-2">
                      <div>
                        <div className="flex items-center justify-between text-[10px] text-zinc-400">
                          <span>Manual Sync Offset</span>
                          <span className="font-mono text-zinc-200">{recSync.latencyCompMs} ms</span>
                        </div>
                        <div className="mt-1 flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              onUpdateProject({
                                recordingSync: {
                                  ...recSync,
                                  latencyCompMs: Math.max(-80, recSync.latencyCompMs - 5),
                                },
                              })
                            }
                            className="rounded border border-[#2c303b] bg-[#0e1014] px-1.5 py-0.5 text-[10px] text-zinc-300 hover:bg-[#232732]"
                          >
                            -5ms
                          </button>
                          <input
                            type="range"
                            min={-80}
                            max={300}
                            step={5}
                            value={recSync.latencyCompMs}
                            onChange={(e) =>
                              onUpdateProject({
                                recordingSync: {
                                  ...recSync,
                                  latencyCompMs: Number(e.target.value),
                                },
                              })
                            }
                            className="daw-slider flex-1"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              onUpdateProject({
                                recordingSync: {
                                  ...recSync,
                                  latencyCompMs: Math.min(300, recSync.latencyCompMs + 5),
                                },
                              })
                            }
                            className="rounded border border-[#2c303b] bg-[#0e1014] px-1.5 py-0.5 text-[10px] text-zinc-300 hover:bg-[#232732]"
                          >
                            +5ms
                          </button>
                        </div>
                      </div>

                      <label className="flex items-center justify-between text-[11px] text-zinc-300 cursor-pointer">
                        <span>Auto HW Sync (+{audioEngine.getHardwareLatencyMs()}ms)</span>
                        <input
                          type="checkbox"
                          checked={recSync.autoHardwareSync}
                          onChange={(e) =>
                            onUpdateProject({
                              recordingSync: { ...recSync, autoHardwareSync: e.target.checked },
                            })
                          }
                        />
                      </label>

                      <label className="flex items-center justify-between text-[11px] text-zinc-300 cursor-pointer">
                        <span>Raw Low-Latency Mic</span>
                        <input
                          type="checkbox"
                          checked={recSync.rawMicInput}
                          onChange={(e) =>
                            onUpdateProject({
                              recordingSync: { ...recSync, rawMicInput: e.target.checked },
                            })
                          }
                        />
                      </label>

                      <label
                        className="flex items-center justify-between text-[11px] text-zinc-300 cursor-pointer"
                        title="Use headphones! Routes live mic/instrument through track FX while recording."
                      >
                        <span>Live Headphone Monitor (Centered)</span>
                        <input
                          type="checkbox"
                          checked={recSync.liveInputMonitor}
                          onChange={(e) =>
                            onUpdateProject({
                              recordingSync: { ...recSync, liveInputMonitor: e.target.checked },
                            })
                          }
                        />
                      </label>

                      <div className="rounded border border-[#262a35] bg-[#0e1014] p-2 space-y-1.5">
                        <label className="flex items-center justify-between text-[11px] text-zinc-200 cursor-pointer">
                          <span className="font-semibold">Punch-In / Punch-Out</span>
                          <input
                            type="checkbox"
                            checked={Boolean(recSync.punchInEnabled)}
                            onChange={(e) =>
                              onUpdateProject({
                                recordingSync: {
                                  ...recSync,
                                  punchInEnabled: e.target.checked,
                                  punchInBeat: recSync.punchInBeat ?? 4,
                                  punchOutBeat: recSync.punchOutBeat ?? 12,
                                },
                              })
                            }
                          />
                        </label>
                        {recSync.punchInEnabled && (
                          <div className="grid grid-cols-2 gap-1.5 text-[10px]">
                            <label className="flex flex-col text-zinc-400">
                              <span>In Beat</span>
                              <input
                                type="number"
                                min={0}
                                max={256}
                                value={recSync.punchInBeat ?? 4}
                                onChange={(e) =>
                                  onUpdateProject({
                                    recordingSync: {
                                      ...recSync,
                                      punchInBeat: Math.max(0, Number(e.target.value)),
                                    },
                                  })
                                }
                                className="mt-0.5 rounded border border-[#2c303b] bg-[#161820] px-1.5 py-0.5 font-mono text-white"
                              />
                            </label>
                            <label className="flex flex-col text-zinc-400">
                              <span>Out Beat</span>
                              <input
                                type="number"
                                min={1}
                                max={256}
                                value={recSync.punchOutBeat ?? 12}
                                onChange={(e) =>
                                  onUpdateProject({
                                    recordingSync: {
                                      ...recSync,
                                      punchOutBeat: Math.max(
                                        (recSync.punchInBeat ?? 4) + 1,
                                        Number(e.target.value)
                                      ),
                                    },
                                  })
                                }
                                className="mt-0.5 rounded border border-[#2c303b] bg-[#161820] px-1.5 py-0.5 font-mono text-white"
                              />
                            </label>
                          </div>
                        )}
                      </div>

                      <button
                        type="button"
                        disabled={isCalibrating}
                        onClick={handleCalibrateLoopback}
                        className="w-full rounded border border-[#343947] bg-[#222631] py-1.5 text-[11px] font-semibold text-zinc-100 hover:bg-[#2b303d] disabled:opacity-50"
                      >
                        {isCalibrating ? 'Listening for Calibration Ping...' : 'Auto-Detect Round-Trip Latency'}
                      </button>

                      <div className="mt-2 border-t border-[#262a35] pt-2 space-y-1.5">
                        <div className="flex items-center justify-between text-[10px]">
                          <span className="font-semibold text-zinc-300">Audio Input / Interface</span>
                          <div className="flex gap-1">
                            {([1, 2] as const).map((ch) => (
                              <button
                                key={ch}
                                type="button"
                                onClick={() =>
                                  onUpdateProject({
                                    recordingSync: { ...recSync, inputChannels: ch },
                                  })
                                }
                                className={`rounded px-1.5 py-0.5 text-[9px] font-bold ${
                                  (recSync.inputChannels ?? 1) === ch
                                    ? 'bg-zinc-200 text-zinc-950'
                                    : 'border border-[#2c303b] text-zinc-400'
                                }`}
                              >
                                {ch === 1 ? 'Mono' : 'Stereo'}
                              </button>
                            ))}
                          </div>
                        </div>

                        <select
                          value={recSync.inputDeviceId ?? ''}
                          onChange={(e) =>
                            onUpdateProject({
                              recordingSync: { ...recSync, inputDeviceId: e.target.value },
                            })
                          }
                          className="w-full rounded border border-[#2c303b] bg-[#0e1014] px-2 py-1 text-[10px] text-zinc-200 outline-none"
                        >
                          <option value="">System Default Mic / Interface</option>
                          {inputDevices.map((d) => (
                            <option key={d.deviceId} value={d.deviceId}>
                              {d.label}
                            </option>
                          ))}
                        </select>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={handleToggleInputMeter}
                            className={`rounded px-2 py-1 text-[10px] font-semibold ${
                              inputMeterOn
                                ? 'bg-[#4ade80] text-zinc-950'
                                : 'border border-[#2c303b] bg-[#0e1014] text-zinc-300 hover:border-zinc-500'
                            }`}
                          >
                            {inputMeterOn ? 'Stop' : 'Test Mic'}
                          </button>
                          <div className="flex-1 h-2 overflow-hidden rounded-full bg-[#0e1014]">
                            <div
                              className={`h-full transition-all duration-75 ${
                                inputDb > -3 ? 'bg-red-500' : inputDb > -12 ? 'bg-amber-400' : 'bg-[#4ade80]'
                              }`}
                              style={{ width: `${Math.max(2, Math.min(100, ((inputDb + 60) / 60) * 100))}%` }}
                            />
                          </div>
                          <span className="w-11 text-right font-mono text-[9px] text-zinc-400">
                            {inputMeterOn ? `${Math.round(inputDb)}dB` : '--'}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
            {countInBeatLabel && (
              <span className="animate-pulse rounded bg-[#ff922b] px-2 py-0.5 text-[10px] font-black text-zinc-950">
                {countInBeatLabel}
              </span>
            )}
          </div>

          {/* FL-style Recessed Digital LCD */}
          <div className="flex items-center gap-2.5 rounded border border-[#252832] bg-[#0b0d11] px-2.5 py-0.5 font-mono tabular-nums">
            <div className="flex items-baseline gap-2">
              <span className="text-xs font-bold text-[#ff922b]">
                {String(bar).padStart(3, '0')}:{beat}:{sub}
              </span>
              <span className="text-[11px] text-zinc-500">
                {String(mins).padStart(2, '0')}:{String(secs).padStart(2, '0')}
              </span>
            </div>

            <div className="h-4 w-px bg-[#232630]" />

            {/* BPM + Tap */}
            <div className="flex items-center gap-1">
              <input
                type="number"
                min={40}
                max={240}
                value={project.bpm}
                onChange={(e) => onUpdateProject({ bpm: Math.max(40, Math.min(240, Number(e.target.value) || 120)) })}
                className="w-10 bg-transparent text-xs font-bold text-zinc-100 outline-none"
                title="Project BPM"
              />
              <span className="text-[9px] font-sans text-zinc-500">BPM</span>
              <button
                onClick={handleTapTempo}
                className="rounded border border-[#262a34] bg-[#161820] px-1 py-0.5 text-[9px] font-sans font-semibold text-zinc-400 hover:text-white active:scale-95"
                title="Tap tempo"
              >
                TAP
              </button>
            </div>

            <div className="hidden sm:block h-4 w-px bg-[#232630]" />

            {/* Time Sig */}
            <select
              value={project.timeSignature}
              onChange={(e) => onUpdateProject({ timeSignature: e.target.value as TimeSignature })}
              className="hidden sm:block bg-transparent text-[11px] font-semibold text-zinc-300 outline-none cursor-pointer"
              title="Time Signature"
            >
              <option value="4/4" className="bg-zinc-900">4/4</option>
              <option value="3/4" className="bg-zinc-900">3/4</option>
              <option value="6/8" className="bg-zinc-900">6/8</option>
              <option value="7/8" className="bg-zinc-900">7/8</option>
            </select>

            <div className="hidden md:block h-4 w-px bg-[#232630]" />

            {/* Key & Scale */}
            <div className="hidden md:flex items-center gap-0.5">
              <select
                value={project.globalKey}
                onChange={(e) => onUpdateProject({ globalKey: e.target.value })}
                className="bg-transparent text-[11px] font-semibold text-zinc-200 outline-none cursor-pointer"
              >
                {NOTE_NAMES.map((k) => (
                  <option key={k} value={k} className="bg-zinc-900">{k}</option>
                ))}
              </select>
              <select
                value={project.globalScale}
                onChange={(e) => onUpdateProject({ globalScale: e.target.value as ScaleName })}
                className="bg-transparent text-[11px] text-zinc-400 outline-none cursor-pointer"
              >
                {(Object.keys(SCALES) as ScaleName[]).map((sc) => (
                  <option key={sc} value={sc} className="bg-zinc-900">{sc}</option>
                ))}
              </select>
              <button
                onClick={() => onUpdateProject({ scaleLock: !project.scaleLock })}
                className={`rounded p-0.5 transition ${
                  project.scaleLock ? 'text-[#4ade80]' : 'text-zinc-600 hover:text-zinc-300'
                }`}
                title="Scale Lock"
              >
                <Lock className="h-3 w-3" />
              </button>
            </div>

            <div className="hidden xl:block h-4 w-px bg-[#232630]" />

            {/* Snap Grid */}
            <select
              value={project.snapResolution}
              onChange={(e) => onUpdateProject({ snapResolution: e.target.value as SnapResolution })}
              className="hidden xl:block bg-transparent text-[11px] font-medium text-zinc-400 outline-none cursor-pointer"
              title="Grid Snap"
            >
              <option value="bar" className="bg-zinc-900">Bar</option>
              <option value="beat" className="bg-zinc-900">Beat</option>
              <option value="1/8" className="bg-zinc-900">1/8</option>
              <option value="1/16" className="bg-zinc-900">1/16</option>
              <option value="1/32" className="bg-zinc-900">1/32</option>
            </select>
          </div>
        </div>

        {/* Right: Undo/Redo, MIDI, Master Volume, Save & Export */}
        <div className="flex items-center gap-1.5">
          {onConnectMidi && (
            <button
              type="button"
              onClick={onConnectMidi}
              className={`hidden xl:flex items-center gap-1 rounded border px-2 py-1 text-[10px] font-semibold transition ${
                midiDevices.length > 0
                  ? 'border-[#4ade80]/40 bg-[#4ade80]/10 text-[#4ade80]'
                  : 'border-[#252832] bg-[#0e1014] text-zinc-400 hover:text-white'
              }`}
              title={midiDevices.length > 0 ? midiDevices.join(', ') : 'Connect USB MIDI'}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${midiDevices.length > 0 ? 'bg-[#4ade80]' : 'bg-zinc-600'}`} />
              <span>{midiDevices.length > 0 ? `MIDI (${midiDevices.length})` : 'MIDI'}</span>
            </button>
          )}

          <div className="hidden 2xl:flex items-center gap-1 rounded border border-[#252832] bg-[#0e1014] px-1.5 py-0.5 text-[10px] text-zinc-400">
            <select
              value={project.sampleRate}
              onChange={(e) => onUpdateProject({ sampleRate: Number(e.target.value) as SampleRate })}
              className="bg-transparent text-zinc-300 outline-none cursor-pointer"
            >
              <option value={44100} className="bg-zinc-900">44.1k</option>
              <option value={48000} className="bg-zinc-900">48k</option>
              <option value={96000} className="bg-zinc-900">96k</option>
            </select>
            <select
              value={project.bitDepth}
              onChange={(e) => onUpdateProject({ bitDepth: Number(e.target.value) as BitDepth })}
              className="bg-transparent text-zinc-400 outline-none cursor-pointer"
            >
              <option value={16} className="bg-zinc-900">16b</option>
              <option value={24} className="bg-zinc-900">24b</option>
              <option value={32} className="bg-zinc-900">32f</option>
            </select>
          </div>

          <div className="flex items-center gap-0.5 rounded border border-[#252832] bg-[#0e1014] p-0.5">
            <button
              onClick={onUndo}
              disabled={!canUndo}
              className="rounded p-1 text-zinc-300 hover:bg-[#1f222b] disabled:opacity-30"
              title={`Undo (${undoCount})`}
            >
              <Undo2 className="h-3.5 w-3.5" />
            </button>
            <button
              onClick={onRedo}
              disabled={!canRedo}
              className="rounded p-1 text-zinc-300 hover:bg-[#1f222b] disabled:opacity-30"
              title="Redo"
            >
              <Redo2 className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* Master Output Slider */}
          <div className="hidden sm:flex items-center gap-1.5 rounded border border-[#252832] bg-[#0e1014] px-2 py-1">
            <Volume2 className="h-3 w-3 text-zinc-400" />
            <input
              type="range"
              min={0}
              max={1.2}
              step={0.01}
              value={project.masterVolume}
              onChange={(e) => onUpdateProject({ masterVolume: Number(e.target.value) })}
              className="daw-slider w-14"
              title="Master Output Volume"
            />
            <div className="h-2 w-8 overflow-hidden rounded-sm bg-[#1c1f28]">
              <div
                className="h-full bg-gradient-to-r from-[#4ade80] via-[#ff922b] to-[#ef4444] transition-all duration-75"
                style={{ width: `${Math.round(masterLevel * 100)}%` }}
              />
            </div>
          </div>

          <button
            onClick={onManualSave}
            className="flex items-center gap-1 rounded border border-[#2b2f3a] bg-[#1e2129] px-2 py-1 text-[11px] font-medium text-zinc-200 hover:border-zinc-500"
            title={`Save (${lastSavedText})`}
          >
            <Save className="h-3 w-3 text-[#4ade80]" />
            <span className="hidden xl:inline">{lastSavedText}</span>
          </button>

          <div className="flex items-center overflow-hidden rounded border border-[#2e323f] bg-[#0e1014]">
            <select
              value={exportFormat}
              onChange={(e) => setExportFormat(e.target.value as 'wav' | 'mp3' | 'midi')}
              className="bg-transparent px-1.5 py-1 text-[10px] font-medium text-zinc-300 focus:outline-none cursor-pointer"
            >
              <option value="wav" className="bg-zinc-900">WAV</option>
              <option value="mp3" className="bg-zinc-900">MP3</option>
              <option value="midi" className="bg-zinc-900">MID</option>
            </select>
            <button
              onClick={() => {
                if (exportFormat === 'mp3' && onExportMp3) onExportMp3();
                else if (exportFormat === 'midi' && onExportMidi) onExportMidi();
                else onExportWav();
              }}
              disabled={isExporting}
              className="flex items-center gap-1 border-l border-[#2e323f] bg-zinc-100 px-2.5 py-1 text-[11px] font-semibold text-zinc-950 hover:bg-white disabled:opacity-50"
            >
              <Download className="h-3 w-3" />
              <span>{isExporting ? 'Rendering...' : 'Export'}</span>
            </button>
          </div>
        </div>
      </div>
    </header>
  );
};
