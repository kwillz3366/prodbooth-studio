import { StudioProject } from '../types/studio';

export interface CloudUser {
  id: string;
  email: string;
  name: string;
}

export interface CloudProjectSummary {
  id: string;
  name: string;
  bpm: number;
  globalKey: string;
  globalScale: string;
  trackCount: number;
  ownerName: string;
  updatedAt: string;
  isPublic: boolean;
}

export interface CollabPeer {
  clientId: string;
  userName: string;
  color: string;
  playheadBeat: number;
}

export interface CollabChatMessage {
  senderId: string;
  senderName: string;
  senderColor: string;
  text: string;
  timestamp: number;
}

const TOKEN_KEY = 'prodbooth_auth_token_v1';
const CLIENT_KEY = 'prodbooth_client_id_v1';

export function getClientKey(): string {
  try {
    let k = localStorage.getItem(CLIENT_KEY);
    if (!k) {
      k = `cli-${Math.random().toString(36).slice(2, 10)}`;
      localStorage.setItem(CLIENT_KEY, k);
    }
    return k;
  } catch {
    return 'default';
  }
}

export function getAuthToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setAuthToken(token: string | null): void {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    // ignore
  }
}

function authHeaders(): Record<string, string> {
  const token = getAuthToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export async function registerCloudAccount(email: string, password: string, name: string) {
  const res = await fetch('/api/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password, name }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Registration failed');
  setAuthToken(data.token);
  return data as { token: string; user: CloudUser; billing: { isPro: boolean; ownedChainIds: string[] } };
}

export async function loginCloudAccount(email: string, password: string) {
  const res = await fetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Login failed');
  setAuthToken(data.token);
  return data as { token: string; user: CloudUser; billing: { isPro: boolean; ownedChainIds: string[] } };
}

export async function fetchCurrentUser(): Promise<{ user: CloudUser; billing: { isPro: boolean; ownedChainIds: string[] } } | null> {
  const token = getAuthToken();
  if (!token) return null;
  try {
    const res = await fetch('/api/auth/me', { headers: authHeaders() });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

export async function saveProjectToCloud(
  project: StudioProject,
  audioBuffers: Map<string, AudioBuffer>,
  cloudId?: string,
  ownerName?: string
): Promise<{ cloudId: string; uploadedBuffers: number; updatedAt: string }> {
  let uploadedBuffers = 0;
  const neededIds = new Set<string>();
  for (const t of project.tracks) {
    for (const c of t.clips) {
      if (c.audio?.bufferId) neededIds.add(c.audio.bufferId);
      if (c.audio?.rawBufferId) neededIds.add(c.audio.rawBufferId);
    }
  }

  for (const id of neededIds) {
    const buf = audioBuffers.get(id);
    if (!buf) continue;
    // Pack header [sampleRate(u32), channels(u32), length(u32)] + interleaved Float32 channels
    const ch = Math.min(2, buf.numberOfChannels);
    const len = buf.length;
    const header = new Uint32Array([Math.round(buf.sampleRate), ch, len]);
    const body = new Uint8Array(12 + ch * len * 4);
    body.set(new Uint8Array(header.buffer), 0);
    for (let c = 0; c < ch; c++) {
      const f32 = buf.getChannelData(c);
      body.set(new Uint8Array(f32.buffer, f32.byteOffset, len * 4), 12 + c * len * 4);
    }
    const up = await fetch(`/api/audio/${encodeURIComponent(id)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/octet-stream', ...authHeaders() },
      body,
    });
    if (up.ok) uploadedBuffers++;
  }

  const res = await fetch('/api/projects', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify({ project, cloudId: cloudId || project.id, ownerName }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Failed to save cloud project');
  return { cloudId: data.cloudId, uploadedBuffers, updatedAt: data.updatedAt };
}

export async function listCloudProjects(): Promise<CloudProjectSummary[]> {
  const res = await fetch('/api/projects', { headers: authHeaders() });
  if (!res.ok) return [];
  const data = await res.json();
  return data.projects || [];
}

export async function loadCloudProjectAndAudio(
  cloudId: string,
  ctx: BaseAudioContext,
  audioBuffers: Map<string, AudioBuffer>
): Promise<StudioProject> {
  const res = await fetch(`/api/projects/${encodeURIComponent(cloudId)}`, { headers: authHeaders() });
  const data = await res.json();
  if (!res.ok || !data.project) throw new Error(data.error || 'Cloud project not found');
  const project = data.project as StudioProject;

  const ids = new Set<string>();
  for (const t of project.tracks) {
    for (const c of t.clips) {
      if (c.audio?.bufferId) ids.add(c.audio.bufferId);
      if (c.audio?.rawBufferId) ids.add(c.audio.rawBufferId);
    }
  }

  for (const id of ids) {
    if (audioBuffers.has(id)) continue;
    try {
      const aRes = await fetch(`/api/audio/${encodeURIComponent(id)}`);
      if (!aRes.ok) continue;
      const arrBuf = await aRes.arrayBuffer();
      if (arrBuf.byteLength < 12) continue;
      const hdr = new Uint32Array(arrBuf.slice(0, 12));
      const sr = hdr[0];
      const ch = hdr[1];
      const len = hdr[2];
      const audioBuf = ctx.createBuffer(ch, len, sr);
      for (let c = 0; c < ch; c++) {
        const start = 12 + c * len * 4;
        const slice = new Float32Array(arrBuf.slice(start, start + len * 4));
        audioBuf.copyToChannel(slice, c);
      }
      audioBuffers.set(id, audioBuf);
    } catch {
      // skip missing buffer
    }
  }

  return project;
}

export class CollabRoomSocket {
  private ws: WebSocket | null = null;

  public connect(
    roomId: string,
    userName: string,
    handlers: {
      onPresence: (peers: CollabPeer[]) => void;
      onChat: (msg: CollabChatMessage) => void;
      onProjectSync: (project: StudioProject, senderName: string) => void;
      onStatusChange: (connected: boolean) => void;
    }
  ): void {
    this.disconnect();
    if (typeof window === 'undefined' || typeof WebSocket === 'undefined') return;
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${proto}//${window.location.host}/ws?room=${encodeURIComponent(roomId)}&name=${encodeURIComponent(userName)}`;
    const ws = new WebSocket(url);
    this.ws = ws;

    ws.onopen = () => handlers.onStatusChange(true);
    ws.onclose = () => handlers.onStatusChange(false);
    ws.onerror = () => handlers.onStatusChange(false);
    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(String(ev.data));
        if (msg.type === 'presence') handlers.onPresence(msg.users || []);
        else if (msg.type === 'chat') handlers.onChat(msg);
        else if (msg.type === 'project_sync' && msg.project) {
          handlers.onProjectSync(msg.project as StudioProject, msg.senderName || 'Collaborator');
        }
      } catch {
        // ignore invalid ws payload
      }
    };
  }

  public sendChat(text: string): void {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: 'chat', text }));
    }
  }

  public sendProjectSync(project: StudioProject): void {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: 'project_sync', project }));
    }
  }

  public sendCursor(playheadBeat: number): void {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: 'cursor', playheadBeat }));
    }
  }

  public disconnect(): void {
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
  }
}

