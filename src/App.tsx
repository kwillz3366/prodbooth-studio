import React, { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Disc,
  Grid,
  Library,
  Music,
  Piano,
  Scissors,
  Sparkles,
} from 'lucide-react';
import { audioEngine } from './audio/audioEngine';
import {
  CollabRoomSocket,
  getAuthToken,
  getClientKey,
  loadCloudProjectAndAudio,
} from './audio/cloudCollabClient';
import { exportProjectToMidiBlob } from './audio/midiFileCodec';
import { webMidiController } from './audio/webMidi';
import { BeatSequencerView } from './components/BeatSequencerView';
import { FxVocalRackView } from './components/FxVocalRackView';
import { InstrumentRackView } from './components/InstrumentRackView';
import { MixerView } from './components/MixerView';
import { OnboardingProgress, OnboardingTour } from './components/OnboardingTour';
import { PianoRollView } from './components/PianoRollView';
import type { CheckoutTarget } from './components/ProCheckoutModal';
import { StudioLoopSidebar } from './components/StudioLoopSidebar';
import { TimelineArrangement } from './components/TimelineArrangement';
import { TopTransportBar } from './components/TopTransportBar';

const AcademyView = lazy(() => import('./components/AcademyView').then((m) => ({ default: m.AcademyView })));
const AiProducerView = lazy(() => import('./components/AiProducerView').then((m) => ({ default: m.AiProducerView })));
const AiToolsView = lazy(() => import('./components/AiToolsView').then((m) => ({ default: m.AiToolsView })));
const EcosystemHubView = lazy(() => import('./components/EcosystemHubView').then((m) => ({ default: m.EcosystemHubView })));
const LandingPageView = lazy(() => import('./components/LandingPageView').then((m) => ({ default: m.LandingPageView })));
const LoopLibraryView = lazy(() => import('./components/LoopLibraryView').then((m) => ({ default: m.LoopLibraryView })));
const ProCheckoutModal = lazy(() => import('./components/ProCheckoutModal').then((m) => ({ default: m.ProCheckoutModal })));
const SampleChopperView = lazy(() => import('./components/SampleChopperView').then((m) => ({ default: m.SampleChopperView })));
const SessionLauncherView = lazy(() => import('./components/SessionLauncherView').then((m) => ({ default: m.SessionLauncherView })));
const SocialMusicHubView = lazy(() => import('./components/SocialMusicHubView').then((m) => ({ default: m.SocialMusicHubView })));
const TemplatesModal = lazy(() => import('./components/TemplatesModal').then((m) => ({ default: m.TemplatesModal })));
import {
  createDefaultProject,
  createLane,
  DEFAULT_808_PARAMS,
  DEFAULT_MASTER_FX,
  DEFAULT_METRONOME_SETTINGS,
  DEFAULT_RECORDING_SYNC,
  DEFAULT_SYNTH_PARAMS,
  DEFAULT_TRACK_FX,
  MASTERING_PRESETS,
  snapNoteToScale,
  TRACK_COLORS,
} from './data/presets';
import {
  Bass808Params,
  BeatPattern,
  Clip,
  ExclusiveProChain,
  LoopItem,
  MidiLearnParam,
  MidiNote,
  PitchTelemetryPoint,
  StudioProject,
  Track,
  TrackComment,
  TrackType,
  VocalNoteOverride,
} from './types/studio';

const STORAGE_KEY = 'freetrack_studio_project_v2';

type MainTab =
  | 'home'
  | 'studio'
  | 'session'
  | 'loops'
  | 'ai_producer'
  | 'ai'
  | 'collab'
  | 'academy'
  | 'distribute'
  | 'blueprint';
type DockTab = 'sequencer' | 'piano' | 'instruments' | 'chopper' | 'fx' | 'mixer';

const NEON_TO_STUDIO_COLOR: Record<string, string> = {
  '#8b5cf6': '#5b78c7',
  '#06b6d4': '#3b9c8f',
  '#10b981': '#5c9466',
  '#f59e0b': '#c28d3a',
  '#ec4899': '#b85c75',
};

function loadInitialProject(): StudioProject {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as StudioProject;
      if (parsed && Array.isArray(parsed.tracks) && parsed.tracks.length > 0) {
        return {
          ...parsed,
          tracks: parsed.tracks.map((t) => ({
            ...t,
            color: NEON_TO_STUDIO_COLOR[t.color] ?? t.color,
            clips: t.clips.map((c) => ({
              ...c,
              color: NEON_TO_STUDIO_COLOR[c.color] ?? c.color,
            })),
          })),
        };
      }
    }
  } catch {
    // ignore corrupted cache
  }
  return createDefaultProject();
}

