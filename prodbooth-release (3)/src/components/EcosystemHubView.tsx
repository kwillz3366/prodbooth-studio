import React, { useEffect, useRef, useState } from 'react';
import {
  Award,
  CheckCircle2,
  Cloud,
  CloudUpload,
  Coins,
  Copy,
  Download,
  GitFork,
  Globe,
  Heart,
  Layers,
  LogIn,
  MessageSquare,
  Play,
  Rocket,
  Send,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  Users,
  Wifi,
} from 'lucide-react';
import { audioEngine } from '../audio/audioEngine';
import {
  CloudProjectSummary,
  CloudUser,
  CollabChatMessage,
  CollabPeer,
  CollabRoomSocket,
  fetchCurrentUser,
  listCloudProjects,
  loadCloudProjectAndAudio,
  loginCloudAccount,
  registerCloudAccount,
  saveProjectToCloud,
  setAuthToken,
} from '../audio/cloudCollabClient';
import { DEFAULT_808_PARAMS, DEFAULT_SYNTH_PARAMS } from '../data/presets';
import { LoopItem, StudioProject, TrackComment } from '../types/studio';

interface EcosystemHubViewProps {
  mode: 'collab' | 'distribute' | 'blueprint';
  brandName: string;
  project: StudioProject;
  playheadBeat: number;
  onAddComment: (comment: TrackComment) => void;
  onForkBeatToStudio: (loop: LoopItem) => void;
  onLoadCloudProject?: (project: StudioProject) => void;
  onExportWav: () => void;
  onNotify: (msg: string) => void;
}

const SOCIAL_FEED: {
  id: string;
  creator: string;
  handle: string;
  title: string;
  genre: string;
  bpm: number;
  likes: number;
  challenge: string;
  loop: LoopItem;
}[] = [
  {
    id: 'post-1',
    creator: 'Kairo Beats',
    handle: '@kairo_atl',
    title: 'Midnight Metro Bounce (Open Verse)',
    genre: 'Trap',
    bpm: 140,
    likes: 1284,
    challenge: 'Open Verse Challenge',
    loop: {
      id: 'feed-trap-1',
      title: 'Kairo Metro Bounce',
      genre: 'Trap',
      category: 'Drums',
      bpm: 140,
      musicalKey: 'C Min',
      bars: 2,
      instrument: 'drums',
      kitId: 'trap',
      drumSteps: [
        { voice: 'kick', steps: [0, 3, 6, 10, 14] },
        { voice: 'snare', steps: [4, 12] },
        { voice: 'hihat_closed', steps: [0, 1, 2, 4, 6, 7, 8, 9, 10, 12, 13, 14, 15] },
      ],
      tags: ['open-verse', 'trap'],
    },
  },
  {
    id: 'post-2',
    creator: 'Tolu Sounds',
    handle: '@tolulagos',
    title: 'Lagos Golden Hour Pocket',
    genre: 'Afrobeats',
    bpm: 108,
    likes: 942,
    challenge: 'Weekly Beat Battle',
    loop: {
      id: 'feed-afro-1',
      title: 'Tolu Lagos Pocket',
      genre: 'Afrobeats',
      category: 'Drums',
      bpm: 108,
      musicalKey: 'F Min',
      bars: 2,
      instrument: 'drums',
      kitId: 'afrobeats',
      drumSteps: [
        { voice: 'kick', steps: [0, 3, 6, 8, 11, 14] },
        { voice: 'perc', steps: [2, 5, 7, 10, 13, 15] },
        { voice: 'clap', steps: [4, 12] },
      ],
      tags: ['afrobeats', 'groove'],
    },
  },
  {
    id: 'post-3',
    creator: 'Nora Tape',
    handle: '@norachill',
    title: 'Rainy Coffee Rhodes Sketch',
    genre: 'Lo-Fi',
    bpm: 84,
    likes: 731,
    challenge: 'Lo-Fi Study Quest',
    loop: {
      id: 'feed-lofi-1',
      title: 'Nora Rainy Rhodes',
      genre: 'Lo-Fi',
      category: 'Lo-Fi',
      bpm: 84,
      musicalKey: 'C Min',
      bars: 4,
      instrument: 'lofi',
      notes: [
        { pitch: 60, startBeat: 0, durationBeats: 3.5, velocity: 80 },
        { pitch: 63, startBeat: 0, durationBeats: 3.5, velocity: 76 },
        { pitch: 67, startBeat: 0, durationBeats: 3.5, velocity: 78 },
        { pitch: 70, startBeat: 0, durationBeats: 3.5, velocity: 72 },
        { pitch: 58, startBeat: 4, durationBeats: 3.5, velocity: 78 },
        { pitch: 62, startBeat: 4, durationBeats: 3.5, velocity: 74 },
        { pitch: 65, startBeat: 4, durationBeats: 3.5, velocity: 76 },
      ],
      tags: ['lofi', 'chords'],
    },
  },
];

