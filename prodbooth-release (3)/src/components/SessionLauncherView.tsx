import React, { useState } from 'react';
import { Grid, Play, Plus, Radio, Square } from 'lucide-react';
import { audioEngine } from '../audio/audioEngine';
import { Clip, StudioProject, Track } from '../types/studio';

interface SessionLauncherViewProps {
  project: StudioProject;
  isPlaying: boolean;
  onJumpToBeat: (beat: number) => void;
  onTogglePlay: () => void;
  onUpdateTrack: (trackId: string, patch: Partial<Track>) => void;
  onNotify: (msg: string) => void;
}

const SCENES = [
  { id: 'scene-1', name: '1. Intro', beat: 0, color: '#06b6d4' },
  { id: 'scene-2', name: '2. Verse', beat: 4, color: '#8b5cf6' },
  { id: 'scene-3', name: '3. Hook / Drop', beat: 8, color: '#ec4899' },
  { id: 'scene-4', name: '4. Outro / Break', beat: 12, color: '#10b981' },
];

export const SessionLauncherView: React.FC<SessionLauncherViewProps> = ({
  project,
  isPlaying,
  onJumpToBeat,
  onTogglePlay,
  onUpdateTrack,
  onNotify,
}) => {
  const [activeSceneId, setActiveSceneId] = useState<string>('scene-1');

  const launchScene = (scene: (typeof SCENES)[number]) => {
    setActiveSceneId(scene.id);
    onJumpToBeat(scene.beat);
    if (!isPlaying) onTogglePlay();
    onNotify(`Launched Scene: ${scene.name}`);
  };

  const auditionClipSlot = (track: Track, clip: Clip) => {
    const ctx = audioEngine.ensureContext();
    const bus = audioEngine.getOrUpdateLiveTrackBus(track);
    const secPerBeat = 60 / project.bpm;

    if (clip.kind === 'midi' && clip.notes) {
      for (const n of clip.notes.slice(0, 12)) {
        audioEngine.playInstrumentNote(
          ctx,
          bus,
          track.instrument,
          n.pitch,
          n.velocity,
          ctx.currentTime + n.startBeat * secPerBeat,
          Math.min(1.5, n.durationBeats * secPerBeat),
          track.synthParams,
          track.bass808Params,
          track.sampleBufferId
        );
      }
    } else if (clip.kind === 'pattern' && clip.patternId) {
      const pat = project.patterns.find((p) => p.id === clip.patternId);
      if (pat) {
        const stepSec = secPerBeat / 4;
        for (let s = 0; s < 16; s++) {
          for (const lane of pat.lanes) {
            if (!lane.mute && lane.steps[s]?.active) {
              audioEngine.playDrumHit(ctx, bus, pat.kitId, lane.voice, ctx.currentTime + s * stepSec, lane.steps[s].velocity);
            }
          }
        }
      }
    }
  };

  return (
    <div className="flex h-full flex-col overflow-auto bg-[#0c0f16] p-3 text-xs text-slate-200">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-[#121622] px-3 py-2">
        <div className="flex items-center gap-2">
          <Grid className="h-4 w-4 text-emerald-400" />
          <span className="font-bold text-white">Live Session Clip Launcher</span>
          <span className="rounded bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
            Ableton-Style Scene Grid
          </span>
        </div>
        <span className="text-[11px] text-slate-400">
          Click any clip pad to audition a track section, or launch a full Scene row live!
        </span>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full border-collapse">
          <thead>
            <tr>
              <th className="w-40 border border-slate-800 bg-[#141824] p-2 text-left text-[11px] font-bold text-slate-300">
                Scene Launch
              </th>
              {project.tracks.map((t) => (
                <th
                  key={t.id}
                  className="min-w-[150px] border border-slate-800 bg-[#141824] p-2 text-left"
                >
                  <div className="flex items-center justify-between gap-1">
                    <div className="flex items-center gap-1.5 truncate">
                      <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: t.color }} />
                      <span className="truncate font-bold text-white">{t.name}</span>
                    </div>
                    <button
                      onClick={() => onUpdateTrack(t.id, { mute: !t.mute })}
                      className={`rounded px-1.5 py-0.5 text-[9px] font-bold ${
                        t.mute ? 'bg-amber-500 text-slate-950' : 'bg-slate-800 text-slate-400'
                      }`}
                    >
                      {t.mute ? 'MUTED' : 'ON'}
                    </button>
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {SCENES.map((scene) => {
              const isActiveScene = activeSceneId === scene.id;
              return (
                <tr key={scene.id}>
                  <td className="border border-slate-800 bg-[#121622] p-2">
                    <button
                      onClick={() => launchScene(scene)}
                      className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 font-bold transition ${
                        isActiveScene && isPlaying
                          ? 'bg-emerald-500 text-slate-950'
                          : 'bg-slate-800 text-slate-200 hover:bg-slate-700'
                      }`}
                    >
                      <span>{scene.name}</span>
                      {isActiveScene && isPlaying ? (
                        <Radio className="h-3.5 w-3.5 animate-pulse" />
                      ) : (
                        <Play className="h-3.5 w-3.5 fill-current" />
                      )}
                    </button>
                  </td>

                  {project.tracks.map((track) => {
                    const clipInScene = track.clips.find(
                      (c) => scene.beat >= c.startBeat && scene.beat < c.startBeat + c.durationBeats
                    );
                    return (
                      <td key={track.id} className="border border-slate-800 bg-[#0b0d12] p-1.5">
                        {clipInScene ? (
                          <button
                            onClick={() => auditionClipSlot(track, clipInScene)}
                            className="flex w-full items-center justify-between rounded-lg border px-2.5 py-2 text-left transition hover:brightness-110 active:scale-95"
                            style={{
                              borderColor: `${track.color}88`,
                              backgroundColor: `${track.color}22`,
                            }}
                          >
                            <div className="min-w-0">
                              <div className="truncate font-semibold text-white">{clipInScene.name}</div>
                              <div className="text-[10px] uppercase text-slate-400">{clipInScene.kind}</div>
                            </div>
                            <Play className="h-3.5 w-3.5 shrink-0 fill-current text-white/80" />
                          </button>
                        ) : (
                          <div className="flex h-11 items-center justify-center rounded-lg border border-dashed border-slate-800 text-[10px] text-slate-600">
                            <Square className="mr-1 h-2.5 w-2.5 opacity-40" /> Empty Slot
                          </div>
                        )}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};
