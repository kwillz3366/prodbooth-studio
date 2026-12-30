import { DrumVoice, InstrumentType, LoopItem, MidiNote } from '../types/studio';

const PACK_GENRES = [
  { genre: 'Trap', kit: 'trap', bpm: 140, inst: 'pad' as InstrumentType, bass: '808' as InstrumentType },
  { genre: 'UK Drill', kit: 'trap', bpm: 142, inst: 'piano' as InstrumentType, bass: '808' as InstrumentType },
  { genre: 'Afrobeats', kit: 'afrobeats', bpm: 108, inst: 'guitar' as InstrumentType, bass: 'bass' as InstrumentType },
  { genre: 'Lo-Fi', kit: 'lofi', bpm: 84, inst: 'lofi' as InstrumentType, bass: 'bass' as InstrumentType },
  { genre: 'Deep House', kit: 'house', bpm: 124, inst: 'epiano' as InstrumentType, bass: 'synth' as InstrumentType },
  { genre: 'R&B', kit: 'lofi', bpm: 92, inst: 'epiano' as InstrumentType, bass: '808' as InstrumentType },
  { genre: 'Boom Bap', kit: 'boombap', bpm: 90, inst: 'piano' as InstrumentType, bass: 'bass' as InstrumentType },
  { genre: 'Synthwave', kit: 'house', bpm: 112, inst: 'lead' as InstrumentType, bass: 'synth' as InstrumentType },
  { genre: 'Pop', kit: 'house', bpm: 118, inst: 'guitar' as InstrumentType, bass: 'bass' as InstrumentType },
] as const;

const ROOT_KEYS = [
  { name: 'C Min', root: 60, minor: true },
  { name: 'D Min', root: 62, minor: true },
  { name: 'E Min', root: 64, minor: true },
  { name: 'F Min', root: 65, minor: true },
  { name: 'G Min', root: 67, minor: true },
  { name: 'A Min', root: 69, minor: true },
  { name: 'C Maj', root: 60, minor: false },
  { name: 'F Maj', root: 65, minor: false },
  { name: 'G Maj', root: 67, minor: false },
] as const;

const ADJECTIVES = [
  'Midnight',
  'Neon',
  'Velvet',
  'Chrome',
  'Sunset',
  'Golden',
  'Crystal',
  'Analog',
  'Obsidian',
  'Skyline',
];

const NOUNS = [
  'Bounce',
  'Pocket',
  'Tape',
  'Glow',
  'Wave',
  'Pulse',
  'Horizon',
  'Drift',
  'Crown',
  'Echo',
];

const DRUM_GROOVES: Array<{ label: string; lanes: { voice: DrumVoice; steps: number[] }[] }> = [
  {
    label: 'Hard Trap Groove',
    lanes: [
      { voice: 'kick', steps: [0, 3, 6, 10, 14] },
      { voice: 'snare', steps: [4, 12] },
      { voice: 'hihat_closed', steps: [0, 1, 2, 4, 6, 7, 8, 9, 10, 12, 13, 14, 15] },
    ],
  },
  {
    label: 'Syncopated Afrobeats',
    lanes: [
      { voice: 'kick', steps: [0, 3, 6, 8, 11, 14] },
      { voice: 'clap', steps: [4, 12] },
      { voice: 'perc', steps: [2, 5, 7, 10, 13, 15] },
    ],
  },
  {
    label: 'Four-on-the-Floor Club',
    lanes: [
      { voice: 'kick', steps: [0, 4, 8, 12] },
      { voice: 'clap', steps: [4, 12] },
      { voice: 'hihat_open', steps: [2, 6, 10, 14] },
      { voice: 'hihat_closed', steps: [0, 1, 3, 4, 5, 7, 8, 9, 11, 12, 13, 15] },
    ],
  },
  {
    label: 'Dusty Boom Bap',
    lanes: [
      { voice: 'kick', steps: [0, 2, 7, 10, 15] },
      { voice: 'snare', steps: [4, 12] },
      { voice: 'hihat_closed', steps: [0, 2, 4, 6, 8, 10, 12, 14] },
    ],
  },
];

function buildChordNotes(root: number, minor: boolean, variant: number): MidiNote[] {
  const third = minor ? 3 : 4;
  const sixth = minor ? 8 : 9;
  const prog =
    variant % 2 === 0
      ? [0, 5, 7, 0]
      : [0, sixth - 12, 5, 7];
  const notes: MidiNote[] = [];
  for (let bar = 0; bar < 4; bar++) {
    const r = root + prog[bar];
    const s = bar * 4;
    [r, r + third, r + 7, r + 10].forEach((p, idx) => {
      notes.push({
        id: `ln-c-${root}-${variant}-${bar}-${idx}`,
        pitch: p,
        startBeat: s + (variant % 3 === 2 ? idx * 0.12 : 0),
        durationBeats: 3.5,
        velocity: 78 + (idx % 2) * 8,
      });
    });
  }
  return notes;
}