export function App() {
  const [project, setProject] = useState<StudioProject>(loadInitialProject);
  const [undoStack, setUndoStack] = useState<StudioProject[]>([]);
  const [redoStack, setRedoStack] = useState<StudioProject[]>([]);

  const [mainTab, setMainTab] = useState<MainTab>('studio');
  const [dockTab, setDockTab] = useState<DockTab>('sequencer');
  const [selectedTrackId, setSelectedTrackId] = useState<string>(() => project.tracks[0]?.id ?? '');
  const [selectedClipId, setSelectedClipId] = useState<string | null>(null);
  const [copiedClip, setCopiedClip] = useState<Clip | null>(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [showTemplatesModal, setShowTemplatesModal] = useState(false);
  const [showLoopBrowser, setShowLoopBrowser] = useState(false);
  const [checkoutTarget, setCheckoutTarget] = useState<CheckoutTarget | null>(null);
  const [onboarding, setOnboarding] = useState<OnboardingProgress>(() => {
    try {
      const raw = localStorage.getItem('prodbooth_onboarding_v2');
      if (raw) return JSON.parse(raw) as OnboardingProgress;
    } catch {
      // ignore storage errors
    }
    return {
      dismissed: true,
      beatStep: false,
      boothStep: false,
      mixStep: false,
      dropStep: false,
    };
  });
  const brandName = 'ProdBooth';
  const [isProSubscriber, setIsProSubscriber] = useState<boolean>(() => {
    try {
      return localStorage.getItem('droplab_pro_active') === '1';
    } catch {
      return false;
    }
  });
  const [ownedChainIds, setOwnedChainIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem('droplab_owned_chains');
      return raw ? (JSON.parse(raw) as string[]) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem('droplab_pro_active', isProSubscriber ? '1' : '0');
      localStorage.setItem('droplab_owned_chains', JSON.stringify(ownedChainIds));
      localStorage.setItem('prodbooth_onboarding_v2', JSON.stringify(onboarding));
    } catch {
      // ignore storage errors
    }
    document.title = 'ProdBooth — Next-Gen Cloud DAW, AI Producer & Music Social Hub';
  }, [isProSubscriber, ownedChainIds, onboarding]);
  const [playheadBeat, setPlayheadBeat] = useState(0);
  const [masterLevel, setMasterLevel] = useState(0);
  const [lastSavedText, setLastSavedText] = useState('Autosaved');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [isExporting, setIsExporting] = useState(false);
  const [countInBeatLabel, setCountInBeatLabel] = useState<string | null>(null);
  const [midiDevices, setMidiDevices] = useState<string[]>([]);
  const [midiLearnTarget, setMidiLearnTarget] = useState<{
    trackId: string;
    param: MidiLearnParam;
  } | null>(null);
  const midiLearnRef = useRef<{ trackId: string; param: MidiLearnParam } | null>(null);
  midiLearnRef.current = midiLearnTarget;
  const countInTimersRef = useRef<number[]>([]);
  const countInCancelledRef = useRef<boolean>(false);
  const collabSocketRef = useRef<CollabRoomSocket | null>(null);
  const wsSyncTimerRef = useRef<number | null>(null);
  const skipWsSyncRef = useRef<boolean>(false);

  // Refs for real-time Web Audio lookahead scheduler
  const projectRef = useRef(project);
  projectRef.current = project;
  const playheadRef = useRef(playheadBeat);
  playheadRef.current = playheadBeat;
  const isPlayingRef = useRef(isPlaying);
  isPlayingRef.current = isPlaying;
  const isRecordingRef = useRef(isRecording);
  isRecordingRef.current = isRecording;

  const lastScheduledStepRef = useRef<number>(-1);
  const lastFrameTimeRef = useRef<number>(0);

  // Mic & MIDI recording refs
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const recStartBeatRef = useRef<number>(0);
  const midiRecNotesRef = useRef<MidiNote[]>([]);
  const midiRecModeRef = useRef<'mic' | 'midi'>('mic');

  const notify = useCallback((msg: string) => {
    setStatusMessage(msg);
    window.setTimeout(() => {
      setStatusMessage((cur) => (cur === msg ? null : cur));
    }, 3500);
  }, []);

  // Commit project mutation with 100-level Undo history + debounced WS Collab Auto-Sync
  const commitProject = useCallback((updater: (prev: StudioProject) => StudioProject) => {
    setProject((prev) => {
      const next = updater(prev);
      setUndoStack((u) => [...u.slice(-99), prev]);
      setRedoStack([]);
      if (collabSocketRef.current && !skipWsSyncRef.current) {
        if (wsSyncTimerRef.current) window.clearTimeout(wsSyncTimerRef.current);
        wsSyncTimerRef.current = window.setTimeout(() => {
          collabSocketRef.current?.sendProjectSync(next);
        }, 350);
      }
      return next;
    });
  }, []);

  const handleUndo = useCallback(() => {
    setUndoStack((u) => {
      if (u.length === 0) return u;
      const previous = u[u.length - 1];
      setRedoStack((r) => [...r.slice(-99), projectRef.current]);
      setProject(previous);
      return u.slice(0, -1);
    });
  }, []);

  const handleRedo = useCallback(() => {
    setRedoStack((r) => {
      if (r.length === 0) return r;
      const next = r[r.length - 1];
      setUndoStack((u) => [...u.slice(-99), projectRef.current]);
      setProject(next);
      return r.slice(0, -1);
    });
  }, []);

  // Save to localStorage every 60 seconds (Section 2A)
  const saveProject = useCallback((proj: StudioProject) => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(proj));
      const now = new Date();
      setLastSavedText(`Saved ${now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`);
    } catch {
      setLastSavedText('LocalStorage full');
    }
  }, []);

  useEffect(() => {
    const id = window.setInterval(() => {
      saveProject(projectRef.current);
    }, 60000);
    return () => window.clearInterval(id);
  }, [saveProject]);

  // Sync Master Volume & Master Mastering FX
  useEffect(() => {
    audioEngine.setMasterVolume(project.masterVolume);
  }, [project.masterVolume]);

  useEffect(() => {
    audioEngine.setMasterFx(project.masterFx ?? DEFAULT_MASTER_FX);
  }, [project.masterFx]);

  // Hydrate persisted audio buffers from IndexedDB on initial load
  useEffect(() => {
    const ids = new Set<string>();
    for (const trk of projectRef.current.tracks) {
      if (trk.sampleBufferId) ids.add(trk.sampleBufferId);
      for (const clip of trk.clips) {
        if (clip.audio?.bufferId) ids.add(clip.audio.bufferId);
        if (clip.audio?.rawBufferId) ids.add(clip.audio.rawBufferId);
        for (const take of clip.takes ?? []) {
          if (take.audio?.bufferId) ids.add(take.audio.bufferId);
          if (take.audio?.rawBufferId) ids.add(take.audio.rawBufferId);
        }
      }
    }
    if (ids.size > 0) {
      void audioEngine.hydrateBuffersFromStorage([...ids]).then((count) => {
        if (count > 0) {
          notify(`Restored ${count} saved audio clip${count > 1 ? 's' : ''} from studio storage.`);
        }
      });
    }

    // Hydrate ?cloud=<id> shared session or ?checkout=success + server entitlements
    if (typeof window !== 'undefined' && typeof window.location?.search === 'string') {
      const sp = new URLSearchParams(window.location.search);
      const cloudId = sp.get('cloud') || sp.get('session');
      if (cloudId && typeof fetch === 'function') {
        const ctx = audioEngine.ensureContext();
        void loadCloudProjectAndAudio(cloudId, ctx, audioEngine.audioBuffers)
          .then((loaded) => {
            setProject(loaded);
            setSelectedTrackId(loaded.tracks[0]?.id ?? '');
            setMainTab('studio');
            notify(`Loaded shared cloud project "${loaded.name}"!`);
          })
          .catch(() => {
            // ignore if project not yet on server
          });
      }
      if (sp.get('checkout') === 'success') {
        setIsProSubscriber(true);
        notify('Stripe Checkout complete! ProdBooth Pro Pass activated.');
      }
      if (typeof fetch === 'function') {
        const token = getAuthToken();
        void fetch(`/api/billing/status?clientKey=${encodeURIComponent(getClientKey())}`, {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        })
          .then((r) => (r.ok ? r.json() : null))
          .then((data) => {
            if (!data) return;
            if (data.isPro) setIsProSubscriber(true);
            if (Array.isArray(data.ownedChainIds) && data.ownedChainIds.length > 0) {
              setOwnedChainIds((prev) => Array.from(new Set([...prev, ...data.ownedChainIds])));
            }
          })
          .catch(() => {});
      }
    }
  }, [notify]);

  // Live Meter + Lookahead Transport Scheduler
  useEffect(() => {
    let rafId = 0;

    const getEffectiveBpm = (proj: StudioProject, beat: number): number => {
      if (!proj.tempoAutomation || proj.tempoAutomation.length <= 1) return proj.bpm;
      const sorted = [...proj.tempoAutomation].sort((a, b) => a.beat - b.beat);
      let activeBpm = proj.bpm;
      for (const tp of sorted) {
        if (tp.beat <= beat) activeBpm = tp.bpm;
      }
      return activeBpm;
    };

    const schedule16thStep = (stepIdx16: number, time: number) => {
      const proj = projectRef.current;
      const ctx = audioEngine.ensureContext();
      const dest = audioEngine.getDestination();
      const stepBeat = stepIdx16 * 0.25;
      const bpm = getEffectiveBpm(proj, stepBeat);
      const secPerBeat = 60 / bpm;
      const stepSec = secPerBeat / 4;

      // Metronome (supports sound presets, subdivisions, volume, and record-only mode)
      const metro = { ...DEFAULT_METRONOME_SETTINGS, ...(proj.metronome ?? {}) };
      const clickActive =
        proj.metronomeEnabled && (metro.mode === 'always' || isRecordingRef.current);
      if (clickActive) {
        const subStepMod = metro.subdivision === '1/16' ? 1 : metro.subdivision === '1/8' ? 2 : 4;
        if (stepIdx16 % subStepMod === 0) {
          const beatsPerBar =
            proj.timeSignature === '3/4'
              ? 3
              : proj.timeSignature === '6/8'
                ? 6
                : proj.timeSignature === '7/8'
                  ? 7
                  : 4;
          const isBeat = stepIdx16 % 4 === 0;
          const beatIndex = Math.floor(stepBeat);
          const role = isBeat && beatIndex % beatsPerBar === 0 ? 'downbeat' : isBeat ? 'beat' : 'sub';
          audioEngine.playMetronomeClick(time, role, metro);
        }
      }

      const anySolo = proj.tracks.some((t) => t.solo);

      for (const busTrack of proj.tracks) {
        if (busTrack.type === 'bus' && !busTrack.mute) {
          audioEngine.getOrUpdateLiveTrackBus(busTrack, stepBeat);
        }
      }

      for (const track of proj.tracks) {
        if (track.mute || (anySolo && !track.solo)) continue;
        const trackNode = audioEngine.getOrUpdateLiveTrackBus(track, stepBeat);

        for (const clip of track.clips) {
          if (stepBeat < clip.startBeat || stepBeat >= clip.startBeat + clip.durationBeats) continue;
          const relBeat = stepBeat - clip.startBeat;

          if (clip.kind === 'pattern' && clip.patternId) {
            const pattern = proj.patterns.find((p) => p.id === clip.patternId);
            if (!pattern) continue;
            const relStep16 = Math.round(relBeat * 4);
            const anyLaneSolo = pattern.lanes.some((l) => l.solo);

            for (const lane of pattern.lanes) {
              if (lane.mute || (anyLaneSolo && !lane.solo)) continue;
              const laneIdx = relStep16 % lane.stepCount;
              const step = lane.steps[laneIdx];
              if (!step?.active) continue;
              if (step.probability < 100 && Math.random() * 100 > step.probability) continue;

              const swingOffset = relStep16 % 2 === 1 ? (lane.swing / 100) * stepSec * 0.5 : 0;
              audioEngine.playDrumHit(
                ctx,
                trackNode,
                pattern.kitId,
                lane.voice,
                time + swingOffset,
                step.velocity * lane.volume,
                step.pitchOffset,
                step.length
              );
              if (lane.voice === 'kick') {
                for (const other of proj.tracks) {
                  if ((other.fx?.sidechainDuck ?? 0) > 0) {
                    audioEngine.triggerSidechainDuck(other, time + swingOffset);
                  }
                }
              }
            }
          } else if (clip.kind === 'midi' && clip.notes) {
            for (const note of clip.notes) {
              // Trigger notes whose startBeat falls inside this 16th-note window [relBeat, relBeat + 0.25)
              if (note.startBeat >= relBeat - 0.001 && note.startBeat < relBeat + 0.249) {
                const offsetSec = Math.max(0, (note.startBeat - relBeat) * secPerBeat);
                const durSec = Math.max(0.05, note.durationBeats * secPerBeat);
                // Check CC Cutoff automation
                let cutoffOverride: number | undefined;
                if (clip.ccPoints && clip.ccPoints.length > 0) {
                  const cutoffPts = clip.ccPoints
                    .filter((p) => p.ccType === 'cutoff' && p.beat <= relBeat)
                    .sort((a, b) => a.beat - b.beat);
                  if (cutoffPts.length > 0) cutoffOverride = cutoffPts[cutoffPts.length - 1].value;
                }
                const pitchToPlay =
                  track.instrument !== 'drums' && (track.fx?.autoTuneStrength ?? 0) >= 50
                    ? snapNoteToScale(note.pitch, proj.globalKey, proj.globalScale)
                    : note.pitch;
                audioEngine.playInstrumentNote(
                  ctx,
                  trackNode,
                  track.instrument,
                  pitchToPlay,
                  note.velocity,
                  time + offsetSec,
                  durSec,
                  track.synthParams,
                  track.bass808Params,
                  track.sampleBufferId,
                  cutoffOverride
                );
              }
            }
          } else if (clip.kind === 'audio' && clip.audio) {
            if (Math.abs(relBeat) < 0.01) {
              const fades = audioEngine.getEffectiveClipFades(track, clip);
              audioEngine.scheduleAudioClip(
                ctx,
                trackNode,
                clip.audio.bufferId,
                time,
                clip.audio.trimStartSeconds,
                clip.durationBeats * secPerBeat,
                fades.fadeInBeats * secPerBeat,
                fades.fadeOutBeats * secPerBeat,
                clip.audio.gain,
                clip.audio.pitchSemitones ?? 0
              );
            }
          }
        }
      }
    };

    const tick = (nowMs: number) => {
      setMasterLevel(audioEngine.getMasterLevel());

      if (isPlayingRef.current) {
        const proj = projectRef.current;
        if (lastFrameTimeRef.current === 0) lastFrameTimeRef.current = nowMs;
        const dtSec = Math.min(0.1, (nowMs - lastFrameTimeRef.current) / 1000);
        lastFrameTimeRef.current = nowMs;

        const effectiveBpm = getEffectiveBpm(proj, playheadRef.current);
        const dtBeats = dtSec * (effectiveBpm / 60);
        let nextBeat = playheadRef.current + dtBeats;

        let maxSongBeat = 64;
        for (const tr of proj.tracks) {
          for (const cl of tr.clips) {
            maxSongBeat = Math.max(maxSongBeat, Math.ceil((cl.startBeat + cl.durationBeats) / 4) * 4);
          }
        }

        if (proj.loopEnabled && nextBeat >= proj.loopEndBeat) {
          audioEngine.stopAllAudioSources();
          nextBeat = proj.loopStartBeat;
          lastScheduledStepRef.current = Math.floor(nextBeat * 4) - 1;
        } else if (nextBeat >= maxSongBeat) {
          audioEngine.stopAllAudioSources();
          nextBeat = 0;
          lastScheduledStepRef.current = -1;
        }

        const ctx = audioEngine.ensureContext();
        const targetStep = Math.floor(nextBeat * 4);
        if (targetStep > lastScheduledStepRef.current) {
          for (let s = lastScheduledStepRef.current + 1; s <= targetStep; s++) {
            schedule16thStep(s, ctx.currentTime + 0.02);
          }
          lastScheduledStepRef.current = targetStep;
        }

        playheadRef.current = nextBeat;
        setPlayheadBeat(nextBeat);

        const recSync = proj.recordingSync;
        if (
          isRecordingRef.current &&
          recSync?.punchInEnabled &&
          typeof recSync.punchOutBeat === 'number' &&
          nextBeat >= recSync.punchOutBeat
        ) {
          isRecordingRef.current = false;
          setIsRecording(false);
          setIsPlaying(false);
          mediaRecorderRef.current?.stop();
          audioEngine.stopAllAudioSources();
        }
      } else {
        lastFrameTimeRef.current = 0;
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, []);

  const triggerActiveAudioClipsAtBeat = useCallback((startBeat: number) => {
    const proj = projectRef.current;
    const ctx = audioEngine.ensureContext();
    const secPerBeat = 60 / proj.bpm;
    const anySolo = proj.tracks.some((t) => t.solo);
    for (const track of proj.tracks) {
      if (track.mute || (anySolo && !track.solo)) continue;
      const trackNode = audioEngine.getOrUpdateLiveTrackBus(track);
      for (const clip of track.clips) {
        if (clip.kind !== 'audio' || !clip.audio) continue;
        // Skip beat-boundary exact starts (handled by schedule16thStep) and only resume mid-clip playback
        if (startBeat > clip.startBeat + 0.01 && startBeat < clip.startBeat + clip.durationBeats - 0.05) {
          const elapsedBeats = startBeat - clip.startBeat;
          const remainingBeats = clip.durationBeats - elapsedBeats;
          const rate = clip.audio.pitchSemitones ? Math.pow(2, clip.audio.pitchSemitones / 12) : 1;
          audioEngine.scheduleAudioClip(
            ctx,
            trackNode,
            clip.audio.bufferId,
            ctx.currentTime + 0.02,
            clip.audio.trimStartSeconds + elapsedBeats * secPerBeat * rate,
            remainingBeats * secPerBeat,
            0,
            clip.fadeOutBeats * secPerBeat,
            clip.audio.gain,
            clip.audio.pitchSemitones ?? 0
          );
        }
      }
    }
  }, []);

  const togglePlay = useCallback(() => {
    const ctx = audioEngine.ensureContext();
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }
    setIsPlaying((prev) => {
      if (!prev) {
        lastScheduledStepRef.current = Math.floor(playheadRef.current * 4) - 1;
        lastFrameTimeRef.current = performance.now();
        triggerActiveAudioClipsAtBeat(playheadRef.current);
      } else {
        audioEngine.stopAllAudioSources();
      }
      return !prev;
    });
  }, [triggerActiveAudioClipsAtBeat]);

  const cancelCountIn = useCallback(() => {
    countInCancelledRef.current = true;
    countInTimersRef.current.forEach((id) => window.clearTimeout(id));
    countInTimersRef.current = [];
    setCountInBeatLabel(null);
  }, []);

  const stopTransport = useCallback(() => {
    cancelCountIn();
    audioEngine.stopAllAudioSources();
    audioEngine.stopLiveInputMonitor();
    if (isRecordingRef.current && mediaRecorderRef.current?.state === 'recording') {
      mediaRecorderRef.current.stop();
      setIsRecording(false);
    }
    setIsPlaying(false);
    setPlayheadBeat(0);
    playheadRef.current = 0;
    lastScheduledStepRef.current = -1;
  }, [cancelCountIn]);

  const rewindTransport = useCallback(() => {
    audioEngine.stopAllAudioSources();
    setPlayheadBeat(0);
    playheadRef.current = 0;
    lastScheduledStepRef.current = -1;
    if (isPlayingRef.current) {
      triggerActiveAudioClipsAtBeat(0);
    }
  }, [triggerActiveAudioClipsAtBeat]);

  // Global keyboard shortcuts (Space = Play/Pause, Ctrl/Cmd+Z = Undo)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.code === 'Space') {
        e.preventDefault();
        togglePlay();
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [togglePlay, handleUndo, handleRedo]);

  const runCountInIfNeeded = useCallback(async (): Promise<boolean> => {
    const proj = projectRef.current;
    const metro = { ...DEFAULT_METRONOME_SETTINGS, ...(proj.metronome ?? {}) };
    if (metro.countInBars <= 0) return true;

    cancelCountIn();
    countInCancelledRef.current = false;
    const ctx = audioEngine.ensureContext();
    if (ctx.state === 'suspended') await ctx.resume();

    const beatsPerBar =
      proj.timeSignature === '3/4'
        ? 3
        : proj.timeSignature === '6/8'
          ? 6
          : proj.timeSignature === '7/8'
            ? 7
            : 4;
    const totalBeats = metro.countInBars * beatsPerBar;
    const beatSec = 60 / proj.bpm;
    const startAudioTime = ctx.currentTime + 0.06;

    for (let i = 0; i < totalBeats; i++) {
      const t = startAudioTime + i * beatSec;
      const isDown = i % beatsPerBar === 0;
      audioEngine.playMetronomeClick(t, isDown ? 'downbeat' : 'beat', metro);
      const delayMs = Math.max(0, Math.round((t - ctx.currentTime) * 1000));
      const barNum = Math.floor(i / beatsPerBar) + 1;
      const beatNum = (i % beatsPerBar) + 1;
      const timerId = window.setTimeout(() => {
        if (!countInCancelledRef.current) {
          setCountInBeatLabel(`${barNum}:${beatNum}`);
        }
      }, delayMs);
      countInTimersRef.current.push(timerId);
    }

    const totalMs = Math.round((startAudioTime + totalBeats * beatSec - ctx.currentTime) * 1000);
    return await new Promise<boolean>((resolve) => {
      const doneId = window.setTimeout(() => {
        setCountInBeatLabel(null);
        resolve(!countInCancelledRef.current);
      }, totalMs);
      countInTimersRef.current.push(doneId);
    });
  }, [cancelCountIn]);

  const startMicRecording = async (targetTrack: Track) => {
    midiRecModeRef.current = 'mic';
    if (!navigator.mediaDevices?.getUserMedia) {
      notify('Microphone recording is unavailable in this browser context. You can still import audio files!');
      return;
    }

    const recSync = { ...DEFAULT_RECORDING_SYNC, ...(projectRef.current.recordingSync ?? {}) };

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          ...(recSync.inputDeviceId ? { deviceId: { exact: recSync.inputDeviceId } } : {}),
          echoCancellation: !recSync.rawMicInput,
          noiseSuppression: !recSync.rawMicInput,
          autoGainControl: !recSync.rawMicInput,
          channelCount: recSync.inputChannels ?? 1,
        },
      });
      mediaStreamRef.current = stream;

      const proceed = await runCountInIfNeeded();
      if (!proceed) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }

      if (recSync.punchInEnabled && typeof recSync.punchInBeat === 'number') {
        playheadRef.current = recSync.punchInBeat;
        setPlayheadBeat(recSync.punchInBeat);
        lastScheduledStepRef.current = Math.floor(recSync.punchInBeat * 4) - 1;
      }

      const recorder = new MediaRecorder(stream);
      recordedChunksRef.current = [];
      recStartBeatRef.current = playheadRef.current;
      let recorderActualStartPerf = performance.now();
      const callStartPerf = performance.now();

      if (recSync.liveInputMonitor) {
        void audioEngine.startLiveInputMonitor(
          stream,
          targetTrack,
          recSync.inputGain ?? 0.85,
          projectRef.current.globalKey,
          projectRef.current.globalScale,
          recSync.inputChannels ?? 1
        );
      }

      recorder.onstart = () => {
        recorderActualStartPerf = performance.now();
      };

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) recordedChunksRef.current.push(e.data);
      };

      recorder.onstop = async () => {
        audioEngine.stopLiveInputMonitor();
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(recordedChunksRef.current, { type: 'audio/webm' });
        try {
          const latestSync = { ...DEFAULT_RECORDING_SYNC, ...(projectRef.current.recordingSync ?? {}) };
          const { bufferId, buffer, peaks } = await audioEngine.decodeBlobToBuffer(
            blob,
            (latestSync.inputChannels ?? 1) === 1
          );
          const hwMs = latestSync.autoHardwareSync ? audioEngine.getHardwareLatencyMs() : 0;
          const startupDeltaMs = Math.max(0, Math.min(80, recorderActualStartPerf - callStartPerf));
          const totalSyncMs = hwMs + latestSync.latencyCompMs - startupDeltaMs;

          let trimStartSeconds = 0;
          let clipStartBeat = Number(recStartBeatRef.current.toFixed(2));
          if (totalSyncMs >= 0) {
            trimStartSeconds = Math.min(Math.max(0, buffer.duration - 0.08), totalSyncMs / 1000);
          } else {
            const earlierBeats = (Math.abs(totalSyncMs) / 1000) * (projectRef.current.bpm / 60);
            clipStartBeat = Math.max(0, Number((clipStartBeat - earlierBeats).toFixed(2)));
          }

          const effectiveDurationSec = Math.max(0.15, buffer.duration - trimStartSeconds);
          const durationBeats = Math.max(
            0.5,
            Number(((effectiveDurationSec * projectRef.current.bpm) / 60).toFixed(2))
          );

          const armedTrack =
            projectRef.current.tracks.find((t) => t.id === targetTrack.id) ??
            projectRef.current.tracks.find((t) => t.armed && t.type === 'audio') ??
            projectRef.current.tracks.find((t) => t.type === 'audio') ??
            projectRef.current.tracks[0];

          const fx = armedTrack.fx ?? DEFAULT_TRACK_FX;
          let finalBufferId = bufferId;
          let finalPeaks = peaks;
          let rawBufferId: string | undefined;
          let telemetry: PitchTelemetryPoint[] | undefined;
          let tunedAvgCents = 0;

          if ((fx.autoTuneStrength ?? 0) >= 5 || Math.abs(fx.formantShift ?? 0) >= 0.5) {
            const tuned = audioEngine.applyAutoTuneToBuffer(bufferId, {
              strength: fx.autoTuneStrength ?? 75,
              retuneSpeedMs: fx.retuneSpeedMs ?? 16,
              humanize: fx.autoTuneHumanize ?? 25,
              formantShift: fx.formantShift ?? 0,
              globalKey: projectRef.current.globalKey,
              globalScale: projectRef.current.globalScale,
            });
            if (tuned) {
              rawBufferId = bufferId;
              finalBufferId = tuned.bufferId;
              finalPeaks = tuned.peaks;
              telemetry = tuned.telemetry;
              tunedAvgCents = tuned.avgCorrectionCents;
            }
          }

          const newAudioData = {
            bufferId: finalBufferId,
            rawBufferId,
            durationSeconds: buffer.duration,
            trimStartSeconds: Number(trimStartSeconds.toFixed(4)),
            waveformPeaks: finalPeaks,
            gain: 1,
            autoTuneTelemetry: telemetry,
          };

          const existingTakeHost = armedTrack.clips.find(
            (c) =>
              c.kind === 'audio' &&
              c.audio &&
              Math.abs(c.startBeat - clipStartBeat) <= 1.0
          );

          if (existingTakeHost && existingTakeHost.audio) {
            const baseTakes =
              existingTakeHost.takes && existingTakeHost.takes.length > 0
                ? existingTakeHost.takes
                : [
                    {
                      id: `take-1-${existingTakeHost.id}`,
                      name: 'Take 1',
                      audio: existingTakeHost.audio,
                      recordedAt: new Date().toISOString(),
                    },
                  ];
            const nextTake = {
              id: `take-${baseTakes.length + 1}-${Date.now()}`,
              name: `Take ${baseTakes.length + 1}`,
              audio: newAudioData,
              recordedAt: new Date().toISOString(),
            };
            const allTakes = [...baseTakes, nextTake];
            commitProject((prev) => ({
              ...prev,
              tracks: prev.tracks.map((t) =>
                t.id === armedTrack.id
                  ? {
                      ...t,
                      clips: t.clips.map((c) =>
                        c.id === existingTakeHost.id
                          ? {
                              ...c,
                              durationBeats,
                              audio: newAudioData,
                              takes: allTakes,
                              activeTakeId: nextTake.id,
                            }
                          : c
                      ),
                    }
                  : t
              ),
            }));
            setSelectedTrackId(armedTrack.id);
            setSelectedClipId(existingTakeHost.id);
            notify(
              `Comp Take ${allTakes.length} stacked (${effectiveDurationSec.toFixed(1)}s, synced ${Math.round(totalSyncMs)}ms) — switch T1..T${allTakes.length} on clip bar!`
            );
          } else {
            const firstTakeId = `take-1-${Date.now()}`;
            const newClip: Clip = {
              id: `clip-rec-${Date.now()}`,
              trackId: armedTrack.id,
              name: `Mic Take ${new Date().toLocaleTimeString([], { minute: '2-digit', second: '2-digit' })}`,
              startBeat: clipStartBeat,
              durationBeats,
              color: '#f59e0b',
              kind: 'audio',
              fadeInBeats: 0.03,
              fadeOutBeats: 0.08,
              audio: newAudioData,
              takes: [
                {
                  id: firstTakeId,
                  name: 'Take 1',
                  audio: newAudioData,
                  recordedAt: new Date().toISOString(),
                },
              ],
              activeTakeId: firstTakeId,
            };

            commitProject((prev) => ({
              ...prev,
              tracks: prev.tracks.map((t) =>
                t.id === armedTrack.id ? { ...t, clips: [...t.clips, newClip] } : t
              ),
            }));
            setSelectedTrackId(armedTrack.id);
            setSelectedClipId(newClip.id);
            notify(
              `Recorded ${effectiveDurationSec.toFixed(1)}s onto ${armedTrack.name} (synced ${Math.round(totalSyncMs)}ms${rawBufferId ? ` • Auto-Tuned ~${tunedAvgCents}c` : ''})`
            );
          }
        } catch {
          notify('Could not decode microphone audio clip.');
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecording(true);
      if (!isPlayingRef.current) togglePlay();
      notify(
        `Recording ${recSync.rawMicInput ? 'low-latency ' : ''}input onto "${targetTrack.name}"... click Stop or Rec to finish.`
      );
    } catch {
      notify('Microphone access denied or no mic connected.');
    }
  };

  // Mic & Live MIDI Recording Toggle
  const toggleRecord = async () => {
    const activeTrack = project.tracks.find((t) => t.id === selectedTrackId) ?? project.tracks[0];

    if (countInBeatLabel) {
      cancelCountIn();
      notify('Count-in cancelled.');
      return;
    }

    if (isRecording) {
      if (midiRecModeRef.current === 'midi') {
        setIsRecording(false);
        setIsPlaying(false);
        audioEngine.stopAllAudioSources();
        const recorded = midiRecNotesRef.current;
        if (recorded.length > 0) {
          const clipStart = Math.max(0, Math.floor(recStartBeatRef.current));
          const maxNoteEnd = recorded.reduce((m, n) => Math.max(m, n.startBeat + n.durationBeats), 4);
          const durationBeats = Math.max(4, Math.ceil(maxNoteEnd / 4) * 4);
          const newClip: Clip = {
            id: `clip-midirec-${Date.now()}`,
            trackId: activeTrack.id,
            name: `Live MIDI Take`,
            startBeat: clipStart,
            durationBeats,
            color: activeTrack.color,
            kind: 'midi',
            notes: recorded,
            fadeInBeats: 0,
            fadeOutBeats: 0,
          };
          commitProject((prev) => ({
            ...prev,
            tracks: prev.tracks.map((t) =>
              t.id === activeTrack.id ? { ...t, clips: [...t.clips, newClip] } : t
            ),
          }));
          setSelectedClipId(newClip.id);
          notify(`Recorded ${recorded.length} MIDI notes onto ${activeTrack.name}!`);
        } else {
          notify('Stopped MIDI recording (no notes played).');
        }
        midiRecNotesRef.current = [];
        return;
      }

      mediaRecorderRef.current?.stop();
      setIsRecording(false);
      setIsPlaying(false);
      audioEngine.stopAllAudioSources();
      return;
    }

    // If selected track is MIDI / Instrument (not audio), record live QWERTY/keyboard MIDI!
    if (activeTrack.type !== 'audio') {
      const proceed = await runCountInIfNeeded();
      if (!proceed) return;
      midiRecModeRef.current = 'midi';
      midiRecNotesRef.current = [];
      recStartBeatRef.current = playheadRef.current;
      setIsRecording(true);
      if (!isPlayingRef.current) togglePlay();
      setDockTab('instruments');
      notify(`Recording live MIDI onto "${activeTrack.name}" — play keys (Z–M / Q–U) then click Rec to finish!`);
      return;
    }

    await startMicRecording(activeTrack);
  };

  // Dedicated Hands-Off Vocal Booth recording (always targets/creates an Audio Vocal track)
  const recordVocalBooth = async () => {
    if (isRecording) {
      mediaRecorderRef.current?.stop();
      setIsRecording(false);
      setIsPlaying(false);
      return;
    }
    let vocalTrack = project.tracks.find((t) => t.type === 'audio');
    if (!vocalTrack) {
      const newVocal: Track = {
        id: `trk-vox-${Date.now()}`,
        name: 'Lead Vocal Booth',
        type: 'audio',
        color: TRACK_COLORS[3],
        volume: 0.95,
        pan: 0,
        mute: false,
        solo: false,
        armed: true,
        instrument: 'sampler',
        synthParams: { ...DEFAULT_SYNTH_PARAMS },
        bass808Params: { ...DEFAULT_808_PARAMS },
        fx: {
          ...DEFAULT_TRACK_FX,
          hpfHz: 95,
          eqHighDb: 4,
          compThreshold: -20,
          compRatio: 4.5,
          reverbMix: 0.22,
          autoTuneStrength: 75,
          retuneSpeedMs: 14,
          deEsser: 50,
          vocalDoubler: 35,
        },
        clips: [],
      };
      commitProject((prev) => ({ ...prev, tracks: [...prev.tracks, newVocal] }));
      vocalTrack = newVocal;
    }
    setSelectedTrackId(vocalTrack.id);
    await startMicRecording(vocalTrack);
  };

  const handleLiveNotePlay = useCallback((midi: number, velocity = 102) => {
    if (!isRecordingRef.current || midiRecModeRef.current !== 'midi') return;
    const proj = projectRef.current;
    const recSync = { ...DEFAULT_RECORDING_SYNC, ...(proj.recordingSync ?? {}) };
    const hwLatencySec = recSync.autoHardwareSync ? audioEngine.getHardwareLatencyMs() / 1000 : 0;
    const latencyBeats = hwLatencySec * (proj.bpm / 60);
    const rawRelBeat = Math.max(0, playheadRef.current - latencyBeats - Math.floor(recStartBeatRef.current));
    const snapDiv =
      proj.snapResolution === 'bar'
        ? 0.25
        : proj.snapResolution === 'beat'
          ? 1
          : proj.snapResolution === '1/8'
            ? 2
            : proj.snapResolution === '1/16'
              ? 4
              : 8;
    const quantizedBeat = Math.round(rawRelBeat * snapDiv) / snapDiv;
    midiRecNotesRef.current.push({
      id: `recn-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      pitch: midi,
      startBeat: quantizedBeat,
      durationBeats: 0.5,
      velocity,
    });
  }, []);

  const selectedTrackRef = useRef<string>(selectedTrackId);
  selectedTrackRef.current = selectedTrackId;

  const handleConnectMidi = useCallback(async () => {
    if (!webMidiController.isSupported()) {
      notify('Web MIDI is available in Chrome, Edge, and Opera desktop browsers.');
      return;
    }
    const devices = await webMidiController.connect({
      onDevicesChanged: (names) => setMidiDevices(names),
      onNoteOn: (midi, velocity) => {
        const proj = projectRef.current;
        const trk = proj.tracks.find((t) => t.id === selectedTrackRef.current) ?? proj.tracks[1] ?? proj.tracks[0];
        const ctx = audioEngine.ensureContext();
        if (ctx.state === 'suspended') void ctx.resume();
        const node = audioEngine.getOrUpdateLiveTrackBus(trk);
        audioEngine.playInstrumentNote(
          ctx,
          node,
          trk.instrument,
          midi,
          velocity,
          ctx.currentTime + 0.01,
          0.45,
          trk.synthParams,
          trk.bass808Params,
          trk.sampleBufferId
        );
        handleLiveNotePlay(midi, velocity);
      },
      onControlChange: (cc, value) => {
        const norm = value / 127;
        const armed = midiLearnRef.current;
        if (armed) {
          commitProject((prev) => ({
            ...prev,
            midiMappings: [
              ...(prev.midiMappings ?? []).filter(
                (m) => !(m.cc === cc || (m.trackId === armed.trackId && m.param === armed.param))
              ),
              { id: `mm-${Date.now()}`, cc, trackId: armed.trackId, param: armed.param },
            ],
          }));
          setMidiLearnTarget(null);
          notify(`MIDI Learn: Mapped CC #${cc} → ${armed.param.toUpperCase()}!`);
          return;
        }
        const mappings = (projectRef.current.midiMappings ?? []).filter((m) => m.cc === cc);
        if (mappings.length === 0) return;
        commitProject((prev) => ({
          ...prev,
          tracks: prev.tracks.map((t) => {
            const match = mappings.find((m) => m.trackId === t.id);
            if (!match) return t;
            const baseFx = t.fx ?? { ...DEFAULT_TRACK_FX };
            if (match.param === 'volume') return { ...t, volume: Number((norm * 1.2).toFixed(2)) };
            if (match.param === 'pan') return { ...t, pan: Number((norm * 2 - 1).toFixed(2)) };
            if (match.param === 'filter') return { ...t, fx: { ...baseFx, hpfHz: Math.round(20 + norm * 3500) } };
            if (match.param === 'reverb') return { ...t, fx: { ...baseFx, reverbMix: Number((norm * 0.8).toFixed(2)) } };
            if (match.param === 'drive') return { ...t, fx: { ...baseFx, drive: Math.round(norm * 100) } };
            return t;
          }),
        }));
      },
    });
    if (devices.length > 0) {
      notify(`Connected USB MIDI: ${devices.join(', ')}`);
    } else {
      notify('Web MIDI ready — plug in a USB MIDI keyboard or pad controller to play live.');
    }
  }, [handleLiveNotePlay, notify]);

  // Track & Clip Actions
  const handleAddTrack = (type: TrackType) => {
    const cap = isProSubscriber ? 128 : 32;
    if (project.tracks.length >= cap) {
      notify(
        isProSubscriber
          ? 'Project cap is 128 tracks.'
          : 'Free tier limit is 32 tracks — Upgrade to Pro ($9.99/mo) for 128 tracks!'
      );
      return;
    }
    const idx = project.tracks.length;
    const color = TRACK_COLORS[idx % TRACK_COLORS.length];
    const newTrack: Track = {
      id: `trk-${Date.now()}`,
      name:
        type === 'audio'
          ? `Audio ${idx + 1}`
          : type === 'bus'
          ? `Bus Group ${idx + 1}`
          : type === 'midi'
          ? `MIDI Track ${idx + 1}`
          : `Synth Track ${idx + 1}`,
      type,
      color,
      volume: 0.85,
      pan: 0,
      mute: false,
      solo: false,
      armed: type === 'audio',
      instrument: type === 'audio' ? 'sampler' : 'synth',
      synthParams: { ...DEFAULT_SYNTH_PARAMS },
      bass808Params: { ...DEFAULT_808_PARAMS },
      clips: [],
    };
    commitProject((prev) => ({ ...prev, tracks: [...prev.tracks, newTrack] }));
    setSelectedTrackId(newTrack.id);
  };

  const handleUpdateTrack = (trackId: string, patch: Partial<Track>) => {
    commitProject((prev) => ({
      ...prev,
      tracks: prev.tracks.map((t) => (t.id === trackId ? { ...t, ...patch } : t)),
    }));
  };

  const handleDeleteTrack = (trackId: string) => {
    commitProject((prev) => {
      const remaining = prev.tracks.filter((t) => t.id !== trackId);
      if (selectedTrackId === trackId && remaining[0]) {
        setSelectedTrackId(remaining[0].id);
      }
      return { ...prev, tracks: remaining };
    });
  };

  const handleAddMidiClip = (trackId: string) => {
    const track = project.tracks.find((t) => t.id === trackId);
    if (!track) return;
    const newClip: Clip = {
      id: `clip-midi-${Date.now()}`,
      trackId,
      name: `${track.name} MIDI`,
      startBeat: Math.floor(playheadBeat),
      durationBeats: 8,
      color: track.color,
      kind: 'midi',
      fadeInBeats: 0,
      fadeOutBeats: 0,
      notes: [
        { id: `mn-${Date.now()}-1`, pitch: 60, startBeat: 0, durationBeats: 1, velocity: 96 },
        { id: `mn-${Date.now()}-2`, pitch: 63, startBeat: 1, durationBeats: 1, velocity: 92 },
        { id: `mn-${Date.now()}-3`, pitch: 67, startBeat: 2, durationBeats: 1.5, velocity: 100 },
      ],
    };
    commitProject((prev) => ({
      ...prev,
      tracks: prev.tracks.map((t) => (t.id === trackId ? { ...t, clips: [...t.clips, newClip] } : t)),
    }));
    setSelectedClipId(newClip.id);
    setDockTab('piano');
  };

  const handleAddPatternClip = (trackId: string, patternId: string) => {
    const track = project.tracks.find((t) => t.id === trackId);
    const pat = project.patterns.find((p) => p.id === patternId);
    if (!track || !pat) return;
    const newClip: Clip = {
      id: `clip-pat-${Date.now()}`,
      trackId,
      name: pat.name.split(' ').slice(0, 2).join(' '),
      startBeat: Math.floor(playheadBeat),
      durationBeats: pat.stepResolution === 32 ? 8 : 4,
      color: track.color,
      kind: 'pattern',
      patternId: pat.id,
      fadeInBeats: 0,
      fadeOutBeats: 0,
    };
    commitProject((prev) => ({
      ...prev,
      tracks: prev.tracks.map((t) => (t.id === trackId ? { ...t, clips: [...t.clips, newClip] } : t)),
    }));
    setSelectedClipId(newClip.id);
  };

  const handleUploadAudioToTrack = async (trackId: string, file: File) => {
    try {
      const { bufferId, buffer, peaks, detectedBpm } = await audioEngine.decodeFileToBuffer(file);
      const durationBeats = Math.max(1, Number(((buffer.duration * project.bpm) / 60).toFixed(2)));
      const track = project.tracks.find((t) => t.id === trackId);
      const startBeat = Math.floor(playheadBeat);
      const newClip: Clip = {
        id: `clip-aud-${Date.now()}`,
        trackId,
        name: file.name.replace(/\.[^/.]+$/, ''),
        startBeat,
        durationBeats,
        color: track?.color ?? '#f59e0b',
        kind: 'audio',
        fadeInBeats: 0,
        fadeOutBeats: 0,
        audio: {
          bufferId,
          durationSeconds: buffer.duration,
          trimStartSeconds: 0,
          waveformPeaks: peaks,
          gain: 1,
          detectedBpm,
        },
      };
      const endBeat = Math.ceil((startBeat + durationBeats) / 4) * 4;
      commitProject((prev) => ({
        ...prev,
        loopEnabled: durationBeats > 32 ? false : prev.loopEnabled,
        loopEndBeat: endBeat > prev.loopEndBeat ? endBeat : prev.loopEndBeat,
        tracks: prev.tracks.map((t) => (t.id === trackId ? { ...t, clips: [...t.clips, newClip] } : t)),
      }));
      setSelectedTrackId(trackId);
      setSelectedClipId(newClip.id);
      setOnboarding((o) => ({ ...o, beatStep: true }));
      notify(
        `Loaded "${file.name}" (${Math.round(buffer.duration)}s • ~${detectedBpm} BPM) onto "${track?.name ?? 'Track'}"!`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unsupported audio format';
      notify(`Could not decode "${file.name}": ${msg}`);
    }
  };

  const handleImportInstrumental = async (file: File) => {
    try {
      const maxTracks = isProSubscriber ? 128 : 32;
      const { bufferId, buffer, peaks, detectedBpm } = await audioEngine.decodeFileToBuffer(file);
      const durationBeats = Math.max(4, Number(((buffer.duration * project.bpm) / 60).toFixed(2)));

      const existingEmptyAudio = project.tracks.find(
        (t) =>
          t.type === 'audio' &&
          t.clips.length === 0 &&
          (t.name.toLowerCase().includes('instrumental') || t.name.toLowerCase().includes('beat'))
      );

      if (!existingEmptyAudio && project.tracks.length >= maxTracks) {
        notify(`Max ${maxTracks} tracks reached. Select a track and use "Import Audio to Track" instead.`);
        return;
      }

      const targetTrackId = existingEmptyAudio?.id ?? `trk-inst-${Date.now()}`;
      const clipId = `clip-inst-${Date.now()}`;
      const newClip: Clip = {
        id: clipId,
        trackId: targetTrackId,
        name: file.name.replace(/\.[^/.]+$/, ''),
        startBeat: 0,
        durationBeats,
        color: '#f59e0b',
        kind: 'audio',
        fadeInBeats: 0,
        fadeOutBeats: 0,
        audio: {
          bufferId,
          durationSeconds: buffer.duration,
          trimStartSeconds: 0,
          waveformPeaks: peaks,
          gain: 1,
          detectedBpm,
        },
      };

      const endBeat = Math.max(16, Math.ceil(durationBeats / 4) * 4);
      commitProject((prev) => {
        const nextTracks = existingEmptyAudio
          ? prev.tracks.map((t) =>
              t.id === targetTrackId
                ? { ...t, name: `Instrumental: ${newClip.name.slice(0, 18)}`, clips: [newClip] }
                : t
            )
          : [
              ...prev.tracks,
              {
                id: targetTrackId,
                name: `Instrumental (${newClip.name.slice(0, 16)})`,
                type: 'audio' as TrackType,
                instrument: 'sampler' as const,
                color: '#f59e0b',
                volume: 0.85,
                pan: 0,
                mute: false,
                solo: false,
                armed: false,
                synthParams: { ...DEFAULT_SYNTH_PARAMS },
                bass808Params: { ...DEFAULT_808_PARAMS },
                fx: { ...DEFAULT_TRACK_FX },
                clips: [newClip],
              },
            ];
        return {
          ...prev,
          loopEnabled: durationBeats > 32 ? false : prev.loopEnabled,
          loopStartBeat: 0,
          loopEndBeat: endBeat,
          tracks: nextTracks,
        };
      });

      audioEngine.stopAllAudioSources();
      setPlayheadBeat(0);
      playheadRef.current = 0;
      lastScheduledStepRef.current = -1;
      setSelectedTrackId(targetTrackId);
      setSelectedClipId(clipId);
      setOnboarding((o) => ({ ...o, beatStep: true }));
      notify(
        `Instrumental "${newClip.name}" (${Math.round(buffer.duration)}s • ~${detectedBpm} BPM) loaded at Bar 1!`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unsupported audio format';
      notify(`Could not decode instrumental "${file.name}": ${msg}`);
    }
  };

  const handleWarpAudioClip = (
    trackId: string,
    clipId: string,
    pitchSemitones: number,
    targetBpm?: number
  ) => {
    const trk = project.tracks.find((t) => t.id === trackId);
    const clip = trk?.clips.find((c) => c.id === clipId);
    if (!clip?.audio) return;
    const origBpm = clip.audio.detectedBpm ?? project.bpm;
    const stretchRatio = targetBpm && origBpm > 0 ? origBpm / targetBpm : 1.0;
    const warped = audioEngine.createWarpedBuffer(clip.audio.bufferId, pitchSemitones, stretchRatio);
    if (!warped) {
      notify('Audio buffer not in memory — re-import audio to time-warp.');
      return;
    }
    const newDurBeats = Math.max(
      1,
      Number(((warped.buffer.duration * project.bpm) / 60).toFixed(2))
    );
    handleUpdateClip(trackId, clipId, {
      durationBeats: newDurBeats,
      audio: {
        ...clip.audio,
        bufferId: warped.bufferId,
        durationSeconds: warped.buffer.duration,
        trimStartSeconds: 0,
        waveformPeaks: warped.peaks,
        pitchSemitones: 0, // baked via OLA without speed artifact
        detectedBpm: targetBpm ?? clip.audio.detectedBpm,
        preservePitch: true,
      },
    });
    notify(
      `Time-warped "${clip.name}" cleanly (${pitchSemitones >= 0 ? `+${pitchSemitones}` : pitchSemitones} st, locked to ${targetBpm ?? project.bpm} BPM)!`
    );
  };

  const handleStretchAudioClip = (trackId: string, clipId: string, newDurationBeats: number) => {
    const trk = project.tracks.find((t) => t.id === trackId);
    const clip = trk?.clips.find((c) => c.id === clipId);
    if (!clip || clip.kind !== 'audio' || !clip.audio) return;
    const sourceId = clip.audio.rawBufferId ?? clip.audio.bufferId;
    const srcBuf = audioEngine.audioBuffers.get(sourceId);
    if (!srcBuf) return;
    const targetSeconds = (newDurationBeats * 60) / project.bpm;
    const ratio = Math.max(0.5, Math.min(2.0, targetSeconds / Math.max(0.1, srcBuf.duration)));
    const warped = audioEngine.createWarpedBuffer(sourceId, clip.audio.pitchSemitones ?? 0, ratio);
    if (!warped) return;
    handleUpdateClip(trackId, clipId, {
      durationBeats: newDurationBeats,
      audio: {
        ...clip.audio,
        rawBufferId: sourceId,
        bufferId: warped.bufferId,
        durationSeconds: warped.buffer.duration,
        trimStartSeconds: 0,
        waveformPeaks: warped.peaks,
        preservePitch: true,
      },
    });
    notify(`Time-stretched "${clip.name}" to ${newDurationBeats.toFixed(1)} beats (pitch preserved)!`);
  };

  const handleTranscribeClipToMidi = (clip: Clip) => {
    if (!clip.audio) return;
    const notes = audioEngine.transcribeBufferToMidi(
      clip.audio.bufferId,
      project.bpm,
      project.globalKey,
      project.globalScale
    );
    if (notes.length === 0) {
      notify('Could not detect pitched melody notes in this clip.');
      return;
    }
    const cap = isProSubscriber ? 128 : 32;
    if (project.tracks.length >= cap) {
      notify(`Max ${cap} tracks reached.`);
      return;
    }
    const ts = Date.now();
    const trkId = `trk-a2m-${ts}`;
    const newClipId = `clip-a2m-${ts}`;
    const maxEnd = Math.max(
      4,
      Math.ceil(notes.reduce((m, n) => Math.max(m, n.startBeat + n.durationBeats), 4) / 4) * 4
    );
    const newTrack: Track = {
      id: trkId,
      name: `MIDI (${clip.name.slice(0, 14)})`,
      type: 'instrument',
      color: TRACK_COLORS[project.tracks.length % TRACK_COLORS.length],
      volume: 0.85,
      pan: 0,
      mute: false,
      solo: false,
      armed: false,
      instrument: 'epiano',
      synthParams: { ...DEFAULT_SYNTH_PARAMS },
      bass808Params: { ...DEFAULT_808_PARAMS },
      clips: [
        {
          id: newClipId,
          trackId: trkId,
          name: `${clip.name} → MIDI`,
          startBeat: clip.startBeat,
          durationBeats: maxEnd,
          color: TRACK_COLORS[2],
          kind: 'midi',
          notes,
          fadeInBeats: 0,
          fadeOutBeats: 0,
        },
      ],
    };
    commitProject((prev) => ({ ...prev, tracks: [...prev.tracks, newTrack] }));
    setSelectedTrackId(trkId);
    setSelectedClipId(newClipId);
    setDockTab('piano');
    notify(`Audio→MIDI transcribed ${notes.length} notes onto "${newTrack.name}"!`);
  };

  const handleLoadSampleForTrack = async (trackId: string, file: File) => {
    try {
      const { bufferId } = await audioEngine.decodeFileToBuffer(file);
      handleUpdateTrack(trackId, {
        instrument: 'sampler',
        sampleName: file.name,
        sampleBufferId: bufferId,
      });
      notify(`Sampler loaded "${file.name}" — play it on the keyboard!`);
    } catch {
      notify('Could not load audio sample.');
    }
  };

  const handleUpdateClip = (trackId: string, clipId: string, patch: Partial<Clip>) => {
    commitProject((prev) => ({
      ...prev,
      tracks: prev.tracks.map((t) =>
        t.id === trackId
          ? { ...t, clips: t.clips.map((c) => (c.id === clipId ? { ...c, ...patch } : c)) }
          : t
      ),
    }));
  };

  const handleSplitClipAtPlayhead = (trackId: string, clipId: string) => {
    const track = project.tracks.find((t) => t.id === trackId);
    const clip = track?.clips.find((c) => c.id === clipId);
    if (!clip) return;
    if (playheadBeat <= clip.startBeat + 0.25 || playheadBeat >= clip.startBeat + clip.durationBeats - 0.25) {
      notify('Move playhead inside the clip to split it.');
      return;
    }
    const splitRel = playheadBeat - clip.startBeat;
    const rate = clip.audio?.pitchSemitones ? Math.pow(2, clip.audio.pitchSemitones / 12) : 1;
    const splitSecOffset = (splitRel * 60) / project.bpm * rate;
    const leftClip: Clip = {
      ...clip,
      durationBeats: splitRel,
      notes: clip.notes?.filter((n) => n.startBeat < splitRel),
    };
    const rightClip: Clip = {
      ...clip,
      id: `clip-split-${Date.now()}`,
      startBeat: playheadBeat,
      durationBeats: clip.durationBeats - splitRel,
      notes: clip.notes
        ?.filter((n) => n.startBeat >= splitRel)
        .map((n) => ({ ...n, id: `${n.id}-r`, startBeat: n.startBeat - splitRel })),
      audio: clip.audio
        ? {
            ...clip.audio,
            trimStartSeconds: clip.audio.trimStartSeconds + splitSecOffset,
          }
        : undefined,
    };
    commitProject((prev) => ({
      ...prev,
      tracks: prev.tracks.map((t) =>
        t.id === trackId
          ? { ...t, clips: [...t.clips.filter((c) => c.id !== clipId), leftClip, rightClip] }
          : t
      ),
    }));
  };

  const handleApplyAutoTuneToTrack = (trackId: string, overrides?: VocalNoteOverride[]) => {
    const trk = project.tracks.find((t) => t.id === trackId);
    if (!trk) return;
    const audioClips = trk.clips.filter((c) => c.kind === 'audio' && c.audio);
    if (audioClips.length === 0) {
      notify('No audio vocal clips on this track yet — record or import audio first!');
      return;
    }
    const fx = trk.fx ?? DEFAULT_TRACK_FX;
    let tunedCount = 0;
    let totalVoiced = 0;
    let centsAcc = 0;

    const updatedClips = trk.clips.map((c) => {
      if (c.kind !== 'audio' || !c.audio) return c;
      const sourceId = c.audio.rawBufferId ?? c.audio.bufferId;
      const activeOverrides = overrides ?? c.audio.noteOverrides;
      const res = audioEngine.applyAutoTuneToBuffer(sourceId, {
        strength: fx.autoTuneStrength ?? 75,
        retuneSpeedMs: fx.retuneSpeedMs ?? 16,
        humanize: fx.autoTuneHumanize ?? 25,
        formantShift: fx.formantShift ?? 0,
        globalKey: project.globalKey,
        globalScale: project.globalScale,
        noteOverrides: activeOverrides,
      });
      if (!res) return c;
      tunedCount++;
      totalVoiced += res.voicedFrameCount;
      centsAcc += res.avgCorrectionCents;
      return {
        ...c,
        audio: {
          ...c.audio,
          rawBufferId: sourceId,
          bufferId: res.bufferId,
          waveformPeaks: res.peaks,
          autoTuneTelemetry: res.telemetry,
          noteOverrides: activeOverrides,
        },
      };
    });

    if (tunedCount === 0) {
      notify('Could not tune clips — ensure audio buffers are loaded.');
      return;
    }

    handleUpdateTrack(trackId, { clips: updatedClips });
    const avgC = Math.round(centsAcc / tunedCount);
    notify(
      `Auto-Tuned ${tunedCount} vocal clip${tunedCount > 1 ? 's' : ''} to ${project.globalKey} ${project.globalScale} (${totalVoiced} voiced frames • avg ${avgC}c)!`
    );
  };

  const handleBypassAutoTuneOnTrack = (trackId: string) => {
    const trk = project.tracks.find((t) => t.id === trackId);
    if (!trk) return;
    let restored = 0;
    const updatedClips = trk.clips.map((c) => {
      if (c.kind !== 'audio' || !c.audio?.rawBufferId) return c;
      const rawBuf = audioEngine.audioBuffers.get(c.audio.rawBufferId);
      const rawPeaks = rawBuf ? audioEngine.computePeaks(rawBuf, 80) : c.audio.waveformPeaks;
      restored++;
      return {
        ...c,
        audio: {
          ...c.audio,
          bufferId: c.audio.rawBufferId,
          rawBufferId: undefined,
          waveformPeaks: rawPeaks,
          autoTuneTelemetry: undefined,
        },
      };
    });
    if (restored > 0) {
      handleUpdateTrack(trackId, { clips: updatedClips });
      notify(`Restored raw un-tuned vocals on ${restored} clip${restored > 1 ? 's' : ''}.`);
    } else {
      notify('Track clips are already raw / un-tuned.');
    }
  };

  const handleDuplicateClip = (trackId: string, clipId: string) => {
    const track = project.tracks.find((t) => t.id === trackId);
    const clip = track?.clips.find((c) => c.id === clipId);
    if (!clip) return;
    const dup: Clip = {
      ...JSON.parse(JSON.stringify(clip)),
      id: `clip-dup-${Date.now()}`,
      startBeat: clip.startBeat + clip.durationBeats,
    };
    commitProject((prev) => ({
      ...prev,
      tracks: prev.tracks.map((t) => (t.id === trackId ? { ...t, clips: [...t.clips, dup] } : t)),
    }));
    setSelectedClipId(dup.id);
  };

  const handlePasteClip = (trackId: string) => {
    if (!copiedClip) return;
    const pasted: Clip = {
      ...JSON.parse(JSON.stringify(copiedClip)),
      id: `clip-paste-${Date.now()}`,
      trackId,
      startBeat: Math.floor(playheadBeat),
    };
    commitProject((prev) => ({
      ...prev,
      tracks: prev.tracks.map((t) => (t.id === trackId ? { ...t, clips: [...t.clips, pasted] } : t)),
    }));
    setSelectedClipId(pasted.id);
  };

  const handleDeleteClip = (trackId: string, clipId: string) => {
    commitProject((prev) => ({
      ...prev,
      tracks: prev.tracks.map((t) =>
        t.id === trackId ? { ...t, clips: t.clips.filter((c) => c.id !== clipId) } : t
      ),
    }));
    if (selectedClipId === clipId) setSelectedClipId(null);
  };

  // Loop Library -> Add to Timeline
  const handleAddLoopToProject = (loop: LoopItem) => {
    const color = TRACK_COLORS[project.tracks.length % TRACK_COLORS.length];
    if (loop.drumSteps) {
      const newPatId = `pat-loop-${Date.now()}`;
      const newPat: BeatPattern = {
        id: newPatId,
        name: loop.title,
        kitId: loop.kitId ?? 'trap',
        stepResolution: 16,
        lanes: loop.drumSteps.map((ds, i) =>
          createLane(`l-${Date.now()}-${i}`, ds.voice.toUpperCase(), ds.voice, ds.steps)
        ),
      };
      const drumTrack = project.tracks.find((t) => t.instrument === 'drums') ?? project.tracks[0];
      const maxEnd = drumTrack.clips.reduce((m, c) => Math.max(m, c.startBeat + c.durationBeats), 0);
      const newClip: Clip = {
        id: `clip-loop-${Date.now()}`,
        trackId: drumTrack.id,
        name: loop.title,
        startBeat: maxEnd,
        durationBeats: loop.bars * 4,
        color,
        kind: 'pattern',
        patternId: newPatId,
        fadeInBeats: 0,
        fadeOutBeats: 0,
      };
      commitProject((prev) => ({
        ...prev,
        patterns: [...prev.patterns, newPat],
        activePatternId: newPatId,
        tracks: prev.tracks.map((t) =>
          t.id === drumTrack.id ? { ...t, clips: [...t.clips, newClip] } : t
        ),
      }));
      setSelectedTrackId(drumTrack.id);
      setSelectedClipId(newClip.id);
      notify(`Added drum loop "${loop.title}" to ${drumTrack.name}`);
      return;
    }

    const newTrackId = `trk-loop-${Date.now()}`;
    const newClip: Clip = {
      id: `clip-loop-${Date.now()}`,
      trackId: newTrackId,
      name: loop.title,
      startBeat: 0,
      durationBeats: loop.bars * 4,
      color,
      kind: 'midi',
      fadeInBeats: 0,
      fadeOutBeats: 0,
      notes: (loop.notes ?? []).map((n, i) => ({ ...n, id: `ln-${Date.now()}-${i}` })),
    };
    const newTrack: Track = {
      id: newTrackId,
      name: loop.title,
      type: 'instrument',
      color,
      volume: 0.78,
      pan: 0,
      mute: false,
      solo: false,
      armed: false,
      instrument: loop.instrument,
      synthParams: { ...DEFAULT_SYNTH_PARAMS },
      bass808Params: { ...DEFAULT_808_PARAMS },
      clips: [newClip],
    };
    commitProject((prev) => ({ ...prev, tracks: [...prev.tracks, newTrack] }));
    setSelectedTrackId(newTrackId);
    setSelectedClipId(newClip.id);
    notify(`Added "${loop.title}" as a new ${loop.instrument} track`);
  };

  // Export Master WAV, MP3 320kbps, Standard MIDI (.mid), or Individual Track Stem
  const handleExportWav = async () => {
    try {
      setIsExporting(true);
      const blob = await audioEngine.exportProjectToWav(project);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${project.name.replace(/[^a-z0-9-_]+/gi, '_')}.wav`;
      a.click();
      URL.revokeObjectURL(url);
      setOnboarding((o) => ({ ...o, dropStep: true }));
      notify('Exported Master WAV mixdown!');
    } catch {
      notify('WAV export failed.');
    } finally {
      setIsExporting(false);
    }
  };

  const handleExportMp3 = async () => {
    try {
      setIsExporting(true);
      const blob = await audioEngine.exportProjectToMp3(project);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${project.name.replace(/[^a-z0-9-_]+/gi, '_')}_320kbps.mp3`;
      a.click();
      URL.revokeObjectURL(url);
      setOnboarding((o) => ({ ...o, dropStep: true }));
      notify('Exported Master MP3 (320 kbps Stereo)!');
    } catch {
      notify('MP3 export failed.');
    } finally {
      setIsExporting(false);
    }
  };

  const handleExportMidi = () => {
    try {
      const blob = exportProjectToMidiBlob(project);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${project.name.replace(/[^a-z0-9-_]+/gi, '_')}.mid`;
      a.click();
      URL.revokeObjectURL(url);
      notify('Exported Standard MIDI (.mid) project file!');
    } catch {
      notify('MIDI export failed.');
    }
  };

  const handleExportStem = async (trackId: string) => {
    const track = project.tracks.find((t) => t.id === trackId);
    if (!track) return;
    try {
      setIsExporting(true);
      const blob = await audioEngine.exportProjectToWav(project, trackId);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${project.name.replace(/[^a-z0-9-_]+/gi, '_')}_${track.name.replace(/[^a-z0-9-_]+/gi, '_')}_STEM.wav`;
      a.click();
      URL.revokeObjectURL(url);
      notify(`Exported "${track.name}" stem WAV!`);
    } catch {
      notify('Stem export failed.');
    } finally {
      setIsExporting(false);
    }
  };

  const handleDuplicateTrack = (trackId: string) => {
    const maxTracks = isProSubscriber ? 128 : 32;
    if (project.tracks.length >= maxTracks) {
      notify(
        isProSubscriber
          ? 'Pro limit is 128 tracks.'
          : 'Free tier limit is 32 tracks. Upgrade to Pro Pass ($9.99/mo) for 128 tracks!'
      );
      return;
    }
    const orig = project.tracks.find((t) => t.id === trackId);
    if (!orig) return;
    const copyId = `trk-dup-${Date.now()}`;
    const cloned: Track = {
      ...JSON.parse(JSON.stringify(orig)),
      id: copyId,
      name: `${orig.name} (Copy)`,
      clips: orig.clips.map((c, idx) => ({
        ...JSON.parse(JSON.stringify(c)),
        id: `clip-tdup-${Date.now()}-${idx}`,
        trackId: copyId,
      })),
    };
    commitProject((prev) => ({ ...prev, tracks: [...prev.tracks, cloned] }));
    setSelectedTrackId(copyId);
    notify(`Duplicated "${orig.name}"`);
  };

  const handleReverseAudioClip = (trackId: string, clipId: string) => {
    const track = project.tracks.find((t) => t.id === trackId);
    const clip = track?.clips.find((c) => c.id === clipId);
    if (!clip?.audio) return;
    const res = audioEngine.reverseBuffer(clip.audio.bufferId);
    if (!res) {
      notify('Audio buffer not loaded in memory.');
      return;
    }
    handleUpdateClip(trackId, clipId, {
      audio: {
        ...clip.audio,
        bufferId: res.bufferId,
        waveformPeaks: res.peaks,
        reversed: !clip.audio.reversed,
      },
    });
    notify(`Reversed audio clip "${clip.name}"`);
  };

  const handleGenerateVocalHarmonies = (track: Track) => {
    const audioClips = track.clips.filter((c) => c.kind === 'audio' && c.audio);
    if (audioClips.length === 0) {
      notify(`Record or import an audio vocal clip onto "${track.name}" first to generate +3rd/+5th harmonies!`);
      return;
    }
    const maxTracks = isProSubscriber ? 128 : 32;
    if (project.tracks.length + 2 > maxTracks) {
      notify(`Need 2 free track slots (max ${maxTracks} tracks). Upgrade to Pro Pass for 128 tracks!`);
      return;
    }
    const minorScales = ['Minor', 'Dorian', 'Phrygian', 'Harmonic Minor', 'Pentatonic Minor'];
    const thirdSemi = minorScales.includes(project.globalScale) ? 3 : 4;
    const now = Date.now();
    const harm3Id = `trk-harm3-${now}`;
    const harm5Id = `trk-harm5-${now + 1}`;
    const baseFx: Track['fx'] = {
      ...DEFAULT_TRACK_FX,
      ...(track.fx ?? {}),
      hpfHz: Math.max(140, track.fx?.hpfHz ?? 100),
      reverbMix: Math.min(0.65, (track.fx?.reverbMix ?? 0.18) + 0.16),
      chorusMix: Math.max(0.28, track.fx?.chorusMix ?? 0.12),
    };

    const makeHarmTrack = (id: string, label: string, semi: number, pan: number, color: string): Track => ({
      id,
      name: `${track.name} ${label}`,
      type: 'audio',
      instrument: track.instrument,
      color,
      volume: 0.5,
      pan,
      mute: false,
      solo: false,
      armed: false,
      synthParams: { ...DEFAULT_SYNTH_PARAMS },
      bass808Params: { ...DEFAULT_808_PARAMS },
      fx: baseFx,
      clips: audioClips.map((c, idx) => {
        if (!c.audio) return { ...JSON.parse(JSON.stringify(c)), id: `clip-${id}-${idx}`, trackId: id, name: `${c.name} (${label})`, color };
        const warped = audioEngine.createWarpedBuffer(c.audio.bufferId, semi, 1.0);
        return {
          ...JSON.parse(JSON.stringify(c)),
          id: `clip-${id}-${idx}`,
          trackId: id,
          name: `${c.name} (${label})`,
          color,
          audio: {
            ...c.audio,
            bufferId: warped ? warped.bufferId : c.audio.bufferId,
            waveformPeaks: warped ? warped.peaks : c.audio.waveformPeaks,
            pitchSemitones: warped ? 0 : Math.max(-12, Math.min(12, (c.audio.pitchSemitones ?? 0) + semi)),
            preservePitch: Boolean(warped),
            gain: Math.max(0.35, c.audio.gain * 0.72),
          },
        };
      }),
    });

    const t3 = makeHarmTrack(harm3Id, `+${thirdSemi === 3 ? 'm3' : 'M3'} Harm L`, thirdSemi, -0.45, '#e879f9');
    const t5 = makeHarmTrack(harm5Id, '+5th Harm R', 7, 0.45, '#38bdf8');
    commitProject((prev) => ({
      ...prev,
      tracks: [...prev.tracks, t3, t5],
    }));
    setOnboarding((o) => ({ ...o, mixStep: true }));
    notify(`Generated stereo +${thirdSemi === 3 ? '3rd (minor)' : '3rd (major)'} & +5th AI Vocal Harmonies!`);
  };

  const selectedTrack = project.tracks.find((t) => t.id === selectedTrackId) ?? project.tracks[0];
  let selectedClip: Clip | null = null;
  for (const t of project.tracks) {
    const f = t.clips.find((c) => c.id === selectedClipId);
    if (f) {
      selectedClip = f;
      break;
    }
  }

  const currentStep16 = Math.floor(playheadBeat * 4);

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-[#0b0d12] text-slate-100">
      {/* Top Transport & Master Bar */}
      <TopTransportBar
        project={project}
        isProSubscriber={isProSubscriber}
        onOpenProCheckout={() => setCheckoutTarget({ kind: 'pro' })}
        isPlaying={isPlaying}
        isRecording={isRecording}
        countInBeatLabel={countInBeatLabel}
        midiDevices={midiDevices}
        onConnectMidi={handleConnectMidi}
        playheadBeat={playheadBeat}
        canUndo={undoStack.length > 0}
        canRedo={redoStack.length > 0}
        undoCount={undoStack.length}
        lastSavedText={lastSavedText}
        masterLevel={masterLevel}
        isExporting={isExporting}
        onTogglePlay={togglePlay}
        onStop={stopTransport}
        onRewind={rewindTransport}
        onToggleRecord={toggleRecord}
        onUndo={handleUndo}
        onRedo={handleRedo}
        onManualSave={() => {
          saveProject(project);
          notify('Project saved to workspace storage!');
        }}
        onExportWav={handleExportWav}
        onExportMp3={handleExportMp3}
        onExportMidi={handleExportMidi}
        onUpdateProject={(patch) => commitProject((prev) => ({ ...prev, ...patch }))}
        onNotify={notify}
        statusMessage={statusMessage}
        currentMainTab={mainTab}
        onNavigateTab={(tab) => {
          const next = tab as MainTab;
          setMainTab(next);
          if (next === 'ai_producer') setOnboarding((o) => ({ ...o, beatStep: true }));
          if (next === 'collab') setOnboarding((o) => ({ ...o, dropStep: true }));
        }}
        onOpenTemplates={() => setShowTemplatesModal(true)}
        onToggleQuickstart={() => setOnboarding((o) => ({ ...o, dismissed: !o.dismissed }))}
        onResetSession={() => {
          const fresh = createDefaultProject();
          setProject(fresh);
          setUndoStack([]);
          setRedoStack([]);
          setSelectedTrackId(fresh.tracks[0].id);
          setSelectedClipId(null);
          stopTransport();
          notify('Reset to starter session');
        }}
      />

      {mainTab !== 'studio' && (
        <div className="flex items-center justify-between border-b border-[#252832] bg-[#181a21] px-3 py-1.5 text-xs">
          <button
            onClick={() => setMainTab('studio')}
            className="flex items-center gap-1.5 rounded border border-[#2c303b] bg-[#22252e] px-2.5 py-1 text-[11px] font-semibold text-zinc-100 hover:bg-[#2c303c]"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Back to Studio
          </button>
          <span className="text-[11px] font-medium uppercase tracking-wider text-zinc-400">
            {mainTab.replace('_', ' ')}
          </span>
        </div>
      )}

      <OnboardingTour
        progress={onboarding}
        onJumpStep={(step) => {
          if (step === 'beat') {
            setMainTab('studio');
            setDockTab('sequencer');
            setOnboarding((o) => ({ ...o, beatStep: true }));
          } else if (step === 'booth') {
            setMainTab('studio');
            setDockTab('fx');
            setOnboarding((o) => ({ ...o, boothStep: true }));
          } else if (step === 'mix') {
            setMainTab('studio');
            setDockTab('fx');
            setOnboarding((o) => ({ ...o, mixStep: true }));
          } else {
            setMainTab('collab');
            setOnboarding((o) => ({ ...o, dropStep: true }));
          }
        }}
        onDismiss={() => setOnboarding((o) => ({ ...o, dismissed: true }))}
      />

      {/* Main Content Area */}
      <main className="flex flex-1 flex-col overflow-hidden">
        <Suspense
          fallback={
            <div className="flex flex-1 items-center justify-center bg-[#0b0d12] text-xs font-semibold text-slate-400">
              Loading ProdBooth workspace...
            </div>
          }
        >
          {mainTab === 'home' && (
          <LandingPageView
            isProSubscriber={isProSubscriber}
            onEnterStudio={() => setMainTab('studio')}
            onOpenAiProducer={() => setMainTab('ai_producer')}
            onOpenSocialFeed={() => setMainTab('collab')}
            onOpenProCheckout={() => setCheckoutTarget({ kind: 'pro' })}
            onNotify={notify}
          />
        )}
        {mainTab === 'studio' && (
          <div className="flex flex-1 overflow-hidden">
            {showLoopBrowser && (
              <StudioLoopSidebar
                projectBpm={project.bpm}
                onAddLoop={handleAddLoopToProject}
                onClose={() => setShowLoopBrowser(false)}
              />
            )}
            <div className="flex flex-1 flex-col overflow-hidden">
              {/* Top Half: Multitrack Arrangement */}
              <TimelineArrangement
                project={project}
                playheadBeat={playheadBeat}
                selectedTrackId={selectedTrack.id}
                selectedClipId={selectedClipId}
                copiedClip={copiedClip}
                showLoopBrowser={showLoopBrowser}
                onToggleLoopBrowser={() => setShowLoopBrowser((v) => !v)}
                onSelectTrack={(id) => setSelectedTrackId(id)}
              onSelectClip={(clipId, trackId) => {
                setSelectedClipId(clipId);
                if (trackId) setSelectedTrackId(trackId);
              }}
              onSeek={(b) => {
                audioEngine.stopAllAudioSources();
                setPlayheadBeat(b);
                playheadRef.current = b;
                lastScheduledStepRef.current = Math.floor(b * 4) - 1;
                if (isPlayingRef.current) {
                  triggerActiveAudioClipsAtBeat(b);
                }
              }}
              onAddTrack={handleAddTrack}
              onDuplicateTrack={handleDuplicateTrack}
              onUpdateTrack={handleUpdateTrack}
              onDeleteTrack={handleDeleteTrack}
              onAddMidiClip={handleAddMidiClip}
              onAddPatternClip={handleAddPatternClip}
              onUploadAudioToTrack={handleUploadAudioToTrack}
              onImportInstrumental={handleImportInstrumental}
              isProSubscriber={isProSubscriber}
              onUpdateClip={handleUpdateClip}
              onReverseAudioClip={handleReverseAudioClip}
              onWarpAudioClip={handleWarpAudioClip}
              onStretchAudioClip={handleStretchAudioClip}
              onTranscribeClipToMidi={handleTranscribeClipToMidi}
              onSplitClipAtPlayhead={handleSplitClipAtPlayhead}
              onDuplicateClip={handleDuplicateClip}
              onCopyClip={(c) => {
                setCopiedClip(c);
                notify(`Copied clip "${c.name}"`);
              }}
              onPasteClip={handlePasteClip}
              onDeleteClip={handleDeleteClip}
              onUpdateLoopRange={(startBeat, endBeat) =>
                commitProject((prev) => ({ ...prev, loopStartBeat: startBeat, loopEndBeat: endBeat }))
              }
              onAddTempoPoint={(beat, bpm) =>
                commitProject((prev) => ({
                  ...prev,
                  tempoAutomation: [
                    ...prev.tempoAutomation.filter((tp) => tp.beat !== beat),
                    { id: `tp-${Date.now()}`, beat, bpm },
                  ].sort((a, b) => a.beat - b.beat),
                }))
              }
              onRemoveTempoPoint={(id) =>
                commitProject((prev) => ({
                  ...prev,
                  tempoAutomation: prev.tempoAutomation.filter((tp) => tp.id !== id),
                }))
              }
            />

            {/* Bottom Dock Switcher */}
            <div className="flex items-center justify-between border-b border-[#252832] bg-[#181a21] px-3 py-1 text-xs">
              <div className="flex flex-wrap items-center gap-1">
                <button
                  onClick={() => setShowLoopBrowser((v) => !v)}
                  className={`flex items-center gap-1.5 rounded border px-2.5 py-1 text-[11px] font-medium transition ${
                    showLoopBrowser
                      ? 'border-[#ff922b]/50 bg-[#2a2f3b] text-[#ff922b]'
                      : 'border-[#282c37] bg-[#121419] text-zinc-300 hover:text-white'
                  }`}
                >
                  <Library className="h-3 w-3" />
                  <span>Sounds</span>
                </button>
                <div className="flex flex-wrap items-center gap-0.5 rounded border border-[#252832] bg-[#101217] p-0.5">
                  {[
                    { id: 'sequencer', label: 'Channel Rack', icon: Grid },
                    { id: 'piano', label: 'Piano Roll', icon: Piano },
                    { id: 'instruments', label: 'Instrument', icon: Music },
                    { id: 'chopper', label: 'Sampler', icon: Scissors },
                    { id: 'fx', label: 'FX & Vocals', icon: Sparkles },
                    { id: 'mixer', label: 'Mixer', icon: Disc },
                  ].map((d) => {
                    const Icon = d.icon;
                    const active = dockTab === d.id;
                    return (
                      <button
                        key={d.id}
                        onClick={() => setDockTab(d.id as DockTab)}
                        className={`flex items-center gap-1.5 rounded px-2.5 py-1 text-[11px] font-medium transition ${
                          active
                            ? 'bg-[#2b303d] text-white shadow-sm'
                            : 'text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        <Icon className="h-3 w-3 opacity-80" />
                        <span>{d.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
              <span className="hidden md:inline text-[10px] text-zinc-500">
                <kbd className="rounded border border-[#282c37] bg-[#121419] px-1.5 py-0.5 text-zinc-300">Space</kbd> Play ·{' '}
                <kbd className="rounded border border-[#282c37] bg-[#121419] px-1.5 py-0.5 text-zinc-300">Ctrl+Z</kbd> Undo
              </span>
            </div>

            {/* Bottom Dock View */}
            <div className="flex-1 overflow-hidden">
              {dockTab === 'sequencer' && (
                <BeatSequencerView
                  project={project}
                  currentStep16={currentStep16}
                  isPlaying={isPlaying}
                  onSelectActivePattern={(patId) =>
                    commitProject((prev) => ({ ...prev, activePatternId: patId }))
                  }
                  onUpdatePattern={(patternId, patch) =>
                    commitProject((prev) => ({
                      ...prev,
                      patterns: prev.patterns.map((p) => (p.id === patternId ? { ...p, ...patch } : p)),
                    }))
                  }
                  onCreatePattern={() => {
                    const nextChar = String.fromCharCode(65 + project.patterns.length);
                    const newPat: BeatPattern = {
                      id: `pat-${Date.now()}`,
                      name: `Pattern ${nextChar} (Custom)`,
                      kitId: 'trap',
                      stepResolution: 16,
                      lanes: [
                        createLane(`l-k-${Date.now()}`, 'Kick', 'kick', [0, 8]),
                        createLane(`l-s-${Date.now()}`, 'Snare', 'snare', [4, 12]),
                        createLane(`l-h-${Date.now()}`, 'Closed Hat', 'hihat_closed', [0, 2, 4, 6, 8, 10, 12, 14]),
                      ],
                    };
                    commitProject((prev) => ({
                      ...prev,
                      patterns: [...prev.patterns, newPat],
                      activePatternId: newPat.id,
                    }));
                  }}
                  onUpdatePatternChain={(chain) =>
                    commitProject((prev) => ({ ...prev, patternChain: chain }))
                  }
                  onApplyChainToTimeline={() => {
                    const drumTrack =
                      project.tracks.find((t) => t.instrument === 'drums') ?? project.tracks[0];
                    let cursor = 0;
                    const newClips: Clip[] = project.patternChain.map((patId, idx) => {
                      const pat = project.patterns.find((p) => p.id === patId) ?? project.patterns[0];
                      const dur = pat.stepResolution === 32 ? 8 : 4;
                      const c: Clip = {
                        id: `clip-chain-${Date.now()}-${idx}`,
                        trackId: drumTrack.id,
                        name: pat.name.split(' ').slice(0, 2).join(' '),
                        startBeat: cursor,
                        durationBeats: dur,
                        color: drumTrack.color,
                        kind: 'pattern',
                        patternId: pat.id,
                        fadeInBeats: 0,
                        fadeOutBeats: 0,
                      };
                      cursor += dur;
                      return c;
                    });
                    commitProject((prev) => ({
                      ...prev,
                      tracks: prev.tracks.map((t) =>
                        t.id === drumTrack.id ? { ...t, clips: newClips } : t
                      ),
                    }));
                    notify('Synced Pattern Chain onto Drum Track timeline!');
                  }}
                  onUpdate808Params={(params: Bass808Params) => {
                    const target808 = project.tracks.find((t) => t.instrument === '808') ?? selectedTrack;
                    handleUpdateTrack(target808.id, { bass808Params: params });
                  }}
                />
              )}

              {dockTab === 'piano' && (
                <PianoRollView
                  project={project}
                  selectedTrack={selectedTrack}
                  selectedClip={selectedClip}
                  onUpdateClip={handleUpdateClip}
                  onUpdateProject={(patch) => commitProject((prev) => ({ ...prev, ...patch }))}
                  onCreateMidiClipOnTrack={handleAddMidiClip}
                />
              )}

              {dockTab === 'instruments' && (
                <InstrumentRackView
                  selectedTrack={selectedTrack}
                  onUpdateTrack={handleUpdateTrack}
                  onLoadSampleForTrack={handleLoadSampleForTrack}
                  onLiveNotePlay={handleLiveNotePlay}
                />
              )}

              {dockTab === 'fx' && (
                <FxVocalRackView
                  project={project}
                  brandName={brandName}
                  selectedTrack={selectedTrack}
                  isProSubscriber={isProSubscriber}
                  ownedChainIds={ownedChainIds}
                  onToggleProSubscription={() => setCheckoutTarget({ kind: 'pro' })}
                  onBuyProChain={(chain: ExclusiveProChain) =>
                    setCheckoutTarget({ kind: 'chain', chain })
                  }
                  onGenerateVocalHarmonies={handleGenerateVocalHarmonies}
                  onApplyAutoTuneToTrack={handleApplyAutoTuneToTrack}
                  onBypassAutoTuneOnTrack={handleBypassAutoTuneOnTrack}
                  onUpdateTrack={handleUpdateTrack}
                  onUpdateProject={(patch) => commitProject((prev) => ({ ...prev, ...patch }))}
                  onNotify={notify}
                />
              )}

              {dockTab === 'chopper' && (
                <SampleChopperView
                  project={project}
                  onInsertChoppedTrack={(newTrack) => {
                    const cap = isProSubscriber ? 128 : 32;
                    commitProject((prev) => ({
                      ...prev,
                      tracks: [...prev.tracks, newTrack].slice(0, cap),
                    }));
                    setSelectedTrackId(newTrack.id);
                    if (newTrack.clips[0]) setSelectedClipId(newTrack.clips[0].id);
                  }}
                  onNotify={notify}
                />
              )}

              {dockTab === 'mixer' && (
                <MixerView
                  project={project}
                  selectedTrackId={selectedTrack.id}
                  masterLevel={masterLevel}
                  isPlaying={isPlaying}
                  midiLearnTarget={midiLearnTarget}
                  onArmMidiLearn={(trackId, param) => {
                    setMidiLearnTarget((cur) =>
                      cur?.trackId === trackId && cur?.param === param ? null : { trackId, param }
                    );
                    notify(`MIDI Learn armed for ${param.toUpperCase()} — move a knob on your USB MIDI controller!`);
                  }}
                  onSelectTrack={(id) => setSelectedTrackId(id)}
                  onOpenFxRack={(id) => {
                    setSelectedTrackId(id);
                    setDockTab('fx');
                  }}
                  onExportStem={handleExportStem}
                  onUpdateTrack={handleUpdateTrack}
                  onUpdateProject={(patch) => commitProject((prev) => ({ ...prev, ...patch }))}
                />
              )}
            </div>
            </div>
          </div>
        )}

        {mainTab === 'session' && (
          <SessionLauncherView
            project={project}
            isPlaying={isPlaying}
            onJumpToBeat={(beat) => setPlayheadBeat(beat)}
            onTogglePlay={togglePlay}
            onUpdateTrack={handleUpdateTrack}
            onNotify={notify}
          />
        )}

        {mainTab === 'ai_producer' && (
          <AiProducerView
            project={project}
            isProSubscriber={isProSubscriber}
            isPlaying={isPlaying}
            isRecording={isRecording}
            onToggleProSubscription={() => setCheckoutTarget({ kind: 'pro' })}
            onTogglePlay={togglePlay}
            onRecordVocalBooth={recordVocalBooth}
            onApplyAiProduction={(tracks, pattern, bpm, globalKey, masterPreset, summary) => {
              commitProject((prev) => ({
                ...prev,
                bpm,
                globalKey: globalKey as StudioProject['globalKey'],
                patterns: [pattern, ...prev.patterns],
                activePatternId: pattern.id,
                tracks,
                masterFx: { ...MASTERING_PRESETS[masterPreset].params },
              }));
              setSelectedTrackId(tracks[0]?.id ?? '');
              setSelectedClipId(tracks[1]?.clips[0]?.id ?? null);
              notify(summary);
            }}
            onAutoMixExistingProject={(directionNote) => {
              const lower = directionNote.toLowerCase();
              const isDarkClub = lower.includes('trap') || lower.includes('808') || lower.includes('club') || lower.includes('drill') || lower.includes('loud');
              const isWarmRnb = lower.includes('r&b') || lower.includes('warm') || lower.includes('soul') || lower.includes('lofi');
              const heavyBass = lower.includes('heavy bass') || lower.includes('more bass') || lower.includes('tight 808');
              const airyReverb = lower.includes('reverb') || lower.includes('airy') || lower.includes('space') || lower.includes('wet');
              const hardTune = lower.includes('hard') || lower.includes('autotune') || lower.includes('auto-tune');

              commitProject((prev) => ({
                ...prev,
                tracks: prev.tracks.map((t) => {
                  const baseFx = t.fx ?? { ...DEFAULT_TRACK_FX };
                  if (
                    t.type === 'audio' ||
                    t.name.toLowerCase().includes('vox') ||
                    t.name.toLowerCase().includes('vocal')
                  ) {
                    return {
                      ...t,
                      fx: {
                        ...baseFx,
                        hpfHz: 95,
                        eqLowDb: -2.5,
                        eqMidDb: 2.5,
                        eqHighDb: 4.5,
                        compThreshold: -20,
                        compRatio: 4.5,
                        deEsser: 55,
                        vocalDoubler: 35,
                        reverbMix: airyReverb ? 0.36 : isWarmRnb ? 0.28 : 0.2,
                        retuneSpeedMs: hardTune || isDarkClub ? 4 : 24,
                        autoTuneStrength: hardTune ? 92 : 70,
                        autoTuneEnabled: true,
                      },
                    };
                  }
                  if (t.instrument === '808' || t.instrument === 'bass') {
                    return {
                      ...t,
                      fx: {
                        ...baseFx,
                        hpfHz: 28,
                        eqLowDb: heavyBass || isDarkClub ? 4.5 : 2,
                        sidechainDuck: isDarkClub ? 55 : 40,
                      },
                    };
                  }
                  return {
                    ...t,
                    fx: {
                      ...baseFx,
                      hpfHz: t.instrument === 'drums' ? 24 : 110,
                      reverbMix: airyReverb && t.instrument !== 'drums' ? 0.34 : baseFx.reverbMix,
                      sidechainDuck: t.instrument === 'drums' ? 0 : 25,
                    },
                  };
                }),
                masterFx: isDarkClub
                  ? { ...MASTERING_PRESETS.club_punch.params }
                  : isWarmRnb
                  ? { ...MASTERING_PRESETS.warm_tape.params }
                  : { ...MASTERING_PRESETS.streaming.params },
              }));
              notify('AI Producer auto-mixed all tracks & applied master bus curve!');
            }}
            onOpenFullDaw={() => setMainTab('studio')}
            onNotify={notify}
          />
        )}

        {mainTab === 'loops' && (
          <LoopLibraryView
            projectBpm={project.bpm}
            onAddLoopToProject={handleAddLoopToProject}
          />
        )}

        {mainTab === 'academy' && (
          <AcademyView
            onJumpToStudioTool={(target) => {
              if (target === 'sequencer' || target === 'piano' || target === 'fx') {
                setMainTab('studio');
                setDockTab(target);
              } else if (target === 'ai_producer') {
                setMainTab('ai_producer');
              } else if (target === 'social') {
                setMainTab('collab');
              } else if (target === 'distribute') {
                setMainTab('distribute');
              }
            }}
          />
        )}

        {mainTab === 'ai' && (
          <AiToolsView
            project={project}
            onInsertGeneratedBeat={(newTracks, newPattern, bpm) => {
              const cap = isProSubscriber ? 128 : 32;
              commitProject((prev) => ({
                ...prev,
                bpm,
                patterns: [...prev.patterns, newPattern],
                activePatternId: newPattern.id,
                tracks: [...prev.tracks, ...newTracks].slice(0, cap),
              }));
              setMainTab('studio');
              setSelectedTrackId(newTracks[0].id);
            }}
            onInsertStemTracks={(stemTracks) => {
              const cap = isProSubscriber ? 128 : 32;
              commitProject((prev) => ({
                ...prev,
                tracks: [...prev.tracks, ...stemTracks].slice(0, cap),
              }));
              setMainTab('studio');
              setSelectedTrackId(stemTracks[0].id);
            }}
            onApplyAiMaster={() => {
              commitProject((prev) => ({
                ...prev,
                masterFx: { ...MASTERING_PRESETS.streaming.params },
              }));
              notify('AI Master applied (-14 LUFS Streaming Curve)!');
            }}
            onNotify={notify}
          />
        )}

        {mainTab === 'collab' && (
          <SocialMusicHubView
            project={project}
            brandName={brandName}
            playheadBeat={playheadBeat}
            onAddComment={(comment: TrackComment) =>
              commitProject((prev) => ({
                ...prev,
                comments: [comment, ...(prev.comments ?? [])],
              }))
            }
            onForkBeatToStudio={(loop) => {
              handleAddLoopToProject(loop);
              setMainTab('studio');
            }}
            onLoadCloudProject={(loaded) => {
              skipWsSyncRef.current = true;
              commitProject(() => loaded);
              skipWsSyncRef.current = false;
              setSelectedTrackId(loaded.tracks[0]?.id ?? '');
              setMainTab('studio');
            }}
            onSocketChange={(sock) => {
              collabSocketRef.current = sock;
            }}
            onNotify={notify}
          />
        )}

        {(mainTab === 'distribute' || mainTab === 'blueprint') && (
          <EcosystemHubView
            mode={mainTab}
            brandName={brandName}
            project={project}
            playheadBeat={playheadBeat}
            onAddComment={(comment: TrackComment) =>
              commitProject((prev) => ({
                ...prev,
                comments: [comment, ...(prev.comments ?? [])],
              }))
            }
            onForkBeatToStudio={(loop) => {
              handleAddLoopToProject(loop);
              setMainTab('studio');
            }}
            onLoadCloudProject={(loaded) => {
              commitProject(() => loaded);
              setSelectedTrackId(loaded.tracks[0]?.id ?? '');
              setMainTab('studio');
            }}
            onExportWav={handleExportWav}
            onNotify={notify}
          />
        )}
        </Suspense>
      </main>

      <Suspense fallback={null}>
        {showTemplatesModal && (
          <TemplatesModal
            project={project}
            onClose={() => setShowTemplatesModal(false)}
            onLoadProject={(loaded) => {
              setProject(loaded);
              setUndoStack([]);
              setRedoStack([]);
              setSelectedTrackId(loaded.tracks[0]?.id ?? '');
              setSelectedClipId(loaded.tracks[0]?.clips[0]?.id ?? null);
              stopTransport();
            }}
            onNotify={notify}
          />
        )}

        {checkoutTarget && (
          <ProCheckoutModal
            target={checkoutTarget}
            isProSubscriber={isProSubscriber}
            onClose={() => setCheckoutTarget(null)}
            onCompleteProPurchase={(billingCycle) => {
              setIsProSubscriber(true);
              notify(
                `ProdBooth Pro Pass (${billingCycle === 'annual' ? '$79.99/yr' : '$9.99/mo'}) Activated — 128 Tracks, Unlimited AI Producer & All Pro Chains Unlocked!`
              );
            }}
            onCancelProSubscription={() => {
              setIsProSubscriber(false);
              notify('Switched back to Free Tier (32 tracks + core studio FX).');
            }}
            onCompleteChainPurchase={(chain) => {
              setOwnedChainIds((prev) => (prev.includes(chain.id) ? prev : [...prev, chain.id]));
              handleUpdateTrack(selectedTrack.id, {
                fx: { ...(selectedTrack.fx ?? {}), ...chain.fxPatch } as Track['fx'],
              });
              notify(`Purchased & applied "${chain.name}" ($${chain.priceUsd})!`);
            }}
            onNotify={notify}
          />
        )}
      </Suspense>
    </div>
  );
}

export default App;
