import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { scanLocalVstFolders } from './vstBridgeAgent.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || process.env.PRODBOOTH_API_PORT || 5174);
const DATA_DIR = process.env.PRODBOOTH_DATA_DIR
  ? path.resolve(process.env.PRODBOOTH_DATA_DIR)
  : path.resolve(__dirname, '../.prodbooth-cloud-data');
const DIST_DIR = path.resolve(__dirname, '../dist');
const AUDIO_DIR = path.join(DATA_DIR, 'audio');
const DB_FILE = path.join(DATA_DIR, 'db.json');

const STATIC_MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.wasm': 'application/wasm',
  '.woff2': 'font/woff2',
};

function tryServeDistAsset(req, res, pathname) {
  if ((req.method !== 'GET' && req.method !== 'HEAD') || pathname.startsWith('/api/') || pathname === '/ws') {
    return false;
  }
  const indexHtml = path.join(DIST_DIR, 'index.html');
  if (!fs.existsSync(indexHtml)) return false;

  const rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  const candidate = path.resolve(DIST_DIR, rel);
  const insideDist = candidate === DIST_DIR || candidate.startsWith(DIST_DIR + path.sep);
  const filePath = insideDist && fs.existsSync(candidate) && fs.statSync(candidate).isFile()
    ? candidate
    : indexHtml;

  const ext = path.extname(filePath).toLowerCase();
  const mime = STATIC_MIME[ext] || 'application/octet-stream';
  const isAsset = filePath.includes(`${path.sep}assets${path.sep}`);
  res.writeHead(200, {
    'Content-Type': mime,
    'Cache-Control': isAsset ? 'public, max-age=31536000, immutable' : 'no-cache',
  });
  if (req.method === 'HEAD') {
    res.end();
    return true;
  }
  fs.createReadStream(filePath).pipe(res);
  return true;
}

fs.mkdirSync(AUDIO_DIR, { recursive: true });

function loadDb() {
  const fallback = {
    users: [],
    sessions: {},
    projects: {},
    feed: [],
    waitlist: [],
    billing: {},
  };
  try {
    if (!fs.existsSync(DB_FILE)) return fallback;
    const parsed = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
    return { ...fallback, ...parsed };
  } catch {
    return fallback;
  }
}

let db = loadDb();
function saveDb() {
  try {
    fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2));
  } catch {
    // ignore disk write issue
  }
}

function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(password, salt, 32).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password, stored) {
  const [salt, hash] = String(stored).split(':');
  if (!salt || !hash) return false;
  const candidate = crypto.scryptSync(password, salt, 32).toString('hex');
  return crypto.timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(candidate, 'hex'));
}

function readJsonBody(req, maxBytes = 15 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('Payload too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(raw ? JSON.parse(raw) : {});
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

function readBinaryBody(req, maxBytes = 50 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('Audio payload too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function sendJson(res, status, data) {
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
  });
  res.end(JSON.stringify(data));
}

function getAuthUser(req) {
  const auth = req.headers.authorization || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  if (!token || !db.sessions[token]) return null;
  const userId = db.sessions[token];
  return db.users.find((u) => u.id === userId) || null;
}

const BUILTIN_BRIDGED_PLUGINS = [
  {
    id: 'vst-aurora-plate',
    name: 'Aurora Plate Reverb (Bridged)',
    vendor: 'ProdBooth DSP Bridge',
    format: 'VST3',
    category: 'Spatial',
    params: [
      { id: 'decay', label: 'Decay', min: 0.2, max: 6.0, step: 0.1, default: 2.1, unit: 's' },
      { id: 'mix', label: 'Wet Mix', min: 0, max: 100, step: 1, default: 32, unit: '%' },
      { id: 'tone', label: 'Air Tone', min: 1500, max: 14000, step: 100, default: 7500, unit: 'Hz' },
    ],
  },
  {
    id: 'vst-ott-multiband',
    name: 'HyperOTT Multiband Dynamics',
    vendor: 'ProdBooth DSP Bridge',
    format: 'VST3',
    category: 'Dynamics',
    params: [
      { id: 'depth', label: 'OTT Depth', min: 0, max: 100, step: 1, default: 55, unit: '%' },
      { id: 'threshold', label: 'Threshold', min: -36, max: -2, step: 1, default: -18, unit: 'dB' },
      { id: 'drive', label: 'Output Drive', min: 0, max: 100, step: 1, default: 20, unit: '%' },
    ],
  },
  {
    id: 'vst-analog-tape',
    name: 'Studer J37 Tape Saturator',
    vendor: 'ProdBooth DSP Bridge',
    format: 'AU',
    category: 'Analog',
    params: [
      { id: 'drive', label: 'Tape Drive', min: 0, max: 100, step: 1, default: 35, unit: '%' },
      { id: 'warmth', label: 'Low Bump', min: -6, max: 6, step: 0.5, default: 2.0, unit: 'dB' },
      { id: 'mix', label: 'Mix', min: 0, max: 100, step: 1, default: 75, unit: '%' },
    ],
  },
];

// --- Minimal RFC 6455 WebSocket Engine for Real-Time Co-Editing ---
const wsRooms = new Map(); // roomId -> Set<{ socket, clientId, userName, color }>

function encodeWsFrame(payloadStr) {
  const payload = Buffer.from(payloadStr, 'utf8');
  const len = payload.length;
  let header;
  if (len < 126) {
    header = Buffer.alloc(2);
    header[0] = 0x81;
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x81;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x81;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, payload]);
}

