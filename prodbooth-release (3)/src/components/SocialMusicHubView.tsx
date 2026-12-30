import React, { useEffect, useRef, useState } from 'react';
import {
  Award,
  CheckCircle2,
  Cloud,
  CloudUpload,
  Coins,
  Copy,
  ExternalLink,
  Flame,
  Gift,
  GitFork,
  Heart,
  Link2,
  LogIn,
  Megaphone,
  MessageCircle,
  Play,
  Plus,
  Send,
  ShoppingBag,
  Sparkles,
  UserCheck,
  UserPlus,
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
  fetchSingleCloudAudioBuffer,
  fetchSocialFeed,
  likeSocialFeedPost,
  listCloudProjects,
  loadCloudProjectAndAudio,
  loginCloudAccount,
  publishSocialFeedPost,
  registerCloudAccount,
  saveProjectToCloud,
  setAuthToken,
  uploadSingleCloudAudioBuffer,
} from '../audio/cloudCollabClient';
import { DEFAULT_808_PARAMS, DEFAULT_SYNTH_PARAMS, INITIAL_SOCIAL_POSTS } from '../data/presets';
import { LoopItem, SocialLinks, SocialPostItem, StudioProject, TrackComment } from '../types/studio';

interface SocialMusicHubViewProps {
  project: StudioProject;
  brandName: string;
  playheadBeat: number;
  onAddComment: (comment: TrackComment) => void;
  onForkBeatToStudio: (loop: LoopItem) => void;
  onLoadCloudProject?: (project: StudioProject) => void;
  onSocketChange?: (socket: CollabRoomSocket | null) => void;
  onNotify: (msg: string) => void;
}

const SOCIAL_STORAGE_KEY = 'droplab_social_state_v1';

const GIFTS = [
  { id: 'mic', emoji: '🎤', label: 'Mic Drop', amount: 1 },
  { id: 'fire', emoji: '🔥', label: 'Fire Beat', amount: 5 },
  { id: 'diamond', emoji: '💎', label: 'Diamond', amount: 25 },
  { id: 'crown', emoji: '👑', label: 'Platinum', amount: 100 },
];