export interface ServerFeedPostRecord {
  id: string;
  creator: string;
  handle: string;
  title: string;
  genre: string;
  bpm: number;
  globalKey?: string;
  globalScale?: string;
  likes: number;
  challenge?: string;
  audioBufferId?: string | null;
  caption?: string;
  avatarColor?: string;
  verified?: boolean;
  musicalKey?: string;
  giftsValueUsd?: number;
  plays?: number;
  forks?: number;
  forSale?: boolean;
  leasePriceUsd?: number;
  exclusivePriceUsd?: number;
  challengeTag?: string;
  socialLinks?: Record<string, string>;
  comments?: Array<{ id: string; user: string; text: string }>;
  loop?: Record<string, unknown>;
}

export async function uploadSingleCloudAudioBuffer(
  bufferId: string,
  buf: AudioBuffer
): Promise<boolean> {
  try {
    const ch = Math.min(2, buf.numberOfChannels);
    const len = buf.length;
    const header = new Uint32Array([buf.sampleRate, ch, len]);
    const byteLen = 12 + ch * len * 4;
    const out = new Uint8Array(byteLen);
    out.set(new Uint8Array(header.buffer), 0);
    for (let c = 0; c < ch; c++) {
      const f32 = buf.getChannelData(c);
      out.set(new Uint8Array(f32.buffer, f32.byteOffset, len * 4), 12 + c * len * 4);
    }
    const res = await fetch(`/api/audio/${encodeURIComponent(bufferId)}`, {
      method: 'PUT',
      headers: { ...authHeaders(), 'Content-Type': 'application/octet-stream' },
      body: out,
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function fetchSingleCloudAudioBuffer(
  bufferId: string,
  ctx: AudioContext
): Promise<AudioBuffer | null> {
  try {
    const res = await fetch(`/api/audio/${encodeURIComponent(bufferId)}`, {
      headers: authHeaders(),
    });
    if (!res.ok) return null;
    const arrBuf = await res.arrayBuffer();
    if (arrBuf.byteLength < 12) return null;
    const hdr = new Uint32Array(arrBuf.slice(0, 12));
    const sr = hdr[0];
    const ch = hdr[1];
    const len = hdr[2];
    const audioBuf = ctx.createBuffer(ch, len, sr);
    for (let c = 0; c < ch; c++) {
      const start = 12 + c * len * 4;
      const slice = new Float32Array(arrBuf.slice(start, start + len * 4));
      audioBuf.copyToChannel(slice, c);
    }
    return audioBuf;
  } catch {
    return null;
  }
}

export async function fetchSocialFeed(): Promise<ServerFeedPostRecord[]> {
  try {
    const res = await fetch('/api/feed', { headers: authHeaders() });
    if (!res.ok) return [];
    const data = (await res.json()) as { posts?: ServerFeedPostRecord[] };
    return data.posts ?? [];
  } catch {
    return [];
  }
}

export async function publishSocialFeedPost(payload: {
  creator: string;
  handle: string;
  title: string;
  genre: string;
  bpm: number;
  globalKey: string;
  globalScale: string;
  audioBufferId?: string | null;
  postData: Record<string, unknown>;
}): Promise<ServerFeedPostRecord | null> {
  try {
    const res = await fetch('/api/feed', {
      method: 'POST',
      headers: { ...authHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { post?: ServerFeedPostRecord };
    return data.post ?? null;
  } catch {
    return null;
  }
}

export async function likeSocialFeedPost(postId: string): Promise<number | null> {
  try {
    const res = await fetch(`/api/feed/${encodeURIComponent(postId)}/like`, {
      method: 'POST',
      headers: authHeaders(),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { likes?: number };
    return typeof data.likes === 'number' ? data.likes : null;
  } catch {
    return null;
  }
}
