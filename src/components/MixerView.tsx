import React, { useEffect, useState } from 'react';
import { Download, Sliders, Volume2 } from 'lucide-react';
import { audioEngine } from '../audio/audioEngine';
import { DEFAULT_TRACK_FX } from '../data/presets';
import { MidiLearnParam, StudioProject, Track } from '../types/studio';
import { MasterSpectrumCanvas } from './MasterSpectrumCanvas';

interface MixerViewProps {
  project: StudioProject;
  selectedTrackId: string;
  masterLevel: number;
  isPlaying: boolean;
  midiLearnTarget?: { trackId: string; param: MidiLearnParam } | null;
  onArmMidiLearn?: (trackId: string, param: MidiLearnParam) => void;
  onSelectTrack: (trackId: string) => void;
  onOpenFxRack: (trackId: string) => void;
  onExportStem: (trackId: string) => void;
  onUpdateTrack: (trackId: string, patch: Partial<Track>) => void;
  onUpdateProject: (patch: Partial<StudioProject>) => void;
}

export const MixerView: React.FC<MixerViewProps> = ({
  project,
  selectedTrackId,
  masterLevel,
  isPlaying,
  midiLearnTarget,
  onArmMidiLearn,
  onSelectTrack,
  onOpenFxRack,
  onExportStem,
  onUpdateTrack,
  onUpdateProject,
}) => {
  const [trackLevels, setTrackLevels] = useState<Record<string, number>>({});
  const busTracks = project.tracks.filter((t) => t.type === 'bus');
  const selectedTrack = project.tracks.find((t) => t.id === selectedTrackId) ?? project.tracks[0];
  const selectedFx = selectedTrack?.fx ?? DEFAULT_TRACK_FX;

  useEffect(() => {
    let raf = 0;
    const poll = () => {
      if (isPlaying) {
        const next: Record<string, number> = {};
        for (const t of project.tracks) {
          next[t.id] = audioEngine.getTrackLevel(t.id);
        }
        setTrackLevels(next);
      } else {
        setTrackLevels({});
      }
      raf = requestAnimationFrame(poll);
    };
    raf = requestAnimationFrame(poll);
    return () => cancelAnimationFrame(raf);
  }, [isPlaying, project.tracks]);

  return (
    <div className="flex h-full overflow-hidden bg-[#1a1d24] text-xs select-none">
      {/* Left/Center: Vertical FL Studio Console Channel Strips */}
      <div className="flex flex-1 gap-1 overflow-x-auto p-2">
        {project.tracks.map((track, idx) => {
          const isSelected = track.id === selectedTrackId;
          const db = track.volume <= 0.01 ? '-∞' : `${Math.round(20 * Math.log10(track.volume))} dB`;
          const level = trackLevels[track.id] ?? 0;

          return (
            <div
              key={track.id}
              onClick={() => onSelectTrack(track.id)}
              className={`flex w-24 shrink-0 flex-col justify-between rounded border p-1.5 transition cursor-pointer ${
                isSelected
                  ? 'border-[#ff922b]/70 bg-[#2a2f3a]'
                  : 'border-[#14171d] bg-[#222630] hover:border-[#373d4c]'
              }`}
            >
              {/* Top: Insert Label, Track Color, Name, M/S/R */}
              <div>
                <div className="mb-1 flex items-center justify-between text-[9px] font-mono text-zinc-400">
                  <span>INS {idx + 1}</span>
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: track.color }}
                  />
                </div>
                <div
                  className="mb-1.5 truncate rounded-sm border border-[#171a21] bg-[#191c24] px-1.5 py-0.5 text-[10px] font-semibold text-zinc-100"
                  title={track.name}
                >
                  {track.name}
                </div>

                {/* M / S / R LEDs */}
                <div className="mb-2 flex items-center justify-between gap-0.5">
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onUpdateTrack(track.id, { mute: !track.mute });
                    }}
                    className={`flex-1 rounded-sm py-0.5 text-[9px] font-bold ${
                      track.mute ? 'bg-[#ff922b] text-zinc-950' : 'bg-[#171a21] text-zinc-400 hover:text-white'
                    }`}
                  >
                    M
                  </button>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onUpdateTrack(track.id, { solo: !track.solo });
                    }}
                    className={`flex-1 rounded-sm py-0.5 text-[9px] font-bold ${
                      track.solo ? 'bg-[#38bdf8] text-zinc-950' : 'bg-[#171a21] text-zinc-400 hover:text-white'
                    }`}
                  >
                    S
                  </button>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onUpdateTrack(track.id, { armed: !track.armed });
                    }}
                    className={`flex-1 rounded-sm py-0.5 text-[9px] font-bold ${
                      track.armed ? 'bg-[#e53935] text-white' : 'bg-[#171a21] text-zinc-400 hover:text-white'
                    }`}
                  >
                    R
                  </button>
                </div>

                {/* Pan */}
                <div className="mb-1.5">
                  <div className="flex items-center justify-between text-[9px] text-zinc-400">
                    <span>
                      {track.pan === 0 ? 'C' : track.pan < 0 ? `L${Math.round(-track.pan * 100)}` : `R${Math.round(track.pan * 100)}`}
                    </span>
                    {onArmMidiLearn && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onArmMidiLearn(track.id, 'pan');
                        }}
                        className={`rounded px-1 text-[8px] font-bold ${
                          midiLearnTarget?.trackId === track.id && midiLearnTarget.param === 'pan'
                            ? 'bg-amber-400 text-zinc-950 animate-pulse'
                            : project.midiMappings?.some((m) => m.trackId === track.id && m.param === 'pan')
                              ? 'bg-[#4ade80]/20 text-[#4ade80]'
                              : 'bg-[#171a21] text-zinc-500 hover:text-white'
                        }`}
                        title="MIDI Learn Pan"
                      >
                        CC
                      </button>
                    )}
                  </div>
                  <input
                    type="range"
                    min={-1}
                    max={1}
                    step={0.05}
                    value={track.pan}
                    onClick={(e) => e.stopPropagation()}
                    onChange={(e) => onUpdateTrack(track.id, { pan: Number(e.target.value) })}
                    className="daw-slider w-full"
                  />
                </div>
              </div>

              {/* Middle: Tall Vertical FL Fader + Vertical Peak Meter */}
              <div className="my-1 flex flex-1 items-center justify-center gap-2 rounded border border-[#161920] bg-[#181b22] py-2">
                <input
                  type="range"
                  min={0}
                  max={1.2}
                  step={0.02}
                  value={track.volume}
                  onClick={(e) => e.stopPropagation()}
                  onChange={(e) => onUpdateTrack(track.id, { volume: Number(e.target.value) })}
                  className="daw-fader-vertical"
                  title={`Track Fader (${db})`}
                />
                <div className="h-32 w-2.5 overflow-hidden rounded-sm border border-[#101217] bg-[#0e1014] flex items-end">
                  <div
                    className="w-full bg-gradient-to-t from-[#4ade80] via-[#ff922b] to-[#ef4444] transition-all duration-75"
                    style={{ height: `${Math.round(level * 100)}%` }}
                  />
                </div>
              </div>

              {/* Bottom: dB Readout, Bus Out, Stem & CC */}
              <div className="mt-1 space-y-1">
                <div className="flex items-center justify-between text-[9px] font-mono text-zinc-300">
                  <span>{db}</span>
                  {onArmMidiLearn && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onArmMidiLearn(track.id, 'volume');
                      }}
                      className={`rounded px-1 text-[8px] font-sans font-bold ${
                        midiLearnTarget?.trackId === track.id && midiLearnTarget.param === 'volume'
                          ? 'bg-amber-400 text-zinc-950 animate-pulse'
                          : project.midiMappings?.some((m) => m.trackId === track.id && m.param === 'volume')
                            ? 'bg-[#4ade80]/20 text-[#4ade80]'
                            : 'bg-[#171a21] text-zinc-500 hover:text-white'
                      }`}
                      title="MIDI Learn Volume Fader"
                    >
                      CC
                    </button>
                  )}
                </div>

                {track.type !== 'bus' && (
                  <select
                    value={track.outputBusId ?? 'master'}
                    onClick={(e) => e.stopPropagation()}
                    onChange={(e) => onUpdateTrack(track.id, { outputBusId: e.target.value })}
                    className="w-full rounded border border-[#171a21] bg-[#161920] px-1 py-0.5 text-[9px] text-zinc-300 outline-none"
                    title="Output Bus Routing"
                  >
                    <option value="master" className="bg-zinc-900">Out: Master</option>
                    {busTracks.map((b) => (
                      <option key={b.id} value={b.id} className="bg-zinc-900">
                        Bus: {b.name}
                      </option>
                    ))}
                  </select>
                )}

                {track.type !== 'bus' && track.outputBusId && track.outputBusId !== 'master' && (
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={track.busSendLevel ?? 0}
                    onClick={(e) => e.stopPropagation()}
                    onChange={(e) =>
                      onUpdateTrack(track.id, { busSendLevel: Number(e.target.value) })
                    }
                    className="daw-slider w-full"
                    title={`Parallel Aux Send: ${Math.round((track.busSendLevel ?? 0) * 100)}%`}
                  />
                )}

                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    onExportStem(track.id);
                  }}
                  className="flex w-full items-center justify-center gap-1 rounded border border-[#171a21] bg-[#181b22] py-0.5 text-[9px] text-zinc-300 hover:border-zinc-500 hover:text-white"
                  title="Bounce Stem WAV"
                >
                  <Download className="h-2.5 w-2.5" /> Stem
                </button>
              </div>
            </div>
          );
        })}

        {/* Master Console Strip */}
        <div className="ml-auto flex w-36 shrink-0 flex-col justify-between rounded border border-[#3a4152] bg-[#252a35] p-2">
          <div>
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1 text-[10px] font-bold tracking-wide text-zinc-100">
                <Volume2 className="h-3.5 w-3.5 text-[#ff922b]" /> MASTER
              </span>
              <span className="rounded bg-[#161920] px-1.5 py-0.5 text-[9px] font-semibold text-[#4ade80]">
                {project.masterFx?.preset ?? 'streaming'}
              </span>
            </div>
            <div className="mt-1.5">
              <MasterSpectrumCanvas isPlaying={isPlaying} masterLevel={masterLevel} />
            </div>
          </div>

          <div className="my-1.5 flex flex-1 items-center justify-center gap-2 rounded border border-[#161920] bg-[#181b22] py-2">
            <input
              type="range"
              min={0}
              max={1.2}
              step={0.02}
              value={project.masterVolume}
              onChange={(e) => onUpdateProject({ masterVolume: Number(e.target.value) })}
              className="daw-fader-vertical"
              title="Master Gain"
            />
            <div className="flex h-32 gap-1">
              <div className="h-full w-2.5 overflow-hidden rounded-sm border border-[#101217] bg-[#0e1014] flex items-end">
                <div
                  className="w-full bg-gradient-to-t from-[#4ade80] via-[#ff922b] to-[#ef4444] transition-all duration-75"
                  style={{ height: `${Math.round(masterLevel * 100)}%` }}
                />
              </div>
              <div className="h-full w-2.5 overflow-hidden rounded-sm border border-[#101217] bg-[#0e1014] flex items-end">
                <div
                  className="w-full bg-gradient-to-t from-[#4ade80] via-[#ff922b] to-[#ef4444] transition-all duration-75"
                  style={{ height: `${Math.round(Math.min(1, masterLevel * 0.96) * 100)}%` }}
                />
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between text-[10px] font-mono text-zinc-300">
            <span>OUT</span>
            <span>{Math.round(project.masterVolume * 100)}%</span>
          </div>
        </div>
      </div>

      {/* Right-Side FL Studio Mixer FX Slot Rack */}
      {selectedTrack && (
        <div className="hidden md:flex w-64 shrink-0 flex-col justify-between border-l border-[#14171d] bg-[#222630] p-2.5">
          <div>
            <div className="mb-2 flex items-center justify-between border-b border-[#181b22] pb-1.5">
              <div className="min-w-0">
                <div className="text-[9px] uppercase tracking-wider text-zinc-400">FX Slot Rack</div>
                <div className="truncate text-xs font-bold text-zinc-100">{selectedTrack.name}</div>
              </div>
              <button
                onClick={() => onOpenFxRack(selectedTrack.id)}
                className="flex items-center gap-1 rounded bg-[#333846] px-2 py-1 text-[10px] font-semibold text-zinc-100 hover:bg-[#3e4456]"
              >
                <Sliders className="h-3 w-3 text-[#ff922b]" /> Edit
              </button>
            </div>

            <div className="space-y-1.5">
              {[
                {
                  slot: 'Slot 1',
                  name: 'Auto-Tune Pro',
                  active: (selectedFx.autoTuneStrength ?? 0) > 0,
                  meta:
                    (selectedFx.autoTuneStrength ?? 0) > 0
                      ? `${selectedFx.autoTuneStrength}% · ${selectedFx.retuneSpeedMs ?? 20}ms`
                      : 'Bypassed',
                },
                {
                  slot: 'Slot 2',
                  name: '3-Band EQ + HPF',
                  active:
                    selectedFx.eqLowDb !== 0 ||
                    selectedFx.eqMidDb !== 0 ||
                    selectedFx.eqHighDb !== 0 ||
                    (selectedFx.hpfHz ?? 20) > 25,
                  meta: `L${selectedFx.eqLowDb} M${selectedFx.eqMidDb} H${selectedFx.eqHighDb} dB`,
                },
                {
                  slot: 'Slot 3',
                  name: 'Comp & Sidechain',
                  active: selectedFx.compThreshold > -50 || (selectedFx.sidechainDuck ?? 0) > 0,
                  meta: `Thr ${selectedFx.compThreshold}dB · Duck ${selectedFx.sidechainDuck ?? 0}%`,
                },
                {
                  slot: 'Slot 4',
                  name: 'Reverb & Delay',
                  active: selectedFx.reverbMix > 0.01 || selectedFx.delayMix > 0.01,
                  meta: `Rev ${Math.round(selectedFx.reverbMix * 100)}% · Dly ${Math.round(selectedFx.delayMix * 100)}%`,
                },
              ].map((fxSlot) => (
                <button
                  key={fxSlot.slot}
                  onClick={() => onOpenFxRack(selectedTrack.id)}
                  className="flex w-full items-center justify-between rounded border border-[#181b22] bg-[#1a1d24] px-2.5 py-2 text-left hover:border-[#3e4456]"
                >
                  <div className="min-w-0">
                    <div className="text-[9px] font-mono text-zinc-500">{fxSlot.slot}</div>
                    <div className="truncate text-[11px] font-semibold text-zinc-200">{fxSlot.name}</div>
                    <div className="truncate text-[9px] text-zinc-400">{fxSlot.meta}</div>
                  </div>
                  <span
                    className={`h-2.5 w-2.5 shrink-0 rounded-full ${
                      fxSlot.active
                        ? 'bg-[#4ade80] shadow-[0_0_5px_rgba(74,222,128,0.65)]'
                        : 'bg-[#2a2f3a]'
                    }`}
                  />
                </button>
              ))}
            </div>
          </div>

          <button
            onClick={() => onOpenFxRack(selectedTrack.id)}
            className="w-full rounded border border-[#3a4152] bg-[#2c313d] py-1.5 text-[11px] font-semibold text-zinc-100 hover:bg-[#363c4a]"
          >
            Open Vocal Booth & FX Rack →
          </button>
        </div>
      )}
    </div>
  );
};