function buildBassNotes(root: number, variant: number): MidiNote[] {
  const b = root - 24;
  const offsets = variant % 2 === 0 ? [0, 0, 5, 7] : [0, 3, 5, -2];
  const notes: MidiNote[] = [];
  for (let bar = 0; bar < 4; bar++) {
    const p = b + offsets[bar];
    const s = bar * 4;
    notes.push(
      { id: `ln-b-${root}-${variant}-${bar}-0`, pitch: p, startBeat: s, durationBeats: 1.5, velocity: 112 },
      { id: `ln-b-${root}-${variant}-${bar}-1`, pitch: p, startBeat: s + 2.25, durationBeats: 1.25, velocity: 102 },
      { id: `ln-b-${root}-${variant}-${bar}-2`, pitch: p + 7, startBeat: s + 3.5, durationBeats: 0.45, velocity: 96 }
    );
  }
  return notes;
}

function buildLeadNotes(root: number, minor: boolean, variant: number): MidiNote[] {
  const scale = minor ? [0, 2, 3, 5, 7, 8, 10, 12] : [0, 2, 4, 5, 7, 9, 11, 12];
  const notes: MidiNote[] = [];
  for (let i = 0; i < 8; i++) {
    const deg = scale[(i * (variant + 1) + variant) % scale.length];
    notes.push({
      id: `ln-l-${root}-${variant}-${i}`,
      pitch: root + 12 + deg,
      startBeat: i * 1.0,
      durationBeats: 0.75,
      velocity: 88 - (i % 3) * 6,
    });
  }
  return notes;
}

let cachedCatalog: LoopItem[] | null = null;

export function getExpandedLoopCatalog(baseLibrary: LoopItem[]): LoopItem[] {
  if (cachedCatalog) return cachedCatalog;

  const generated: LoopItem[] = [];
  let idx = 0;

  for (const g of PACK_GENRES) {
    for (const k of ROOT_KEYS) {
      for (let v = 0; v < 6; v++) {
        const adj = ADJECTIVES[(idx + v) % ADJECTIVES.length];
        const noun = NOUNS[(idx * 3 + v) % NOUNS.length];
        const catChoice = idx % 5;
        idx++;

        if (catChoice === 0) {
          const groove = DRUM_GROOVES[(idx + v) % DRUM_GROOVES.length];
          generated.push({
            id: `pack-drm-${idx}`,
            title: `${adj} ${noun} Drums`,
            genre: g.genre,
            category: 'Drums',
            bpm: g.bpm,
            musicalKey: k.name,
            bars: 2,
            instrument: 'drums',
            kitId: g.kit,
            drumSteps: groove.lanes,
            tags: [g.genre.toLowerCase(), 'drums', 'royalty-free'],
          });
        } else if (catChoice === 1) {
          generated.push({
            id: `pack-bas-${idx}`,
            title: `${adj} ${noun} ${g.bass === '808' ? '808' : 'Bass'}`,
            genre: g.genre,
            category: 'Bass & 808',
            bpm: g.bpm,
            musicalKey: k.name,
            bars: 4,
            instrument: g.bass,
            notes: buildBassNotes(k.root, v),
            tags: [g.genre.toLowerCase(), '808', 'bass'],
          });
        } else if (catChoice === 2) {
          const cat = g.genre === 'Lo-Fi' ? 'Lo-Fi' : 'Keys & Chords';
          generated.push({
            id: `pack-key-${idx}`,
            title: `${adj} ${noun} Chords`,
            genre: g.genre,
            category: cat,
            bpm: g.bpm,
            musicalKey: k.name,
            bars: 4,
            instrument: g.inst,
            notes: buildChordNotes(k.root, k.minor, v),
            tags: [g.genre.toLowerCase(), 'chords', k.name.toLowerCase()],
          });
        } else if (catChoice === 3) {
          generated.push({
            id: `pack-syn-${idx}`,
            title: `${adj} ${noun} Hook`,
            genre: g.genre,
            category: 'Synth & Lead',
            bpm: g.bpm,
            musicalKey: k.name,
            bars: 2,
            instrument: 'synth',
            notes: buildLeadNotes(k.root, k.minor, v),
            tags: [g.genre.toLowerCase(), 'melody', 'lead'],
          });
        } else {
          generated.push({
            id: `pack-gtr-${idx}`,
            title: `${adj} ${noun} Pluck`,
            genre: g.genre,
            category: 'Guitar & Acoustic',
            bpm: g.bpm,
            musicalKey: k.name,
            bars: 4,
            instrument: 'guitar',
            notes: buildChordNotes(k.root, k.minor, v + 1),
            tags: [g.genre.toLowerCase(), 'guitar', 'pluck'],
          });
        }
      }
    }
  }

  cachedCatalog = [...baseLibrary, ...generated];
  return cachedCatalog;
}