function broadcastRoom(roomId, msgObj, excludeSocket = null) {
  const peers = wsRooms.get(roomId);
  if (!peers) return;
  const frame = encodeWsFrame(JSON.stringify(msgObj));
  for (const peer of peers) {
    if (peer.socket !== excludeSocket && !peer.socket.destroyed) {
      try {
        peer.socket.write(frame);
      } catch {
        // ignore broken pipe
      }
    }
  }
}

function sendPresence(roomId) {
  const peers = wsRooms.get(roomId);
  if (!peers) return;
  const users = Array.from(peers).map((p) => ({
    clientId: p.clientId,
    userName: p.userName,
    color: p.color,
    playheadBeat: p.playheadBeat ?? 0,
  }));
  broadcastRoom(roomId, { type: 'presence', roomId, users });
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
    });
    res.end();
    return;
  }

  const urlObj = new URL(req.url || '/', `http://127.0.0.1:${PORT}`);
  const pathname = urlObj.pathname;

  try {
    // Health
    if (req.method === 'GET' && pathname === '/api/health') {
      return sendJson(res, 200, {
        ok: true,
        service: 'prodbooth-cloud',
        projects: Object.keys(db.projects).length,
        users: db.users.length,
        feedPosts: db.feed.length,
        stripeLiveConfigured: Boolean(process.env.STRIPE_SECRET_KEY),
      });
    }

    // --- Auth ---
    if (req.method === 'POST' && pathname === '/api/auth/register') {
      const body = await readJsonBody(req);
      const email = String(body.email || '').trim().toLowerCase();
      const name = String(body.name || 'Producer').trim().slice(0, 40);
      const password = String(body.password || '');
      if (!email.includes('@') || password.length < 4) {
        return sendJson(res, 400, { error: 'Valid email and password (4+ chars) required.' });
      }
      if (db.users.some((u) => u.email === email)) {
        return sendJson(res, 409, { error: 'Account already exists with that email.' });
      }
      const user = {
        id: `usr-${crypto.randomUUID().slice(0, 8)}`,
        email,
        name: name || email.split('@')[0],
        passwordHash: hashPassword(password),
        createdAt: new Date().toISOString(),
      };
      db.users.push(user);
      const token = crypto.randomBytes(24).toString('hex');
      db.sessions[token] = user.id;
      db.billing[user.id] = db.billing[user.id] || { isPro: false, ownedChainIds: [], receipts: [] };
      saveDb();
      return sendJson(res, 201, {
        token,
        user: { id: user.id, email: user.email, name: user.name },
        billing: db.billing[user.id],
      });
    }

    if (req.method === 'POST' && pathname === '/api/auth/login') {
      const body = await readJsonBody(req);
      const email = String(body.email || '').trim().toLowerCase();
      const password = String(body.password || '');
      const user = db.users.find((u) => u.email === email);
      if (!user || !verifyPassword(password, user.passwordHash)) {
        return sendJson(res, 401, { error: 'Invalid email or password.' });
      }
      const token = crypto.randomBytes(24).toString('hex');
      db.sessions[token] = user.id;
      saveDb();
      return sendJson(res, 200, {
        token,
        user: { id: user.id, email: user.email, name: user.name },
        billing: db.billing[user.id] || { isPro: false, ownedChainIds: [], receipts: [] },
      });
    }

    if (req.method === 'GET' && pathname === '/api/auth/me') {
      const user = getAuthUser(req);
      if (!user) return sendJson(res, 401, { error: 'Not authenticated' });
      return sendJson(res, 200, {
        user: { id: user.id, email: user.email, name: user.name },
        billing: db.billing[user.id] || { isPro: false, ownedChainIds: [], receipts: [] },
      });
    }

    // --- Cloud Projects ---
    if (req.method === 'GET' && pathname === '/api/projects') {
      const user = getAuthUser(req);
      const list = Object.values(db.projects)
        .filter((p) => !user || p.ownerId === user.id || p.isPublic)
        .sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''))
        .map((p) => ({
          id: p.id,
          name: p.project?.name || 'Untitled',
          bpm: p.project?.bpm || 120,
          globalKey: p.project?.globalKey || 'C',
          globalScale: p.project?.globalScale || 'Minor',
          trackCount: p.project?.tracks?.length || 0,
          ownerName: p.ownerName || 'Producer',
          updatedAt: p.updatedAt,
          isPublic: Boolean(p.isPublic),
        }));
      return sendJson(res, 200, { projects: list });
    }

    if (req.method === 'POST' && pathname === '/api/projects') {
      const user = getAuthUser(req);
      const body = await readJsonBody(req);
      const proj = body.project;
      if (!proj || !proj.id) return sendJson(res, 400, { error: 'Invalid project payload' });
      const cloudId = String(body.cloudId || proj.id);
      db.projects[cloudId] = {
        id: cloudId,
        ownerId: user?.id || 'guest',
        ownerName: user?.name || String(body.ownerName || 'Guest Producer'),
        isPublic: body.isPublic !== false,
        updatedAt: new Date().toISOString(),
        project: proj,
      };
      saveDb();
      return sendJson(res, 200, {
        ok: true,
        cloudId,
        updatedAt: db.projects[cloudId].updatedAt,
      });
    }

    if (req.method === 'GET' && pathname.startsWith('/api/projects/')) {
      const cloudId = decodeURIComponent(pathname.slice('/api/projects/'.length));
      const record = db.projects[cloudId];
      if (!record) return sendJson(res, 404, { error: 'Cloud project not found' });
      return sendJson(res, 200, record);
    }

    // --- Binary Audio Storage ---
    if (req.method === 'PUT' && pathname.startsWith('/api/audio/')) {
      const rawId = decodeURIComponent(pathname.slice('/api/audio/'.length)).replace(/[^a-zA-Z0-9._-]/g, '_');
      const bin = await readBinaryBody(req);
      if (bin.length === 0) return sendJson(res, 400, { error: 'Empty audio payload' });
      fs.writeFileSync(path.join(AUDIO_DIR, `${rawId}.bin`), bin);
      return sendJson(res, 200, { ok: true, bufferId: rawId, bytes: bin.length });
    }

    if (req.method === 'GET' && pathname.startsWith('/api/audio/')) {
      const rawId = decodeURIComponent(pathname.slice('/api/audio/'.length)).replace(/[^a-zA-Z0-9._-]/g, '_');
      const fPath = path.join(AUDIO_DIR, `${rawId}.bin`);
      if (!fs.existsSync(fPath)) return sendJson(res, 404, { error: 'Audio buffer not found' });
      const bin = fs.readFileSync(fPath);
      res.writeHead(200, {
        'Content-Type': 'application/octet-stream',
        'Content-Length': bin.length,
        'Access-Control-Allow-Origin': '*',
      });
      res.end(bin);
      return;
    }

    // --- Social Music Feed ---
    if (req.method === 'GET' && pathname === '/api/feed') {
      return sendJson(res, 200, { posts: db.feed });
    }

    if (req.method === 'POST' && pathname === '/api/feed') {
      const user = getAuthUser(req);
      const body = await readJsonBody(req);
      const post = {
        ...(body.postData && typeof body.postData === 'object' ? body.postData : {}),
        id: `feed-${Date.now().toString(36)}`,
        creator: user?.name || String(body.creator || 'ProdBooth Creator'),
        handle: String(
          body.handle ||
            `@${(user?.name || String(body.creator || 'creator')).toLowerCase().replace(/[^a-z0-9]/g, '')}`
        ),
        title: String(body.title || 'Untitled Drop'),
        genre: String(body.genre || 'Trap'),
        bpm: Number(body.bpm || 120),
        globalKey: String(body.globalKey || 'C'),
        globalScale: String(body.globalScale || 'Minor'),
        likes: Number(body.likes ?? 0),
        challenge: String(body.challenge || 'Cloud Release'),
        audioBufferId: body.audioBufferId || null,
        project: body.project || null,
        createdAt: new Date().toISOString(),
      };
      db.feed.unshift(post);
      db.feed = db.feed.slice(0, 60);
      saveDb();
      return sendJson(res, 201, { post });
    }

    if (req.method === 'POST' && pathname.startsWith('/api/feed/') && pathname.endsWith('/like')) {
      const id = pathname.slice('/api/feed/'.length, -'/like'.length);
      const found = db.feed.find((p) => p.id === id);
      if (!found) return sendJson(res, 404, { error: 'Post not found' });
      found.likes = (found.likes || 0) + 1;
      saveDb();
      return sendJson(res, 200, { likes: found.likes });
    }

    // --- Billing / Live Stripe Checkout + Entitlements ---
    if (req.method === 'GET' && pathname === '/api/billing/status') {
      const user = getAuthUser(req);
      const key = user?.id || urlObj.searchParams.get('clientKey') || 'default';
      return sendJson(res, 200, db.billing[key] || { isPro: false, ownedChainIds: [], receipts: [] });
    }

    if (req.method === 'POST' && pathname === '/api/billing/checkout') {
      const user = getAuthUser(req);
      const body = await readJsonBody(req);
      const billingCycle = body.billingCycle === 'annual' ? 'annual' : 'monthly';
      const targetKind = body.targetKind === 'chain' ? 'chain' : 'pro';
      const amountCents = Math.round(Number(body.amountUsd ?? (billingCycle === 'annual' ? 7999 : 999) / 100) * 100);
      const itemName = String(
        body.itemName || (billingCycle === 'annual' ? 'ProdBooth Pro Pass (Annual)' : 'ProdBooth Pro Pass (Monthly)')
      );
      const stripeKey = process.env.STRIPE_SECRET_KEY;

      if (stripeKey && amountCents >= 50) {
        const origin = String(body.origin || 'http://127.0.0.1:5173');
        const params = new URLSearchParams({
          mode: targetKind === 'pro' ? 'subscription' : 'payment',
          success_url: `${origin}/?checkout=success&session_id={CHECKOUT_SESSION_ID}`,
          cancel_url: `${origin}/?checkout=cancelled`,
          'line_items[0][price_data][currency]': 'usd',
          'line_items[0][price_data][product_data][name]': itemName,
          'line_items[0][price_data][unit_amount]': String(amountCents),
          'line_items[0][quantity]': '1',
        });
        if (targetKind === 'pro') {
          params.set('line_items[0][price_data][recurring][interval]', billingCycle === 'annual' ? 'year' : 'month');
        }
        const stripeResp = await fetch('https://api.stripe.com/v1/checkout/sessions', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${stripeKey}`,
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          body: params.toString(),
        });
        const stripeData = await stripeResp.json();
        if (!stripeResp.ok) {
          return sendJson(res, 502, { error: stripeData?.error?.message || 'Stripe Checkout error' });
        }
        return sendJson(res, 200, { mode: 'stripe_live', checkoutUrl: stripeData.url, sessionId: stripeData.id });
      }

      // Built-in server entitlement activation when STRIPE_SECRET_KEY is not set
      const key = user?.id || String(body.clientKey || 'default');
      const ent = db.billing[key] || { isPro: false, ownedChainIds: [], receipts: [] };
      if (targetKind === 'pro') {
        ent.isPro = true;
      } else if (body.chainId && !ent.ownedChainIds.includes(body.chainId)) {
        ent.ownedChainIds.push(body.chainId);
      }
      const receipt = {
        id: `pb-rcpt-${Date.now().toString(36)}`,
        item: itemName,
        amountUsd: Number((amountCents / 100).toFixed(2)),
        method: String(body.method || 'ProdBooth Server Checkout'),
        date: new Date().toLocaleDateString(),
      };
      ent.receipts = [receipt, ...(ent.receipts || [])].slice(0, 20);
      db.billing[key] = ent;
      saveDb();
      return sendJson(res, 200, { mode: 'server_entitlement', billing: ent, receipt });
    }

    // --- Waitlist ---
    if (req.method === 'POST' && pathname === '/api/waitlist') {
      const body = await readJsonBody(req);
      const email = String(body.email || '').trim().toLowerCase();
      if (!email.includes('@')) return sendJson(res, 400, { error: 'Valid email required' });
      if (!db.waitlist.some((w) => w.email === email)) {
        db.waitlist.unshift({
          id: `wl-${Date.now().toString(36)}`,
          email,
          role: String(body.role || 'Artist'),
          currentDaw: String(body.currentDaw || 'Other'),
          createdAt: new Date().toISOString(),
        });
        saveDb();
      }
      return sendJson(res, 200, { ok: true, count: db.waitlist.length, waitlist: db.waitlist });
    }

    if (req.method === 'GET' && pathname === '/api/waitlist') {
      return sendJson(res, 200, { count: db.waitlist.length, waitlist: db.waitlist });
    }

    if (req.method === 'GET' && pathname === '/api/waitlist/csv') {
      const rows = [
        ['email', 'role', 'current_daw', 'created_at'],
        ...db.waitlist.map((w) => [w.email, w.role, w.currentDaw, w.createdAt]),
      ];
      const csv = rows
        .map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(','))
        .join('\n');
      res.writeHead(200, {
        'Content-Type': 'text/csv',
        'Content-Disposition': 'attachment; filename="prodbooth-waitlist.csv"',
      });
      res.end(csv);
      return;
    }

    // --- Optional Neural GPU Demucs Proxy ---
    if (req.method === 'POST' && pathname === '/api/stems/demucs') {
      const body = await readJsonBody(req, 30 * 1024 * 1024);
      const endpoint = String(body.endpoint || process.env.PRODBOOTH_DEMUCS_URL || '').trim();
      const apiKey = String(body.apiKey || process.env.PRODBOOTH_DEMUCS_KEY || '').trim();
      if (!endpoint) {
        return sendJson(res, 422, {
          error: 'No external GPU Demucs endpoint configured. Using built-in STFT-HPSS 6-stem separator.',
        });
      }
      const upstream = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
        },
        body: JSON.stringify({
          audioBase64: body.audioBase64,
          stems: body.stems || 6,
          model: body.model || 'htdemucs_6s',
        }),
      });
      const result = await upstream.json();
      return sendJson(res, upstream.status, result);
    }

    // --- VST3 / AU Bridge ---
    if (req.method === 'GET' && pathname === '/api/vst/plugins') {
      const diskPlugins = scanLocalVstFolders();
      return sendJson(res, 200, {
        bridgeConnected: true,
        builtinPlugins: BUILTIN_BRIDGED_PLUGINS,
        diskPlugins,
      });
    }

    if (req.method === 'GET' && pathname === '/api/vst/agent.mjs') {
      const agentSrc = fs.readFileSync(path.join(__dirname, 'vstBridgeAgent.mjs'), 'utf8');
      res.writeHead(200, {
        'Content-Type': 'application/javascript',
        'Content-Disposition': 'attachment; filename="prodbooth-vst-bridge.mjs"',
      });
      res.end(agentSrc);
      return;
    }

    if (tryServeDistAsset(req, res, pathname)) return;

    sendJson(res, 404, { error: 'Not found' });
  } catch (err) {
    sendJson(res, 500, { error: err?.message || 'Server error' });
  }
});

// Handle WebSocket Upgrade on /ws?room=<id>&name=<user>
server.on('upgrade', (req, socket) => {
  const urlObj = new URL(req.url || '/ws', `http://127.0.0.1:${PORT}`);
  if (urlObj.pathname !== '/ws') {
    socket.destroy();
    return;
  }
  const key = req.headers['sec-websocket-key'];
  if (!key) {
    socket.destroy();
    return;
  }
  const accept = crypto
    .createHash('sha1')
    .update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
    .digest('base64');

  socket.write(
    [
      'HTTP/1.1 101 Switching Protocols',
      'Upgrade: websocket',
      'Connection: Upgrade',
      `Sec-WebSocket-Accept: ${accept}`,
      '',
      '',
    ].join('\r\n')
  );

  const roomId = urlObj.searchParams.get('room') || 'lobby';
  const userName = (urlObj.searchParams.get('name') || 'Producer').slice(0, 32);
  const colors = ['#22d3ee', '#f59e0b', '#e879f9', '#34d399', '#60a5fa'];
  const peer = {
    socket,
    clientId: crypto.randomUUID().slice(0, 8),
    userName,
    color: colors[Math.floor(Math.random() * colors.length)],
    playheadBeat: 0,
  };

  if (!wsRooms.has(roomId)) wsRooms.set(roomId, new Set());
  wsRooms.get(roomId).add(peer);
  socket.write(encodeWsFrame(JSON.stringify({ type: 'welcome', clientId: peer.clientId, roomId })));
  sendPresence(roomId);

  let buf = Buffer.alloc(0);
  socket.on('data', (chunk) => {
    buf = Buffer.concat([buf, chunk]);
    while (buf.length >= 2) {
      const b0 = buf[0];
      const b1 = buf[1];
      const opcode = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let len = b1 & 0x7f;
      let offset = 2;
      if (len === 126) {
        if (buf.length < 4) return;
        len = buf.readUInt16BE(2);
        offset = 4;
      } else if (len === 127) {
        if (buf.length < 10) return;
        len = Number(buf.readBigUInt64BE(2));
        offset = 10;
      }
      const maskLen = masked ? 4 : 0;
      if (buf.length < offset + maskLen + len) return;

      let payload = buf.subarray(offset + maskLen, offset + maskLen + len);
      if (masked) {
        const mask = buf.subarray(offset, offset + 4);
        const unmasked = Buffer.alloc(len);
        for (let i = 0; i < len; i++) unmasked[i] = payload[i] ^ mask[i % 4];
        payload = unmasked;
      }
      buf = buf.subarray(offset + maskLen + len);

      if (opcode === 0x8) {
        socket.end();
        return;
      }
      if (opcode === 0x9) {
        // Pong
        const pong = Buffer.concat([Buffer.from([0x8a, payload.length]), payload]);
        socket.write(pong);
        continue;
      }
      if (opcode === 0x1) {
        try {
          const msg = JSON.parse(payload.toString('utf8'));
          if (msg.type === 'cursor') {
            peer.playheadBeat = Number(msg.playheadBeat || 0);
            sendPresence(roomId);
          } else if (msg.type === 'chat' || msg.type === 'project_sync') {
            broadcastRoom(
              roomId,
              {
                ...msg,
                senderId: peer.clientId,
                senderName: peer.userName,
                senderColor: peer.color,
                timestamp: Date.now(),
              },
              msg.type === 'project_sync' ? socket : null
            );
          }
        } catch {
          // ignore malformed ws json
        }
      }
    }
  });

  const cleanup = () => {
    const set = wsRooms.get(roomId);
    if (set) {
      set.delete(peer);
      if (set.size === 0) wsRooms.delete(roomId);
      else sendPresence(roomId);
    }
  };
  socket.on('close', cleanup);
  socket.on('error', cleanup);
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`[ProdBooth Cloud & Collab Server] Listening on http://0.0.0.0:${PORT}`);
});