export const EcosystemHubView: React.FC<EcosystemHubViewProps> = ({
  mode,
  brandName,
  project,
  playheadBeat,
  onAddComment,
  onForkBeatToStudio,
  onLoadCloudProject,
  onExportWav,
  onNotify,
}) => {
  const [commentText, setCommentText] = useState('');
  const [likedPosts, setLikedPosts] = useState<string[]>([]);
  const [cloudUser, setCloudUser] = useState<CloudUser | null>(null);
  const [authEmail, setAuthEmail] = useState('');
  const [authPass, setAuthPass] = useState('');
  const [authName, setAuthName] = useState('');
  const [authMode, setAuthMode] = useState<'login' | 'register'>('register');
  const [cloudProjects, setCloudProjects] = useState<CloudProjectSummary[]>([]);
  const [isSavingCloud, setIsSavingCloud] = useState(false);
  const [wsConnected, setWsConnected] = useState(false);
  const [roomPeers, setRoomPeers] = useState<CollabPeer[]>([]);
  const [roomChat, setRoomChat] = useState<CollabChatMessage[]>([]);
  const [chatDraft, setChatDraft] = useState('');
  const socketRef = useRef<CollabRoomSocket | null>(null);

  useEffect(() => {
    void fetchCurrentUser().then((res) => {
      if (res?.user) setCloudUser(res.user);
    });
    void listCloudProjects().then(setCloudProjects);
    return () => {
      socketRef.current?.disconnect();
    };
  }, []);

  const handleToggleCollabRoom = () => {
    if (wsConnected) {
      socketRef.current?.disconnect();
      setWsConnected(false);
      setRoomPeers([]);
      onNotify('Disconnected from live multiplayer room.');
      return;
    }
    if (!socketRef.current) socketRef.current = new CollabRoomSocket();
    socketRef.current.connect(project.id, cloudUser?.name || 'Producer', {
      onStatusChange: (ok) => setWsConnected(ok),
      onPresence: (peers) => setRoomPeers(peers),
      onChat: (msg) => setRoomChat((prev) => [...prev.slice(-30), msg]),
      onProjectSync: (incoming, sender) => {
        if (onLoadCloudProject) {
          onLoadCloudProject(incoming);
          onNotify(`Live synced project update from ${sender}!`);
        }
      },
    });
    onNotify(`Joined live WebSocket room "${project.id}"!`);
  };

  const handleCloudAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res =
        authMode === 'register'
          ? await registerCloudAccount(authEmail, authPass, authName)
          : await loginCloudAccount(authEmail, authPass);
      setCloudUser(res.user);
      setAuthPass('');
      onNotify(`Signed in to ProdBooth Cloud as ${res.user.name}!`);
      setCloudProjects(await listCloudProjects());
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Cloud auth failed');
    }
  };

  const handleSaveToCloud = async () => {
    setIsSavingCloud(true);
    try {
      const res = await saveProjectToCloud(
        project,
        audioEngine.audioBuffers,
        project.id,
        cloudUser?.name || 'Guest Producer'
      );
      if (wsConnected) socketRef.current?.sendProjectSync(project);
      setCloudProjects(await listCloudProjects());
      onNotify(
        `Saved "${project.name}" + ${res.uploadedBuffers} audio buffer(s) to ProdBooth Cloud!`
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Cloud save failed');
    } finally {
      setIsSavingCloud(false);
    }
  };

  const handleOpenCloudProject = async (cloudId: string) => {
    try {
      const ctx = audioEngine.ensureContext();
      const loaded = await loadCloudProjectAndAudio(cloudId, ctx, audioEngine.audioBuffers);
      if (onLoadCloudProject) onLoadCloudProject(loaded);
      onNotify(`Loaded "${loaded.name}" from ProdBooth Cloud!`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to load cloud project');
    }
  };
  const [releaseTitle, setReleaseTitle] = useState(project.name.replace(' (Demo)', ''));
  const [artistName, setArtistName] = useState('Independent Creator');
  const [genre, setGenre] = useState('Hip-Hop / Trap');
  const [selectedDsps, setSelectedDsps] = useState<string[]>([
    'Spotify',
    'Apple Music',
    'TikTok',
    'YouTube Music',
    'Instagram Reels',
    'Amazon Music',
  ]);
  const [splitProducer, setSplitProducer] = useState(50);
  const [splitVocalist, setSplitVocalist] = useState(50);
  const [mp3LeasePrice, setMp3LeasePrice] = useState(29);
  const [wavLeasePrice, setWavLeasePrice] = useState(49);
  const [exclusivePrice, setExclusivePrice] = useState(499);
  const [releaseSubmitted, setReleaseSubmitted] = useState(false);

  const previewFeedLoop = (loop: LoopItem) => {
    const ctx = audioEngine.ensureContext();
    const dest = audioEngine.getDestination();
    const secPerBeat = 60 / loop.bpm;
    const now = ctx.currentTime + 0.04;
    if (loop.drumSteps) {
      const stepSec = secPerBeat / 4;
      for (const lane of loop.drumSteps) {
        for (const s of lane.steps) {
          audioEngine.playDrumHit(ctx, dest, loop.kitId ?? 'trap', lane.voice, now + s * stepSec, 102);
        }
      }
    } else if (loop.notes) {
      for (const n of loop.notes) {
        audioEngine.playInstrumentNote(
          ctx,
          dest,
          loop.instrument,
          n.pitch,
          n.velocity,
          now + n.startBeat * secPerBeat,
          n.durationBeats * secPerBeat,
          DEFAULT_SYNTH_PARAMS,
          DEFAULT_808_PARAMS
        );
      }
    }
  };

  if (mode === 'collab') {
    const comments = project.comments ?? [];
    const questChecks = [
      { label: 'At least 4 active tracks in arrangement', ok: project.tracks.length >= 4 },
      { label: 'Scale Lock enabled for in-key melodies', ok: project.scaleLock },
      { label: 'Pattern Chain arranged (2+ sections)', ok: project.patternChain.length >= 2 },
      { label: 'Master Bus EQ / Limiter configured', ok: Boolean(project.masterFx) },
    ];

    return (
      <div className="grid h-full grid-cols-1 gap-4 overflow-auto bg-[#0b0d12] p-4 text-xs text-slate-200 lg:grid-cols-12">
        {/* Col 1: 2I Live Collaboration & Timestamped Comments */}
        <div className="lg:col-span-4 flex flex-col gap-3 rounded-xl border border-slate-800 bg-[#121622] p-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-bold text-white">
              <Users className="h-4 w-4 text-cyan-400" /> Cloud Sync & Live Collab
            </div>
            <div className="flex items-center gap-1.5">
              <button
                onClick={handleToggleCollabRoom}
                className={`flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-semibold transition ${
                  wsConnected
                    ? 'bg-emerald-500 text-slate-950'
                    : 'border border-emerald-500/40 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
                }`}
              >
                <Wifi className="h-3 w-3" /> {wsConnected ? 'Live Room On' : 'Join Live Room'}
              </button>
              <button
                onClick={() => {
                  const url = `${window.location.origin}/?cloud=${encodeURIComponent(project.id)}`;
                  navigator.clipboard?.writeText(url);
                  onNotify('Copied cloud session & collab invite link!');
                }}
                className="flex items-center gap-1 rounded-md bg-cyan-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-cyan-500"
              >
                <Copy className="h-3 w-3" /> Invite
              </button>
            </div>
          </div>

          {/* Cloud Auth & Save/Load */}
          <div className="rounded-lg border border-slate-800 bg-[#0b0d12] p-2.5 space-y-2">
            {cloudUser ? (
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-emerald-300 font-semibold">
                  <Cloud className="inline h-3.5 w-3.5 mr-1" /> {cloudUser.name} ({cloudUser.email})
                </span>
                <button
                  onClick={() => {
                    setAuthToken(null);
                    setCloudUser(null);
                    onNotify('Signed out of ProdBooth Cloud.');
                  }}
                  className="text-slate-400 hover:text-white"
                >
                  Sign Out
                </button>
              </div>
            ) : (
              <form onSubmit={handleCloudAuth} className="space-y-1.5">
                <div className="flex items-center justify-between text-[10px] text-slate-400">
                  <span className="font-semibold text-slate-300 flex items-center gap-1">
                    <LogIn className="h-3 w-3 text-cyan-400" /> ProdBooth Cloud Account
                  </span>
                  <button
                    type="button"
                    onClick={() => setAuthMode((m) => (m === 'register' ? 'login' : 'register'))}
                    className="text-cyan-400 hover:underline"
                  >
                    {authMode === 'register' ? 'Have account? Sign in' : 'New? Create account'}
                  </button>
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {authMode === 'register' && (
                    <input
                      value={authName}
                      onChange={(e) => setAuthName(e.target.value)}
                      placeholder="Producer name"
                      className="rounded border border-slate-700 bg-[#121622] px-2 py-1 text-[10px] text-white outline-none"
                    />
                  )}
                  <input
                    type="email"
                    required
                    value={authEmail}
                    onChange={(e) => setAuthEmail(e.target.value)}
                    placeholder="Email"
                    className="rounded border border-slate-700 bg-[#121622] px-2 py-1 text-[10px] text-white outline-none"
                  />
                  <input
                    type="password"
                    required
                    value={authPass}
                    onChange={(e) => setAuthPass(e.target.value)}
                    placeholder="Password (4+)"
                    className="rounded border border-slate-700 bg-[#121622] px-2 py-1 text-[10px] text-white outline-none"
                  />
                  <button
                    type="submit"
                    className="rounded bg-cyan-600 px-2 py-1 text-[10px] font-bold text-white hover:bg-cyan-500"
                  >
                    {authMode === 'register' ? 'Sign Up' : 'Sign In'}
                  </button>
                </div>
              </form>
            )}

            <div className="flex items-center gap-1.5">
              <button
                disabled={isSavingCloud}
                onClick={() => void handleSaveToCloud()}
                className="flex flex-1 items-center justify-center gap-1.5 rounded-md bg-violet-600 py-1.5 text-[11px] font-bold text-white hover:bg-violet-500 disabled:opacity-50"
              >
                <CloudUpload className="h-3.5 w-3.5" /> {isSavingCloud ? 'Uploading Audio...' : 'Save Project + Audio to Cloud'}
              </button>
              {wsConnected && (
                <button
                  onClick={() => {
                    socketRef.current?.sendProjectSync(project);
                    onNotify('Broadcast live session state to collaborators!');
                  }}
                  className="rounded-md border border-cyan-500/40 bg-cyan-500/15 px-2.5 py-1.5 text-[10px] font-semibold text-cyan-200 hover:bg-cyan-500/25"
                >
                  Push Live
                </button>
              )}
            </div>

            {cloudProjects.length > 0 && (
              <div className="max-h-24 space-y-1 overflow-y-auto pt-1">
                {cloudProjects.slice(0, 4).map((cp) => (
                  <div key={cp.id} className="flex items-center justify-between rounded bg-[#121622] px-2 py-1 text-[10px]">
                    <span className="truncate text-slate-300">
                      {cp.name} ({cp.bpm} BPM • {cp.ownerName})
                    </span>
                    <button
                      onClick={() => void handleOpenCloudProject(cp.id)}
                      className="font-semibold text-cyan-400 hover:underline shrink-0 ml-2"
                    >
                      Load
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Live WebSocket Room Presence + Chat */}
          <div className="rounded-lg border border-slate-800 bg-[#0b0d12] p-2.5">
            <div className="flex items-center justify-between text-[11px]">
              <div className="flex items-center gap-1.5">
                <span className={`h-2 w-2 rounded-full ${wsConnected ? 'bg-emerald-400' : 'bg-slate-600'}`} />
                <span className="font-semibold text-slate-200">
                  {wsConnected ? `${roomPeers.length} Peer(s) in Room` : 'WebSocket Room Offline'}
                </span>
              </div>
              <div className="flex -space-x-1.5">
                {roomPeers.map((p) => (
                  <span
                    key={p.clientId}
                    title={p.userName}
                    style={{ backgroundColor: p.color }}
                    className="flex h-5 w-5 items-center justify-center rounded-full text-[9px] font-bold text-slate-950 ring-1 ring-[#0b0d12]"
                  >
                    {p.userName.slice(0, 2).toUpperCase()}
                  </span>
                ))}
              </div>
            </div>
            {wsConnected && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!chatDraft.trim()) return;
                  socketRef.current?.sendChat(chatDraft.trim());
                  setChatDraft('');
                }}
                className="mt-2 space-y-1.5"
              >
                {roomChat.length > 0 && (
                  <div className="max-h-20 space-y-0.5 overflow-y-auto text-[10px]">
                    {roomChat.map((m, i) => (
                      <div key={i}>
                        <span style={{ color: m.senderColor }} className="font-bold">{m.senderName}: </span>
                        <span className="text-slate-300">{m.text}</span>
                      </div>
                    ))}
                  </div>
                )}
                <div className="flex gap-1">
                  <input
                    value={chatDraft}
                    onChange={(e) => setChatDraft(e.target.value)}
                    placeholder="Live room chat..."
                    className="flex-1 rounded border border-slate-700 bg-[#121622] px-2 py-1 text-[10px] text-white outline-none"
                  />
                  <button type="submit" className="rounded bg-emerald-600 px-2 py-1 text-[10px] font-bold text-white">
                    Chat
                  </button>
                </div>
              </form>
            )}
          </div>

          <div className="flex items-center gap-1.5 font-semibold text-slate-300 mt-1">
            <MessageSquare className="h-3.5 w-3.5 text-violet-400" /> Timestamped Track Comments
          </div>

          <div className="flex-1 space-y-2 overflow-y-auto max-h-56 pr-1">
            {comments.map((c) => (
              <div key={c.id} className="rounded-lg border border-slate-800 bg-[#0b0d12] p-2.5">
                <div className="flex items-center justify-between text-[10px]">
                  <span className="font-bold text-cyan-300">{c.author}</span>
                  <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-slate-400">
                    Beat {c.beat.toFixed(1)} • {c.createdAt}
                  </span>
                </div>
                <p className="mt-1 text-slate-200">{c.text}</p>
              </div>
            ))}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!commentText.trim()) return;
              onAddComment({
                id: `c-${Date.now()}`,
                author: 'You (Producer)',
                beat: Number(playheadBeat.toFixed(1)),
                text: commentText.trim(),
                createdAt: 'just now',
              });
              setCommentText('');
            }}
            className="flex gap-1.5"
          >
            <input
              value={commentText}
              onChange={(e) => setCommentText(e.target.value)}
              placeholder={`Comment at Beat ${playheadBeat.toFixed(1)}...`}
              className="flex-1 rounded-lg border border-slate-700 bg-[#0b0d12] px-2.5 py-1.5 text-xs text-white outline-none focus:border-violet-500"
            />
            <button
              type="submit"
              className="rounded-lg bg-violet-600 px-3 py-1.5 font-semibold text-white hover:bg-violet-500"
            >
              <Send className="h-3.5 w-3.5" />
            </button>
          </form>
        </div>

        {/* Col 2: 2J Social Feed & 1-Click Fork Beat */}
        <div className="lg:col-span-5 flex flex-col gap-3 rounded-xl border border-slate-800 bg-[#121622] p-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-bold text-white">
              <Sparkles className="h-4 w-4 text-violet-400" /> Social Discovery & Forking (2J)
            </div>
            <span className="text-[11px] text-slate-400">1-Click Fork → Studio</span>
          </div>

          <div className="space-y-2.5 overflow-y-auto">
            {SOCIAL_FEED.map((post) => {
              const liked = likedPosts.includes(post.id);
              return (
                <div key={post.id} className="rounded-xl border border-slate-800 bg-[#0b0d12] p-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-1.5">
                        <span className="font-bold text-white">{post.creator}</span>
                        <span className="text-slate-500">{post.handle}</span>
                        <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">
                          {post.challenge}
                        </span>
                      </div>
                      <div className="mt-0.5 text-sm font-semibold text-cyan-200">{post.title}</div>
                      <div className="text-[11px] text-slate-400">
                        {post.genre} • {post.bpm} BPM • {post.loop.musicalKey}
                      </div>
                    </div>
                  </div>

                  <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 pt-2.5">
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => previewFeedLoop(post.loop)}
                        className="flex items-center gap-1 rounded-md bg-slate-800 px-2.5 py-1 font-semibold text-slate-200 hover:bg-slate-700"
                      >
                        <Play className="h-3 w-3 fill-current text-emerald-400" /> Preview
                      </button>
                      <button
                        onClick={() =>
                          setLikedPosts((prev) =>
                            prev.includes(post.id) ? prev.filter((x) => x !== post.id) : [...prev, post.id]
                          )
                        }
                        className={`flex items-center gap-1 rounded-md px-2 py-1 ${
                          liked ? 'bg-pink-500/20 text-pink-300' : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        <Heart className={`h-3.5 w-3.5 ${liked ? 'fill-current' : ''}`} />
                        {post.likes + (liked ? 1 : 0)}
                      </button>
                    </div>

                    <button
                      onClick={() => onForkBeatToStudio(post.loop)}
                      className="flex items-center gap-1 rounded-md bg-violet-600 px-3 py-1 font-semibold text-white hover:bg-violet-500"
                    >
                      <GitFork className="h-3.5 w-3.5" /> Fork Beat into Studio
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Col 3: 2N Learning & Beat Challenges */}
        <div className="lg:col-span-3 flex flex-col gap-3 rounded-xl border border-slate-800 bg-[#121622] p-4">
          <div className="flex items-center gap-2 text-sm font-bold text-white">
            <Award className="h-4 w-4 text-amber-400" /> Learning & Quests (2N)
          </div>
          <p className="text-slate-400">
            Live studio checklist — complete these production milestones right in your active project:
          </p>
          <div className="space-y-2">
            {questChecks.map((q) => (
              <div
                key={q.label}
                className={`flex items-center gap-2 rounded-lg border p-2.5 ${
                  q.ok
                    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
                    : 'border-slate-800 bg-[#0b0d12] text-slate-400'
                }`}
              >
                <CheckCircle2 className={`h-4 w-4 shrink-0 ${q.ok ? 'text-emerald-400' : 'text-slate-600'}`} />
                <span>{q.label}</span>
              </div>
            ))}
          </div>

          <div className="mt-auto rounded-lg border border-amber-500/30 bg-amber-500/10 p-3">
            <div className="font-bold text-amber-300">Weekly Beat Cypher</div>
            <p className="mt-1 text-[11px] text-amber-100/80">
              Theme: "{project.globalKey} {project.globalScale} Pocket" • Export your Master WAV & share on the feed to enter!
            </p>
          </div>
        </div>
      </div>
    );
  }

  if (mode === 'distribute') {
    const toggleDsp = (dsp: string) => {
      setSelectedDsps((prev) =>
        prev.includes(dsp) ? prev.filter((d) => d !== dsp) : [...prev, dsp]
      );
    };

    return (
      <div className="grid h-full grid-cols-1 gap-4 overflow-auto bg-[#0b0d12] p-4 text-xs text-slate-200 lg:grid-cols-12">
        {/* Left 7 Cols: 2K Free Distribution Wizard */}
        <div className="lg:col-span-7 flex flex-col gap-3 rounded-xl border border-slate-800 bg-[#121622] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-2 text-sm font-bold text-white">
                <Globe className="h-4 w-4 text-emerald-400" /> $0/Year Global Distribution (2K)
              </div>
              <p className="text-slate-400">
                Publish to 150+ DSPs with zero DistroKid/TuneCore annual fees. Never gets taken down if you pause Pro.
              </p>
            </div>
            <button
              onClick={onExportWav}
              className="rounded-lg border border-cyan-500/40 bg-cyan-500/15 px-3 py-1.5 font-semibold text-cyan-200 hover:bg-cyan-500/25"
            >
              Download Master WAV
            </button>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="text-[11px] font-semibold text-slate-300">Release Title</label>
              <input
                value={releaseTitle}
                onChange={(e) => setReleaseTitle(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-700 bg-[#0b0d12] px-3 py-2 text-white outline-none"
              />
            </div>
            <div>
              <label className="text-[11px] font-semibold text-slate-300">Primary Artist</label>
              <input
                value={artistName}
                onChange={(e) => setArtistName(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-700 bg-[#0b0d12] px-3 py-2 text-white outline-none"
              />
            </div>
            <div>
              <label className="text-[11px] font-semibold text-slate-300">Primary Genre</label>
              <input
                value={genre}
                onChange={(e) => setGenre(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-700 bg-[#0b0d12] px-3 py-2 text-white outline-none"
              />
            </div>
            <div>
              <label className="text-[11px] font-semibold text-slate-300">Auto-Assigned ISRC / UPC</label>
              <div className="mt-1 rounded-lg border border-slate-800 bg-[#0b0d12] px-3 py-2 font-mono text-emerald-300">
                ISRC: US-FT2-26-00419 • FREE
              </div>
            </div>
          </div>

          <div>
            <div className="mb-1.5 text-[11px] font-semibold text-slate-300">Target Streaming Platforms ($0 Fee)</div>
            <div className="flex flex-wrap gap-1.5">
              {['Spotify', 'Apple Music', 'TikTok', 'YouTube Music', 'Instagram Reels', 'Amazon Music', 'Tidal'].map((dsp) => {
                const on = selectedDsps.includes(dsp);
                return (
                  <button
                    key={dsp}
                    onClick={() => toggleDsp(dsp)}
                    className={`rounded-lg border px-2.5 py-1.5 font-medium transition ${
                      on
                        ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-200'
                        : 'border-slate-800 bg-[#0b0d12] text-slate-500'
                    }`}
                  >
                    {on ? '✓ ' : '+ '}
                    {dsp}
                  </button>
                );
              })}
            </div>
          </div>

          <button
            onClick={() => {
              setReleaseSubmitted(true);
              onNotify(`Release "${releaseTitle}" queued for ${selectedDsps.length} DSPs ($0/yr)!`);
            }}
            className="mt-1 flex items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-emerald-600 to-cyan-600 py-2.5 font-bold text-white hover:brightness-110"
          >
            <Rocket className="h-4 w-4" /> Submit Release Package ($0.00)
          </button>

          {releaseSubmitted && (
            <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-3 text-emerald-200">
              Release Ready: <strong>{releaseTitle}</strong> by <strong>{artistName}</strong> ({project.sampleRate / 1000}kHz/{project.bitDepth}-bit Master) scheduled across {selectedDsps.join(', ')}.
            </div>
          )}
        </div>

        {/* Right 5 Cols: 2L Beat Store & Royalty Split Sheet */}
        <div className="lg:col-span-5 flex flex-col gap-3 rounded-xl border border-slate-800 bg-[#121622] p-4">
          <div className="flex items-center gap-2 text-sm font-bold text-white">
            <Coins className="h-4 w-4 text-amber-400" /> Beat Store & Royalty Splits (2L)
          </div>

          <div className="rounded-lg border border-slate-800 bg-[#0b0d12] p-3">
            <div className="font-semibold text-slate-200 mb-2">Beat Licensing Tiers</div>
            <div className="grid grid-cols-3 gap-2">
              <label className="rounded border border-slate-800 bg-[#121622] p-2">
                <div className="text-[10px] text-slate-400">MP3 Lease</div>
                <input
                  type="number"
                  value={mp3LeasePrice}
                  onChange={(e) => setMp3LeasePrice(Number(e.target.value) || 0)}
                  className="mt-1 w-full bg-transparent text-sm font-bold text-emerald-300 outline-none"
                />
              </label>
              <label className="rounded border border-slate-800 bg-[#121622] p-2">
                <div className="text-[10px] text-slate-400">WAV + Stems</div>
                <input
                  type="number"
                  value={wavLeasePrice}
                  onChange={(e) => setWavLeasePrice(Number(e.target.value) || 0)}
                  className="mt-1 w-full bg-transparent text-sm font-bold text-cyan-300 outline-none"
                />
              </label>
              <label className="rounded border border-slate-800 bg-[#121622] p-2">
                <div className="text-[10px] text-slate-400">Exclusive</div>
                <input
                  type="number"
                  value={exclusivePrice}
                  onChange={(e) => setExclusivePrice(Number(e.target.value) || 0)}
                  className="mt-1 w-full bg-transparent text-sm font-bold text-violet-300 outline-none"
                />
              </label>
            </div>
          </div>

          <div className="rounded-lg border border-slate-800 bg-[#0b0d12] p-3 space-y-2.5">
            <div className="flex justify-between font-semibold text-slate-200">
              <span>Automated Royalty Split Sheet</span>
              <span className="text-emerald-400">Total: {splitProducer + splitVocalist}%</span>
            </div>
            <div>
              <div className="flex justify-between text-[11px] text-slate-400">
                <span>Producer ({artistName})</span>
                <span className="font-mono text-white">{splitProducer}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                value={splitProducer}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setSplitProducer(v);
                  setSplitVocalist(100 - v);
                }}
                className="daw-slider w-full"
              />
            </div>
            <div>
              <div className="flex justify-between text-[11px] text-slate-400">
                <span>Featured Vocalist / Co-Writer</span>
                <span className="font-mono text-white">{splitVocalist}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                value={splitVocalist}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setSplitVocalist(v);
                  setSplitProducer(100 - v);
                }}
                className="daw-slider w-full"
              />
            </div>
          </div>

          <div className="mt-auto rounded-lg border border-violet-500/30 bg-violet-500/10 p-3 text-[11px] text-violet-200">
            <strong>Free Tier Payout:</strong> Keep 90% of streaming royalties ($0/yr fee). Upgrade to <strong>Pro ($9.99/mo)</strong> for 100% royalties + 128 tracks.
          </div>
        </div>
      </div>
    );
  }

  // mode === 'blueprint' (Sections 3–10 Master Product Specification v2.0)
  const downloadSpec = () => {
    const content = `# FREETRACK STUDIO — MASTER PRODUCT SPECIFICATION v2.0\n\nComplete spec saved in workspace as FREETRACK_STUDIO_SPEC_v2.md.\nActive Project: ${project.name} (${project.bpm} BPM, ${project.globalKey} ${project.globalScale})`;
    const blob = new Blob([content], { type: 'text/markdown' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'FREETRACK_STUDIO_SPEC_v2.md';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="flex h-full flex-col gap-4 overflow-auto bg-[#0b0d12] p-4 text-xs text-slate-200">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-violet-500/30 bg-gradient-to-r from-[#171b2d] to-[#11141e] p-4">
        <div>
          <h2 className="text-base font-bold text-white">{brandName} — Master Product Spec v2.0 (Sections 3–10)</h2>
          <p className="mt-0.5 text-slate-400">
            Full architecture, beyond-BandLab differentiators, tech stack, 18-month roadmap, pricing tiers, and GTM strategy (also saved to <code className="text-cyan-300">FREETRACK_STUDIO_SPEC_v2.md</code>).
          </p>
        </div>
        <button
          onClick={downloadSpec}
          className="flex items-center gap-1.5 rounded-lg bg-violet-600 px-3 py-2 font-semibold text-white hover:bg-violet-500"
        >
          <Download className="h-4 w-4" /> Export Spec Summary
        </button>
      </div>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-xl border border-slate-800 bg-[#121622] p-3.5">
          <div className="flex items-center gap-1.5 font-bold text-cyan-300">
            <ShieldCheck className="h-4 w-4" /> Sec 3 — Beyond BandLab
          </div>
          <ul className="mt-2 space-y-1.5 text-slate-300 list-disc pl-4">
            <li>96kHz / 32-bit float audio engine + 100-level undo</li>
            <li>Polyrhythm sequencer + dedicated 808 designer</li>
            <li>Built-in Beat Store & automated split sheets</li>
            <li>$0/yr DSP distribution with no takedown ransom</li>
            <li>Real-time CRDT multiplayer co-editing + Forking</li>
          </ul>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#121622] p-3.5">
          <div className="flex items-center gap-1.5 font-bold text-violet-300">
            <Layers className="h-4 w-4" /> Sec 4 & 5 — Flows & Tech Stack
          </div>
          <ul className="mt-2 space-y-1.5 text-slate-300 list-disc pl-4">
            <li><strong>Web:</strong> React, TypeScript, Web Audio / AudioWorklet / WASM</li>
            <li><strong>Mobile:</strong> React Native / Flutter + C++ JUCE audio core</li>
            <li><strong>Realtime:</strong> Yjs CRDT + WebSockets + WebRTC voice</li>
            <li><strong>AI & DSP:</strong> Python GPU Demucs stems + DDEX XML delivery</li>
            <li><strong>Payouts:</strong> Stripe Connect automated split routing</li>
          </ul>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#121622] p-3.5">
          <div className="flex items-center gap-1.5 font-bold text-emerald-300">
            <TrendingUp className="h-4 w-4" /> Sec 6 & 7–8 — Timeline & Revenue
          </div>
          <ul className="mt-2 space-y-1.5 text-slate-300 list-disc pl-4">
            <li><strong>Mo 1–4:</strong> Web DAW MVP, Sequencer, Piano Roll, 13 Synths</li>
            <li><strong>Mo 5–8:</strong> iOS/Android, Auto-Tune, Live Collab, Feed</li>
            <li><strong>Mo 9–12:</strong> AI Stems, Beat Store, $0 DSP Launch</li>
            <li><strong>Mo 13–18:</strong> 50K+ loops, Sync Licensing Marketplace</li>
            <li><strong>Rev Mix:</strong> Pro Subs 45% • Beat Store 30% • Distro/Sync 15% • Boosts 10%</li>
          </ul>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#121622] p-3.5">
          <div className="flex items-center gap-1.5 font-bold text-amber-300">
            <Coins className="h-4 w-4" /> Sec 9 & 10 — Pricing & GTM
          </div>
          <ul className="mt-2 space-y-1.5 text-slate-300 list-disc pl-4">
            <li><strong>Free ($0):</strong> 32 tracks, all instruments, FX, $0 distro (90% kept)</li>
            <li><strong>Pro ($9.99/mo):</strong> 128 tracks, 100% royalties, unlimited AI stems</li>
            <li><strong>Team ($24.99/mo):</strong> 5 seats + shared stem libraries</li>
            <li><strong>GTM:</strong> TikTok Open Verse challenges, school programs, 0%-fee beat migration</li>
          </ul>
        </div>
      </div>
    </div>
  );
};
