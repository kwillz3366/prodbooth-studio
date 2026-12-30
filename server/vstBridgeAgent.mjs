#!/usr/bin/env node
/**
 * ProdBooth Local VST3 / AU Plugin Bridge Agent
 * Run locally on macOS or Windows: `node prodbooth-vst-bridge.mjs`
 * Scans local VST3 / AudioUnit folders and opens a local WebSocket/HTTP bridge
 * on 127.0.0.1:48910 so ProdBooth in your browser can inspect & route local plugins.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const PORT = Number(process.env.VST_BRIDGE_PORT || 48910);

export function scanLocalVstFolders() {
  const platform = os.platform();
  const dirs =
    platform === 'darwin'
      ? [
          '/Library/Audio/Plug-Ins/VST3',
          path.join(os.homedir(), 'Library/Audio/Plug-Ins/VST3'),
          '/Library/Audio/Plug-Ins/Components',
        ]
      : platform === 'win32'
        ? [
            'C:\\Program Files\\Common Files\\VST3',
            'C:\\Program Files (x86)\\Common Files\\VST3',
          ]
        : [
            '/usr/lib/vst3',
            '/usr/local/lib/vst3',
            path.join(os.homedir(), '.vst3'),
          ];

  const found = [];
  for (const dir of dirs) {
    try {
      if (!fs.existsSync(dir)) continue;
      for (const entry of fs.readdirSync(dir)) {
        if (entry.endsWith('.vst3') || entry.endsWith('.component')) {
          found.push({
            id: `local-${entry.replace(/[^a-zA-Z0-9]/g, '-').toLowerCase()}`,
            name: entry.replace(/\.(vst3|component)$/i, ''),
            format: entry.endsWith('.component') ? 'AU' : 'VST3',
            path: path.join(dir, entry),
            source: 'local-disk',
          });
        }
      }
    } catch {
      // skip unreadable folder
    }
  }
  return found;
}

if (process.argv[1] && process.argv[1].endsWith('vstBridgeAgent.mjs')) {
  const server = http.createServer((req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }
    if (req.url === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, bridge: 'ProdBooth VST3/AU Bridge', platform: os.platform() }));
      return;
    }
    if (req.url === '/plugins') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ plugins: scanLocalVstFolders() }));
      return;
    }
    res.writeHead(404);
    res.end('Not found');
  });

  server.listen(PORT, '127.0.0.1', () => {
    const detected = scanLocalVstFolders();
    console.log(`[ProdBooth VST3 Bridge] Listening on http://127.0.0.1:${PORT}`);
    console.log(`[ProdBooth VST3 Bridge] Detected ${detected.length} local VST3/AU plugins.`);
  });
}
