import { MidiNote, StudioProject } from '../types/studio';

function writeUint32BE(val: number): number[] {
  return [(val >>> 24) & 0xff, (val >>> 16) & 0xff, (val >>> 8) & 0xff, val & 0xff];
}

function writeUint16BE(val: number): number[] {
  return [(val >>> 8) & 0xff, val & 0xff];
}

function writeVlq(val: number): number[] {
  let v = Math.max(0, Math.floor(val));
  const bytes = [v & 0x7f];
  while ((v >>= 7) > 0) {
    bytes.push((v & 0x7f) | 0x80);
  }
  return bytes.reverse();
}

function buildTrackChunk(events: Array<{ tick: number; bytes: number[] }>): number[] {
  const sorted = [...events].sort((a, b) => a.tick - b.tick);
  const body: number[] = [];
  let prevTick = 0;
  for (const ev of sorted) {
    const delta = Math.max(0, Math.round(ev.tick - prevTick));
    prevTick = Math.round(ev.tick);
    body.push(...writeVlq(delta), ...ev.bytes);
  }
  // End of Track meta event
  body.push(0x00, 0xff, 0x2f, 0x00);
  return [0x4d, 0x54, 0x72, 0x6b, ...writeUint32BE(body.length), ...body];
}

export function exportNotesToMidiBlob(
  notes: MidiNote[],
  bpm = 120,
  trackName = 'ProdBooth MIDI'
): Blob {
  const ppq = 480;
  const usPerBeat = Math.round(60_000_000 / Math.max(30, Math.min(300, bpm)));
  const nameBytes = Array.from(new TextEncoder().encode(trackName.slice(0, 60)));

  const events: Array<{ tick: number; bytes: number[] }> = [
    {
      tick: 0,
      bytes: [
        0xff,
        0x51,
        0x03,
        (usPerBeat >>> 16) & 0xff,
        (usPerBeat >>> 8) & 0xff,
        usPerBeat & 0xff,
      ],
    },
    {
      tick: 0,
      bytes: [0xff, 0x03, ...writeVlq(nameBytes.length), ...nameBytes],
    },
  ];

  for (const n of notes) {
    const startTick = Math.max(0, Math.round(n.startBeat * ppq));
    const endTick = Math.max(startTick + 12, Math.round((n.startBeat + n.durationBeats) * ppq));
    const pitch = Math.max(0, Math.min(127, Math.round(n.pitch)));
    const vel = Math.max(1, Math.min(127, Math.round(n.velocity || 100)));
    events.push({ tick: startTick, bytes: [0x90, pitch, vel] });
    events.push({ tick: endTick, bytes: [0x80, pitch, 0] });
  }

  const trkChunk = buildTrackChunk(events);
  const header = [
    0x4d, 0x54, 0x68, 0x64, // MThd
    ...writeUint32BE(6),
    ...writeUint16BE(0), // Format 0
    ...writeUint16BE(1), // 1 track
    ...writeUint16BE(ppq),
  ];

  return new Blob([new Uint8Array([...header, ...trkChunk])], { type: 'audio/midi' });
}

export function exportProjectToMidiBlob(project: StudioProject): Blob {
  const ppq = 480;
  const usPerBeat = Math.round(60_000_000 / Math.max(30, Math.min(300, project.bpm)));
  const trackChunks: number[][] = [];

  // Track 0: Tempo & Time Signature map
  trackChunks.push(
    buildTrackChunk([
      {
        tick: 0,
        bytes: [
          0xff,
          0x51,
          0x03,
          (usPerBeat >>> 16) & 0xff,
          (usPerBeat >>> 8) & 0xff,
          usPerBeat & 0xff,
        ],
      },
    ])
  );

  let ch = 0;
  for (const trk of project.tracks) {
    const midiClips = trk.clips.filter((c) => c.kind === 'midi' && c.notes && c.notes.length > 0);
    if (midiClips.length === 0) continue;
    const channel = trk.instrument === 'drums' ? 9 : ch % 15;
    if (channel !== 9) ch++;

    const nameBytes = Array.from(new TextEncoder().encode(trk.name.slice(0, 60)));
    const evs: Array<{ tick: number; bytes: number[] }> = [
      { tick: 0, bytes: [0xff, 0x03, ...writeVlq(nameBytes.length), ...nameBytes] },
    ];

    for (const clip of midiClips) {
      for (const n of clip.notes ?? []) {
        const sTick = Math.max(0, Math.round((clip.startBeat + n.startBeat) * ppq));
        const eTick = Math.max(sTick + 12, Math.round((clip.startBeat + n.startBeat + n.durationBeats) * ppq));
        const pitch = Math.max(0, Math.min(127, Math.round(n.pitch)));
        const vel = Math.max(1, Math.min(127, Math.round(n.velocity || 100)));
        evs.push({ tick: sTick, bytes: [0x90 | channel, pitch, vel] });
        evs.push({ tick: eTick, bytes: [0x80 | channel, pitch, 0] });
      }
    }
    trackChunks.push(buildTrackChunk(evs));
  }

  const header = [
    0x4d, 0x54, 0x68, 0x64,
    ...writeUint32BE(6),
    ...writeUint16BE(1), // Format 1 multi-track
    ...writeUint16BE(trackChunks.length),
    ...writeUint16BE(ppq),
  ];

  const flat: number[] = [...header];
  for (const chunk of trackChunks) flat.push(...chunk);
  return new Blob([new Uint8Array(flat)], { type: 'audio/midi' });
}