export const SocialMusicHubView: React.FC<SocialMusicHubViewProps> = ({
  project,
  brandName,
  playheadBeat,
  onAddComment,
  onForkBeatToStudio,
  onLoadCloudProject,
  onSocketChange,
  onNotify,
}) => {
  const brandSlug = brandName.toLowerCase().replace(/[^a-z0-9]+/g, '') || 'prodbooth';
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
    void fetchSocialFeed().then((serverPosts) => {
      if (serverPosts.length === 0) return;
      const mapped: SocialPostItem[] = serverPosts.map((sp) => ({
        id: sp.id,
        creator: sp.creator,
        handle: sp.handle,
        avatarColor: sp.avatarColor ?? '#ec4899',
        verified: sp.verified ?? true,
        title: sp.title,
        caption: sp.caption ?? `Dropped live from ${brandName}!`,
        genre: sp.genre,
        bpm: sp.bpm,
        musicalKey: sp.musicalKey ?? `${sp.globalKey ?? 'C'} ${sp.globalScale ?? 'Minor'}`,
        likes: sp.likes,
        giftsValueUsd: sp.giftsValueUsd ?? 0,
        plays: sp.plays ?? 1,
        forks: sp.forks ?? 0,
        forSale: sp.forSale ?? true,
        leasePriceUsd: sp.leasePriceUsd ?? 29,
        exclusivePriceUsd: sp.exclusivePriceUsd ?? 290,
        challengeTag: sp.challengeTag ?? sp.challenge ?? 'Cloud Release',
        audioBufferId: sp.audioBufferId ?? undefined,
        socialLinks: (sp.socialLinks as unknown as SocialLinks) ?? {},
        comments: sp.comments ?? [],
        loop: (sp.loop as unknown as LoopItem) ?? INITIAL_SOCIAL_POSTS[0].loop,
      }));
      setPosts((prev) => {
        const seen = new Set(mapped.map((m) => m.id));
        return [...mapped, ...prev.filter((p) => !seen.has(p.id))];
      });
    });
    return () => {
      onSocketChange?.(null);
      socketRef.current?.disconnect();
    };
  }, []);

  const handleToggleCollabRoom = () => {
    if (wsConnected) {
      socketRef.current?.disconnect();
      onSocketChange?.(null);
      setWsConnected(false);
      setRoomPeers([]);
      onNotify('Left live WebSocket session.');
      return;
    }
    if (!socketRef.current) socketRef.current = new CollabRoomSocket();
    socketRef.current.connect(project.id, cloudUser?.name || 'Producer', {
      onStatusChange: (ok) => {
        setWsConnected(ok);
        onSocketChange?.(ok ? socketRef.current : null);
      },
      onPresence: (peers) => setRoomPeers(peers),
      onChat: (msg) => setRoomChat((prev) => [...prev.slice(-30), msg]),
      onProjectSync: (incoming, sender) => {
        if (onLoadCloudProject) {
          onLoadCloudProject(incoming);
          onNotify(`Live project update received from ${sender}!`);
        }
      },
    });
    onNotify(`Connected to live WebSocket room "${project.id}"!`);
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
      onNotify(`Saved "${project.name}" + ${res.uploadedBuffers} audio buffer(s) to ProdBooth Cloud!`);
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
      onNotify(`Loaded "${loaded.name}" + cloud audio into Studio!`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to load cloud project');
    }
  };

  const loadSocial = () => {
    try {
      const raw = localStorage.getItem(SOCIAL_STORAGE_KEY);
      if (raw) return JSON.parse(raw);
    } catch {
      // ignore
    }
    return null;
  };
  const saved = loadSocial();

  const [subView, setSubView] = useState<'feed' | 'profile' | 'collab'>('feed');
  const [posts, setPosts] = useState<SocialPostItem[]>(() => saved?.posts ?? INITIAL_SOCIAL_POSTS);
  const [likedIds, setLikedIds] = useState<string[]>(() => saved?.likedIds ?? []);
  const [followedHandles, setFollowedHandles] = useState<string[]>(() => saved?.followedHandles ?? ['@kairo_atl']);
  const [purchasedPostIds, setPurchasedPostIds] = useState<string[]>(() => saved?.purchasedPostIds ?? []);
  const [giftPickerPostId, setGiftPickerPostId] = useState<string | null>(null);
  const [commentInputs, setCommentInputs] = useState<Record<string, string>>({});
  const [creatorWalletUsd, setCreatorWalletUsd] = useState<number>(() => saved?.creatorWalletUsd ?? 248);

  // Artist Profile & Omnichannel Social Links
  const [artistName, setArtistName] = useState<string>(() => saved?.artistName ?? `You (${brandName} Artist)`);
  const [artistHandle, setArtistHandle] = useState<string>(() => saved?.artistHandle ?? '@your_studio');
  const [artistBio, setArtistBio] = useState<string>(
    () => saved?.artistBio ?? `Making beats & vocals in ${brandName}. Open for collabs, leases & sync!`
  );
  const [socialLinks, setSocialLinks] = useState<SocialLinks>(
    () =>
      saved?.socialLinks ?? {
        tiktok: 'tiktok.com/@your_studio',
        instagram: 'instagram.com/your_studio',
        youtube: 'youtube.com/@YourStudioMusic',
        spotify: 'open.spotify.com/artist/you',
        appleMusic: 'music.apple.com/artist/you',
        soundcloud: 'soundcloud.com/your_studio',
        xTwitter: 'x.com/your_studio',
        website: `${brandSlug}.studio/@your_studio`,
      }
  );

  // Publish active DAW track form
  const [shareCaption, setShareCaption] = useState(`Fresh out of ${brandName} — drop a verse or grab the lease!`);
  const [shareLeasePrice, setShareLeasePrice] = useState(29);
  const [collabCommentText, setCollabCommentText] = useState('');

  React.useEffect(() => {
    try {
      localStorage.setItem(
        SOCIAL_STORAGE_KEY,
        JSON.stringify({
          posts,
          likedIds,
          followedHandles,
          purchasedPostIds,
          creatorWalletUsd,
          artistName,
          artistHandle,
          artistBio,
          socialLinks,
        })
      );
    } catch {
      // ignore storage quota
    }
  }, [
    posts,
    likedIds,
    followedHandles,
    purchasedPostIds,
    creatorWalletUsd,
    artistName,
    artistHandle,
    artistBio,
    socialLinks,
  ]);

  const feedAudioSourceRef = useRef<AudioBufferSourceNode | null>(null);

  const previewPostAudio = async (post: SocialPostItem) => {
    const ctx = audioEngine.ensureContext();
    const dest = audioEngine.getDestination();
    const secPerBeat = 60 / post.bpm;
    const now = ctx.currentTime + 0.04;

    try {
      feedAudioSourceRef.current?.stop();
    } catch {
      // ignore
    }

    setPosts((prev) => prev.map((p) => (p.id === post.id ? { ...p, plays: p.plays + 1 } : p)));

    if (post.audioBufferId) {
      let buf = audioEngine.audioBuffers.get(post.audioBufferId) ?? null;
      if (!buf) {
        buf = await fetchSingleCloudAudioBuffer(post.audioBufferId, ctx);
        if (buf) audioEngine.audioBuffers.set(post.audioBufferId, buf);
      }
      if (buf) {
        const src = ctx.createBufferSource();
        src.buffer = buf;
        src.connect(dest);
        src.start(now, 0, Math.min(20, buf.duration));
        feedAudioSourceRef.current = src;
        return;
      }
    }

    if (post.loop.drumSteps && post.loop.drumSteps.length > 0) {
      const stepSec = secPerBeat / 4;
      for (const lane of post.loop.drumSteps) {
        for (const s of lane.steps) {
          audioEngine.playDrumHit(ctx, dest, post.loop.kitId ?? 'trap', lane.voice, now + s * stepSec, 104);
        }
      }
    }
    if (post.loop.notes && post.loop.notes.length > 0) {
      for (const n of post.loop.notes) {
        audioEngine.playInstrumentNote(
          ctx,
          dest,
          post.loop.instrument,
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

  const handlePublishProjectToFeed = async () => {
    const firstMidiTrack = project.tracks.find((t) => t.clips.some((c) => c.kind === 'midi' && c.notes?.length));
    const firstMidiClip = firstMidiTrack?.clips.find((c) => c.kind === 'midi' && c.notes?.length);
    const activePat = project.patterns.find((p) => p.id === project.activePatternId) ?? project.patterns[0];
    const drumSteps = activePat?.lanes.map((lane) => ({
      voice: lane.voice,
      steps: lane.steps.map((st, idx) => (st.active ? idx : -1)).filter((idx) => idx >= 0),
    }));

    let audioBufferId: string | undefined;
    try {
      const rendered = await audioEngine.renderProjectToBuffer(project);
      audioBufferId = `feed-audio-${Date.now()}`;
      audioEngine.audioBuffers.set(audioBufferId, rendered);
      await uploadSingleCloudAudioBuffer(audioBufferId, rendered);
    } catch {
      audioBufferId = undefined;
    }

    const newPost: SocialPostItem = {
      id: `sp-${Date.now()}`,
      creator: artistName,
      handle: artistHandle,
      avatarColor: '#ec4899',
      verified: true,
      title: project.name,
      caption: shareCaption,
      genre: 'Original Mix',
      bpm: project.bpm,
      musicalKey: `${project.globalKey} ${project.globalScale}`,
      likes: 1,
      giftsValueUsd: 0,
      plays: 1,
      forks: 0,
      forSale: true,
      leasePriceUsd: shareLeasePrice,
      exclusivePriceUsd: shareLeasePrice * 10,
      challengeTag: 'New Release',
      audioBufferId,
      socialLinks,
      comments: [],
      loop: {
        id: `loop-pub-${Date.now()}`,
        title: project.name,
        genre: 'Original',
        category: firstMidiClip ? 'Keys & Chords' : 'Drums',
        bpm: project.bpm,
        musicalKey: `${project.globalKey} ${project.globalScale}`,
        bars: 4,
        instrument: firstMidiTrack?.instrument ?? 'lofi',
        kitId: activePat?.kitId ?? 'trap',
        drumSteps,
        notes: firstMidiClip?.notes?.slice(0, 16) ?? [
          { pitch: 60, startBeat: 0, durationBeats: 2, velocity: 90 },
          { pitch: 63, startBeat: 0, durationBeats: 2, velocity: 85 },
          { pitch: 67, startBeat: 0, durationBeats: 2, velocity: 88 },
        ],
        tags: [brandSlug, 'new'],
      },
    };

    const persisted = await publishSocialFeedPost({
      creator: artistName,
      handle: artistHandle,
      title: project.name,
      genre: 'Original Mix',
      bpm: project.bpm,
      globalKey: project.globalKey,
      globalScale: project.globalScale,
      audioBufferId: audioBufferId ?? null,
      postData: newPost as unknown as Record<string, unknown>,
    });

    const finalPost = persisted ? { ...newPost, id: persisted.id } : newPost;
    setPosts((prev) => [finalPost, ...prev]);
    onNotify(`Published "${project.name}" with rendered audio to the ${brandName} Cloud Feed!`);
  };

  const sendGift = (postId: string, gift: (typeof GIFTS)[number]) => {
    setPosts((prev) =>
      prev.map((p) => (p.id === postId ? { ...p, giftsValueUsd: p.giftsValueUsd + gift.amount } : p))
    );
    setGiftPickerPostId(null);
    onNotify(`Sent ${gift.emoji} ${gift.label} ($${gift.amount}) gift to artist!`);
  };

  const buyLease = (post: SocialPostItem) => {
    if (purchasedPostIds.includes(post.id)) {
      onForkBeatToStudio(post.loop);
      onNotify(`Loaded licensed "${post.title}" stems into Studio DAW!`);
      return;
    }
    setPurchasedPostIds((prev) => [...prev, post.id]);
    if (post.handle === artistHandle) {
      setCreatorWalletUsd((w) => w + post.leasePriceUsd);
    }
    onNotify(`Licensed "${post.title}" WAV Lease ($${post.leasePriceUsd}) — Instant stems unlocked!`);
  };

  const promotePost = (postId: string) => {
    setPosts((prev) =>
      prev.map((p) => (p.id === postId ? { ...p, promoted: true, plays: p.plays + 500 } : p))
    );
    onNotify('Boosted track to Featured Spotlight (+500 discovery impressions)!');
  };

  return (
    <div className="flex h-full flex-col overflow-hidden bg-[#0b0d12] text-xs text-slate-200">
      {/* Sub-Nav */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-[#121622] px-4 py-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            onClick={() => setSubView('feed')}
            className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-semibold transition ${
              subView === 'feed' ? 'bg-pink-600 text-white' : 'text-slate-400 hover:bg-slate-800 hover:text-white'
            }`}
          >
            <Flame className="h-3.5 w-3.5" /> Music TikTok Feed
          </button>
          <button
            onClick={() => setSubView('profile')}
            className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-semibold transition ${
              subView === 'profile' ? 'bg-violet-600 text-white' : 'text-slate-400 hover:bg-slate-800 hover:text-white'
            }`}
          >
            <Link2 className="h-3.5 w-3.5" /> My Artist Page & Social Links
          </button>
          <button
            onClick={() => setSubView('collab')}
            className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-semibold transition ${
              subView === 'collab' ? 'bg-cyan-600 text-white' : 'text-slate-400 hover:bg-slate-800 hover:text-white'
            }`}
          >
            <Users className="h-3.5 w-3.5" /> Live Studio Collab & Quests
          </button>
        </div>

        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 font-semibold text-emerald-300">
            <Coins className="h-3.5 w-3.5" /> Creator Wallet: ${creatorWalletUsd}.00
          </div>
          <div className="hidden sm:block text-[11px] text-slate-400">
            Following: <strong className="text-white">{followedHandles.length}</strong> artists
          </div>
        </div>
      </div>

      {/* FEED VIEW */}
      {subView === 'feed' && (
        <div className="grid flex-1 grid-cols-1 gap-4 overflow-auto p-4 lg:grid-cols-12">
          {/* Left 4 Cols: Share Current Studio Project + Quick Profile */}
          <div className="lg:col-span-4 flex flex-col gap-3">
            <div className="rounded-xl border border-pink-500/30 bg-gradient-to-b from-[#1a1324] to-[#11141d] p-4">
              <div className="flex items-center gap-2 text-sm font-bold text-white">
                <Sparkles className="h-4 w-4 text-pink-400" /> Post Your Studio Track
              </div>
              <p className="mt-1 text-slate-400">
                Share <strong>{project.name}</strong> ({project.bpm} BPM • {project.globalKey} {project.globalScale}) directly to the feed to get fans, forks, gifts & beat sales.
              </p>
              <textarea
                value={shareCaption}
                onChange={(e) => setShareCaption(e.target.value)}
                rows={3}
                className="mt-3 w-full rounded-lg border border-slate-700 bg-[#0b0d12] p-2.5 text-xs text-white outline-none focus:border-pink-500"
              />
              <div className="mt-2 flex items-center justify-between gap-2">
                <label className="flex items-center gap-1.5 text-[11px] text-slate-300">
                  WAV Lease ($):
                  <input
                    type="number"
                    min={0}
                    value={shareLeasePrice}
                    onChange={(e) => setShareLeasePrice(Number(e.target.value) || 0)}
                    className="w-16 rounded border border-slate-700 bg-[#0b0d12] px-2 py-1 text-emerald-300 font-bold outline-none"
                  />
                </label>
                <button
                  onClick={handlePublishProjectToFeed}
                  className="flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-pink-600 to-violet-600 px-3.5 py-2 font-bold text-white hover:brightness-110"
                >
                  <Plus className="h-3.5 w-3.5" /> Publish to Feed
                </button>
              </div>
            </div>

            {/* Linked Social Media Summary */}
            <div className="rounded-xl border border-slate-800 bg-[#121622] p-4">
              <div className="flex items-center justify-between">
                <span className="font-bold text-white">Your Connected Socials</span>
                <button
                  onClick={() => setSubView('profile')}
                  className="text-[11px] text-cyan-300 hover:underline"
                >
                  Edit Links →
                </button>
              </div>
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {Object.entries(socialLinks)
                  .filter(([, v]) => v.trim().length > 0)
                  .map(([platform]) => (
                    <span
                      key={platform}
                      className="inline-flex items-center gap-1 rounded-full border border-slate-700 bg-[#0b0d12] px-2.5 py-1 text-[10px] font-semibold uppercase text-slate-300"
                    >
                      <ExternalLink className="h-2.5 w-2.5 text-cyan-400" />
                      {platform}
                    </span>
                  ))}
              </div>
            </div>
          </div>

          {/* Right 8 Cols: TikTok-style Music Artist Feed */}
          <div className="lg:col-span-8 space-y-3 overflow-y-auto pr-1">
            {posts.map((post) => {
              const isLiked = likedIds.includes(post.id);
              const isFollowing = followedHandles.includes(post.handle);
              const showGifts = giftPickerPostId === post.id;

              return (
                <div
                  key={post.id}
                  className={`rounded-2xl border p-4 transition ${
                    post.promoted
                      ? 'border-amber-500/50 bg-gradient-to-br from-[#1b1726] to-[#111521]'
                      : 'border-slate-800 bg-[#121622]'
                  }`}
                >
                  {/* Header */}
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <div
                        className="flex h-10 w-10 items-center justify-center rounded-full text-sm font-black text-white"
                        style={{ backgroundColor: post.avatarColor }}
                      >
                        {post.creator.slice(0, 2).toUpperCase()}
                      </div>
                      <div>
                        <div className="flex items-center gap-1.5">
                          <span className="text-sm font-bold text-white">{post.creator}</span>
                          {post.verified && (
                            <span className="rounded bg-cyan-500/20 px-1.5 py-0.5 text-[9px] font-bold text-cyan-300">
                              VERIFIED
                            </span>
                          )}
                          {post.promoted && (
                            <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[9px] font-bold text-amber-300">
                              PROMOTED SPOTLIGHT
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
                          <span>{post.handle}</span>
                          <span>•</span>
                          <span>{post.plays.toLocaleString()} plays</span>
                          <span>•</span>
                          <span>{post.forks} forks</span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        onClick={() =>
                          setFollowedHandles((prev) =>
                            prev.includes(post.handle)
                              ? prev.filter((h) => h !== post.handle)
                              : [...prev, post.handle]
                          )
                        }
                        className={`flex items-center gap-1 rounded-full px-3 py-1 text-[11px] font-semibold transition ${
                          isFollowing
                            ? 'border border-slate-700 bg-slate-800 text-slate-300'
                            : 'bg-pink-600 text-white hover:bg-pink-500'
                        }`}
                      >
                        {isFollowing ? <UserCheck className="h-3 w-3" /> : <UserPlus className="h-3 w-3" />}
                        {isFollowing ? 'Following' : 'Follow'}
                      </button>
                      <button
                        onClick={() => promotePost(post.id)}
                        className="flex items-center gap-1 rounded-full border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 text-[11px] font-semibold text-amber-300 hover:bg-amber-500/20"
                        title="Promote this release"
                      >
                        <Megaphone className="h-3 w-3" /> Boost
                      </button>
                    </div>
                  </div>

                  {/* Track Title + Caption + Social Badges */}
                  <div className="mt-3 rounded-xl border border-slate-800/80 bg-[#0b0d12] p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="text-sm font-bold text-cyan-200">{post.title}</div>
                        <div className="text-[11px] text-slate-400">
                          {post.genre} • {post.bpm} BPM • {post.musicalKey}
                          {post.challengeTag && (
                            <span className="ml-2 rounded bg-violet-500/20 px-1.5 py-0.5 text-[10px] text-violet-300">
                              #{post.challengeTag}
                            </span>
                          )}
                        </div>
                      </div>
                      <button
                        onClick={() => previewPostAudio(post)}
                        className="flex items-center gap-1.5 rounded-full bg-emerald-500 px-3.5 py-1.5 font-bold text-slate-950 hover:bg-emerald-400"
                      >
                        <Play className="h-3.5 w-3.5 fill-current" /> Play Preview
                      </button>
                    </div>
                    <p className="mt-2 text-slate-300">{post.caption}</p>

                    {/* Artist's Linked Social Media Pills */}
                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      {Object.entries(post.socialLinks)
                        .filter(([, val]) => Boolean(val))
                        .map(([plat, val]) => (
                          <span
                            key={plat}
                            className="inline-flex items-center gap-1 rounded bg-slate-800/80 px-2 py-0.5 text-[10px] text-slate-300"
                            title={val}
                          >
                            <ExternalLink className="h-2.5 w-2.5 text-cyan-400" />
                            {plat}
                          </span>
                        ))}
                    </div>
                  </div>

                  {/* Action Bar: Like, Gifts, Fork, Sell/License */}
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        onClick={() => {
                          const wasLiked = likedIds.includes(post.id);
                          setLikedIds((prev) =>
                            wasLiked ? prev.filter((x) => x !== post.id) : [...prev, post.id]
                          );
                          if (!wasLiked) {
                            void likeSocialFeedPost(post.id).then((serverLikes) => {
                              if (typeof serverLikes === 'number') {
                                setPosts((prev) =>
                                  prev.map((p) => (p.id === post.id ? { ...p, likes: serverLikes } : p))
                                );
                              }
                            });
                          }
                        }}
                        className={`flex items-center gap-1 rounded-lg px-2.5 py-1.5 font-semibold ${
                          isLiked ? 'bg-pink-500/20 text-pink-300' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                        }`}
                      >
                        <Heart className={`h-3.5 w-3.5 ${isLiked ? 'fill-current' : ''}`} />
                        {(post.likes + (isLiked ? 1 : 0)).toLocaleString()}
                      </button>

                      <button
                        onClick={() => setGiftPickerPostId(showGifts ? null : post.id)}
                        className="flex items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/15 px-2.5 py-1.5 font-semibold text-amber-300 hover:bg-amber-500/25"
                      >
                        <Gift className="h-3.5 w-3.5" /> Send Gift (${post.giftsValueUsd})
                      </button>

                      <button
                        onClick={() => {
                          setPosts((prev) =>
                            prev.map((p) => (p.id === post.id ? { ...p, forks: p.forks + 1 } : p))
                          );
                          onForkBeatToStudio(post.loop);
                        }}
                        className="flex items-center gap-1 rounded-lg bg-violet-600 px-3 py-1.5 font-semibold text-white hover:bg-violet-500"
                      >
                        <GitFork className="h-3.5 w-3.5" /> Fork / Collab in DAW
                      </button>
                    </div>

                    {post.forSale && (
                      <button
                        onClick={() => buyLease(post)}
                        className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-bold text-white transition ${
                          purchasedPostIds.includes(post.id)
                            ? 'bg-cyan-600 hover:bg-cyan-500'
                            : 'bg-emerald-600/90 hover:bg-emerald-500'
                        }`}
                      >
                        <ShoppingBag className="h-3.5 w-3.5" />
                        {purchasedPostIds.includes(post.id)
                          ? '✓ Licensed — Open Stems'
                          : `Buy WAV $${post.leasePriceUsd}`}
                      </button>
                    )}
                  </div>

                  {/* Gift Picker Drawer */}
                  {showGifts && (
                    <div className="mt-2.5 flex flex-wrap items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-2.5">
                      <span className="font-bold text-amber-200">Tap a Gift to Support {post.creator}:</span>
                      {GIFTS.map((g) => (
                        <button
                          key={g.id}
                          onClick={() => sendGift(post.id, g)}
                          className="rounded-lg border border-amber-400/40 bg-[#0b0d12] px-2.5 py-1 font-semibold text-white hover:bg-amber-500 hover:text-slate-950"
                        >
                          {g.emoji} {g.label} (${g.amount})
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Comments */}
                  <div className="mt-3 space-y-1.5 border-t border-slate-800/80 pt-2.5">
                    {post.comments.map((c) => (
                      <div key={c.id} className="text-[11px] text-slate-300">
                        <span className="font-bold text-cyan-300">{c.user}</span>{' '}
                        <span>{c.text}</span>
                      </div>
                    ))}
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const txt = (commentInputs[post.id] ?? '').trim();
                        if (!txt) return;
                        setPosts((prev) =>
                          prev.map((p) =>
                            p.id === post.id
                              ? {
                                  ...p,
                                  comments: [...p.comments, { id: `c-${Date.now()}`, user: artistHandle, text: txt }],
                                }
                              : p
                          )
                        );
                        setCommentInputs((prev) => ({ ...prev, [post.id]: '' }));
                      }}
                      className="flex gap-1.5 pt-1"
                    >
                      <MessageCircle className="mt-1.5 h-3.5 w-3.5 text-slate-500 shrink-0" />
                      <input
                        value={commentInputs[post.id] ?? ''}
                        onChange={(e) => setCommentInputs((prev) => ({ ...prev, [post.id]: e.target.value }))}
                        placeholder="Add comment or ask to collab..."
                        className="flex-1 rounded-md border border-slate-800 bg-[#0b0d12] px-2.5 py-1 text-[11px] text-white outline-none focus:border-cyan-500"
                      />
                      <button
                        type="submit"
                        className="rounded-md bg-slate-800 px-2.5 py-1 text-[11px] font-semibold text-slate-200 hover:bg-slate-700"
                      >
                        Post
                      </button>
                    </form>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ARTIST PROFILE & ALL SOCIAL MEDIA LINKS */}
      {subView === 'profile' && (
        <div className="flex-1 overflow-auto p-4">
          <div className="mx-auto grid max-w-4xl grid-cols-1 gap-4 md:grid-cols-2">
            <div className="rounded-xl border border-slate-800 bg-[#121622] p-4 space-y-3">
              <h3 className="text-sm font-bold text-white">Creator Profile & Fan Hub</h3>
              <div>
                <label className="text-[11px] text-slate-400">Artist / Producer Name</label>
                <input
                  value={artistName}
                  onChange={(e) => setArtistName(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-[#0b0d12] px-3 py-2 text-white outline-none"
                />
              </div>
              <div>
                <label className="text-[11px] text-slate-400">Handle</label>
                <input
                  value={artistHandle}
                  onChange={(e) => setArtistHandle(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-[#0b0d12] px-3 py-2 text-cyan-300 outline-none"
                />
              </div>
              <div>
                <label className="text-[11px] text-slate-400">Bio</label>
                <textarea
                  value={artistBio}
                  onChange={(e) => setArtistBio(e.target.value)}
                  rows={3}
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-[#0b0d12] px-3 py-2 text-white outline-none"
                />
              </div>
            </div>

            <div className="rounded-xl border border-slate-800 bg-[#121622] p-4 space-y-2.5">
              <h3 className="text-sm font-bold text-white">Link Every Social Media & Streaming Platform</h3>
              {(
                [
                  ['tiktok', 'TikTok'],
                  ['instagram', 'Instagram'],
                  ['youtube', 'YouTube'],
                  ['spotify', 'Spotify'],
                  ['appleMusic', 'Apple Music'],
                  ['soundcloud', 'SoundCloud'],
                  ['xTwitter', 'X / Twitter'],
                  ['website', 'Website / Merch'],
                ] as [keyof SocialLinks, string][]
              ).map(([key, label]) => (
                <div key={key} className="flex items-center gap-2">
                  <span className="w-24 shrink-0 text-[11px] font-semibold text-slate-400">{label}</span>
                  <input
                    value={socialLinks[key]}
                    onChange={(e) => setSocialLinks((prev) => ({ ...prev, [key]: e.target.value }))}
                    placeholder={`Enter ${label} URL...`}
                    className="flex-1 rounded-md border border-slate-700 bg-[#0b0d12] px-2.5 py-1.5 text-xs text-white outline-none focus:border-violet-500"
                  />
                </div>
              ))}
              <button
                onClick={() => onNotify('Saved all connected social media links to your Artist Hub!')}
                className="mt-2 w-full rounded-lg bg-violet-600 py-2 font-bold text-white hover:bg-violet-500"
              >
                Save Social Links
              </button>
            </div>
          </div>
        </div>
      )}

      {/* LIVE STUDIO COLLAB & QUESTS */}
      {subView === 'collab' && (
        <div className="grid flex-1 grid-cols-1 gap-4 overflow-auto p-4 md:grid-cols-2">
          <div className="flex flex-col gap-3 rounded-xl border border-slate-800 bg-[#121622] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-bold text-white">
                <Users className="h-4 w-4 text-cyan-400" /> Cloud Sync & Live Multiplayer DAW
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  onClick={handleToggleCollabRoom}
                  className={`flex items-center gap-1 rounded-md px-2.5 py-1 font-semibold ${
                    wsConnected
                      ? 'bg-emerald-500 text-slate-950'
                      : 'border border-emerald-500/40 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
                  }`}
                >
                  <Wifi className="h-3 w-3" /> {wsConnected ? `Live (${roomPeers.length})` : 'Join Live Room'}
                </button>
                <button
                  onClick={() => {
                    navigator.clipboard?.writeText(`${window.location.origin}/?cloud=${encodeURIComponent(project.id)}`);
                    onNotify('Copied shareable Cloud & Collab studio link!');
                  }}
                  className="flex items-center gap-1 rounded-md bg-cyan-600 px-2.5 py-1 font-semibold text-white hover:bg-cyan-500"
                >
                  <Copy className="h-3 w-3" /> Invite
                </button>
              </div>
            </div>

            {/* Cloud Account + Project/Audio Sync */}
            <div className="rounded-lg border border-slate-800 bg-[#0b0d12] p-2.5 space-y-2">
              {cloudUser ? (
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-semibold text-emerald-300">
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
                      {authMode === 'register' ? 'Already have account? Sign in' : 'New? Create account'}
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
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

              <div className="flex gap-1.5">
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
                      onNotify('Pushed live session state to collaborators!');
                    }}
                    className="rounded-md border border-cyan-500/40 bg-cyan-500/15 px-3 py-1.5 text-[10px] font-semibold text-cyan-200 hover:bg-cyan-500/25"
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
                        className="ml-2 shrink-0 font-semibold text-cyan-400 hover:underline"
                      >
                        Load
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {wsConnected && (
              <div className="rounded-lg border border-emerald-500/30 bg-[#0b0d12] p-2.5 space-y-1.5">
                <div className="flex items-center justify-between text-[10px]">
                  <span className="font-semibold text-emerald-300">Live WebSocket Studio Chat ({roomPeers.length} online)</span>
                  <div className="flex -space-x-1">
                    {roomPeers.map((p) => (
                      <span
                        key={p.clientId}
                        style={{ backgroundColor: p.color }}
                        className="flex h-4 w-4 items-center justify-center rounded-full text-[8px] font-bold text-slate-950"
                      >
                        {p.userName.slice(0, 2).toUpperCase()}
                      </span>
                    ))}
                  </div>
                </div>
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
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!chatDraft.trim()) return;
                    socketRef.current?.sendChat(chatDraft.trim());
                    setChatDraft('');
                  }}
                  className="flex gap-1.5"
                >
                  <input
                    value={chatDraft}
                    onChange={(e) => setChatDraft(e.target.value)}
                    placeholder="Message collaborators live..."
                    className="flex-1 rounded border border-slate-700 bg-[#121622] px-2 py-1 text-[10px] text-white outline-none"
                  />
                  <button type="submit" className="rounded bg-emerald-600 px-2.5 py-1 text-[10px] font-bold text-white">
                    Send
                  </button>
                </form>
              </div>
            )}

            <div className="flex-1 space-y-2 overflow-y-auto max-h-60">
              {(project.comments ?? []).map((c) => (
                <div key={c.id} className="rounded-lg border border-slate-800 bg-[#0b0d12] p-2.5">
                  <div className="flex justify-between text-[10px]">
                    <span className="font-bold text-cyan-300">{c.author}</span>
                    <span className="text-slate-400">Beat {c.beat.toFixed(1)} • {c.createdAt}</span>
                  </div>
                  <p className="mt-1 text-slate-200">{c.text}</p>
                </div>
              ))}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!collabCommentText.trim()) return;
                onAddComment({
                  id: `c-${Date.now()}`,
                  author: artistName,
                  beat: Number(playheadBeat.toFixed(1)),
                  text: collabCommentText.trim(),
                  createdAt: 'just now',
                });
                setCollabCommentText('');
              }}
              className="flex gap-2"
            >
              <input
                value={collabCommentText}
                onChange={(e) => setCollabCommentText(e.target.value)}
                placeholder={`Timestamped comment at Beat ${playheadBeat.toFixed(1)}...`}
                className="flex-1 rounded-lg border border-slate-700 bg-[#0b0d12] px-3 py-1.5 text-white outline-none"
              />
              <button type="submit" className="rounded-lg bg-violet-600 px-3 py-1.5 text-white">
                <Send className="h-3.5 w-3.5" />
              </button>
            </form>
          </div>

          <div className="rounded-xl border border-slate-800 bg-[#121622] p-4 space-y-2.5">
            <div className="flex items-center gap-2 text-sm font-bold text-white">
              <Award className="h-4 w-4 text-amber-400" /> Creator Quests & Challenges (2N)
            </div>
            {[
              { label: 'At least 4 active tracks in arrangement', ok: project.tracks.length >= 4 },
              { label: 'Scale Lock enabled for in-key melodies', ok: project.scaleLock },
              { label: 'Pattern Chain arranged (2+ sections)', ok: project.patternChain.length >= 2 },
              { label: 'Master Bus Mastering active', ok: Boolean(project.masterFx) },
            ].map((q) => (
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
        </div>
      )}
    </div>
  );
};