export interface ParsedMidiTrack {
  name: string;
  notes: MidiNote[];
}

export function parseMidiBytes(bytes: Uint8Array): { bpm: number; tracks: ParsedMidiTrack[] } {
  if (bytes.length < 14) throw new Error('Invalid MIDI file');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const magic = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
  if (magic !== 'MThd') throw new Error('Missing MThd MIDI header');

  const headerLen = view.getUint32(4, false);
  const numTracks = view.getUint16(10, false);
  const division = view.getUint16(12, false);
  const ppq = (division & 0x8000) === 0 ? Math.max(24, division) : 480;

  let offset = 8 + headerLen;
  let detectedBpm = 120;
  const parsedTracks: ParsedMidiTrack[] = [];

  for (let t = 0; t < numTracks && offset + 8 <= bytes.length; t++) {
    const trkMagic = String.fromCharCode(bytes[offset], bytes[offset + 1], bytes[offset + 2], bytes[offset + 3]);
    const trkLen = view.getUint32(offset + 4, false);
    offset += 8;
    const end = Math.min(bytes.length, offset + trkLen);
    if (trkMagic !== 'MTrk') {
      offset = end;
      continue;
    }

    let pos = offset;
    let tick = 0;
    let runningStatus = 0;
    let trackName = `MIDI Track ${t + 1}`;
    const activeNotes = new Map<string, { pitch: number; startTick: number; velocity: number }>();
    const notes: MidiNote[] = [];

    const readVlq = (): number => {
      let val = 0;
      while (pos < end) {
        const b = bytes[pos++];
        val = (val << 7) | (b & 0x7f);
        if ((b & 0x80) === 0) break;
      }
      return val;
    };

    while (pos < end) {
      tick += readVlq();
      if (pos >= end) break;
      let status = bytes[pos];
      if (status < 0x80) {
        status = runningStatus;
      } else {
        pos++;
        if (status < 0xf0) runningStatus = status;
      }

      if (status === 0xff) {
        const metaType = bytes[pos++];
        const metaLen = readVlq();
        const metaStart = pos;
        pos = Math.min(end, pos + metaLen);
        if (metaType === 0x51 && metaLen >= 3) {
          const us = (bytes[metaStart] << 16) | (bytes[metaStart + 1] << 8) | bytes[metaStart + 2];
          if (us > 0) detectedBpm = Math.round(60_000_000 / us);
        } else if (metaType === 0x03 && metaLen > 0) {
          trackName = new TextDecoder().decode(bytes.subarray(metaStart, metaStart + metaLen)) || trackName;
        }
        continue;
      }

      if (status === 0xf0 || status === 0xf7) {
        const syxLen = readVlq();
        pos = Math.min(end, pos + syxLen);
        continue;
      }

      const type = status & 0xf0;
      const ch = status & 0x0f;
      if (type === 0xc0 || type === 0xd0) {
        pos++;
        continue;
      }
      const d1 = bytes[pos++] ?? 0;
      const d2 = bytes[pos++] ?? 0;

      if (type === 0x90 && d2 > 0) {
        activeNotes.set(`${ch}:${d1}`, { pitch: d1, startTick: tick, velocity: d2 });
      } else if (type === 0x80 || (type === 0x90 && d2 === 0)) {
        const open = activeNotes.get(`${ch}:${d1}`);
        if (open) {
          activeNotes.delete(`${ch}:${d1}`);
          const startBeat = Number((open.startTick / ppq).toFixed(4));
          const durationBeats = Math.max(0.125, Number(((tick - open.startTick) / ppq).toFixed(4)));
          notes.push({
            id: `mid-${t}-${notes.length}-${Math.random().toString(36).slice(2, 6)}`,
            pitch: open.pitch,
            startBeat,
            durationBeats,
            velocity: open.velocity,
          });
        }
      }
    }

    if (notes.length > 0) {
      parsedTracks.push({ name: trackName, notes });
    }
    offset = end;
  }

  return { bpm: detectedBpm, tracks: parsedTracks };
}
