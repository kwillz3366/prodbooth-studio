import React, { useMemo, useRef, useState } from 'react';
import { CheckCircle2, Play, Plus, Search, Sparkles, Square } from 'lucide-react';
import { audioEngine } from '../audio/audioEngine';
import { DEFAULT_808_PARAMS, DEFAULT_SYNTH_PARAMS, LOOP_LIBRARY } from '../data/presets';
import { getExpandedLoopCatalog } from '../data/samplePackGenerator';
import { LoopItem } from '../types/studio';

interface LoopLibraryViewProps {
  projectBpm: number;
  onAddLoopToProject: (loop: LoopItem) => void;
}

const CATEGORIES = ['All', 'Drums', 'Bass & 808', 'Keys & Chords', 'Synth & Lead', 'Lo-Fi', 'Guitar & Acoustic'] as const;

export const LoopLibraryView: React.FC<LoopLibraryViewProps> = ({
  projectBpm,
  onAddLoopToProject,
}) => {
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<string>('All');
  const [genreFilter, setGenreFilter] = useState<string>('All');
  const [keyFilter, setKeyFilter] = useState<string>('All');
  const [visibleLimit, setVisibleLimit] = useState(48);
  const [previewingId, setPreviewingId] = useState<string | null>(null);
  const [addedId, setAddedId] = useState<string | null>(null);
  const timerRef = useRef<number | null>(null);

  const catalog = useMemo(() => getExpandedLoopCatalog(LOOP_LIBRARY), []);
  const genres = useMemo(
    () => ['All', ...Array.from(new Set(catalog.map((l) => l.genre))).sort()],
    [catalog]
  );
  const keys = useMemo(
    () => ['All', ...Array.from(new Set(catalog.map((l) => l.musicalKey))).sort()],
    [catalog]
  );

  const stopPreview = () => {
    if (timerRef.current) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setPreviewingId(null);
  };

  const previewLoop = (loop: LoopItem) => {
    if (previewingId === loop.id) {
      stopPreview();
      return;
    }
    stopPreview();
    setPreviewingId(loop.id);

    const ctx = audioEngine.ensureContext();
    const dest = audioEngine.getDestination();
    const secPerBeat = 60 / projectBpm;
    const now = ctx.currentTime + 0.05;

    if (loop.drumSteps) {
      const stepSec = secPerBeat / 4;
      for (const lane of loop.drumSteps) {
        for (const s of lane.steps) {
          audioEngine.playDrumHit(ctx, dest, loop.kitId ?? 'trap', lane.voice, now + s * stepSec, 105);
        }
      }
      timerRef.current = window.setTimeout(() => setPreviewingId(null), secPerBeat * 4 * 1000);
    } else if (loop.notes) {
      let maxEnd = 4;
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
        maxEnd = Math.max(maxEnd, n.startBeat + n.durationBeats);
      }
      timerRef.current = window.setTimeout(
        () => setPreviewingId(null),
        Math.min(8000, maxEnd * secPerBeat * 1000)
      );
    }
  };

  const filtered = catalog.filter((l) => {
    const matchCat = category === 'All' || l.category === category;
    const matchGenre = genreFilter === 'All' || l.genre === genreFilter;
    const matchKey = keyFilter === 'All' || l.musicalKey === keyFilter;
    const q = search.trim().toLowerCase();
    const matchQ =
      !q ||
      l.title.toLowerCase().includes(q) ||
      l.genre.toLowerCase().includes(q) ||
      l.musicalKey.toLowerCase().includes(q) ||
      l.tags.some((t) => t.toLowerCase().includes(q));
    return matchCat && matchGenre && matchKey && matchQ;
  });
  const visibleLoops = filtered.slice(0, visibleLimit);

  return (
    <div className="flex h-full flex-col overflow-auto bg-[#0b0d12] p-4 text-slate-200">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-gradient-to-r from-[#141826] to-[#11141d] p-4">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-base font-bold text-white">Royalty-Free Studio Loop & Sample Vault</h2>
            <span className="rounded-full bg-emerald-500/20 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-300">
              {catalog.length} Royalty-Free Loops • Commercial Rights Included
            </span>
          </div>
          <p className="mt-1 text-xs text-slate-400">
            Showing {visibleLoops.length} of {filtered.length} matching loops synced to your project tempo ({projectBpm} BPM). Audition or drop straight into your timeline.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={genreFilter}
            onChange={(e) => setGenreFilter(e.target.value)}
            className="rounded-lg border border-slate-700 bg-[#0b0d12] px-2.5 py-2 text-xs text-white outline-none"
          >
            {genres.map((g) => (
              <option key={g} value={g}>
                Genre: {g}
              </option>
            ))}
          </select>
          <select
            value={keyFilter}
            onChange={(e) => setKeyFilter(e.target.value)}
            className="rounded-lg border border-slate-700 bg-[#0b0d12] px-2.5 py-2 text-xs text-white outline-none"
          >
            {keys.map((k) => (
              <option key={k} value={k}>
                Key: {k}
              </option>
            ))}
          </select>
          <div className="relative w-full sm:w-64">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search loops, genres, keys..."
              className="w-full rounded-lg border border-slate-700 bg-[#0b0d12] py-2 pl-9 pr-3 text-xs text-white outline-none focus:border-violet-500"
            />
          </div>
        </div>
      </div>

      {/* Category Pills */}
      <div className="mb-4 flex flex-wrap gap-1.5">
        {CATEGORIES.map((c) => (
          <button
            key={c}
            onClick={() => setCategory(c)}
            className={`rounded-full px-3 py-1 text-xs font-medium transition ${
              category === c
                ? 'bg-violet-600 text-white'
                : 'border border-slate-800 bg-[#121622] text-slate-400 hover:text-white'
            }`}
          >
            {c}
          </button>
        ))}
      </div>

      {/* Loop Cards */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
        {visibleLoops.map((loop) => {
          const isPreview = previewingId === loop.id;
          const isAdded = addedId === loop.id;
          return (
            <div
              key={loop.id}
              className="flex flex-col justify-between rounded-xl border border-slate-800 bg-[#121622] p-3.5 transition hover:border-slate-700"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-cyan-400">
                      <span>{loop.genre}</span>
                      <span>•</span>
                      <span>{loop.category}</span>
                    </div>
                    <h3 className="mt-0.5 text-sm font-bold text-white">{loop.title}</h3>
                  </div>
                  <span className="rounded bg-slate-800 px-2 py-0.5 font-mono text-[11px] text-slate-300">
                    {loop.bpm} BPM • {loop.musicalKey}
                  </span>
                </div>

                <div className="mt-2 flex flex-wrap gap-1">
                  {loop.tags.map((t) => (
                    <span
                      key={t}
                      className="rounded bg-[#0b0d12] px-1.5 py-0.5 text-[10px] text-slate-400"
                    >
                      #{t}
                    </span>
                  ))}
                </div>
              </div>

              <div className="mt-3 flex items-center justify-between gap-2 border-t border-slate-800/80 pt-3">
                <button
                  onClick={() => previewLoop(loop)}
                  className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                    isPreview
                      ? 'bg-emerald-500 text-slate-950'
                      : 'border border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700'
                  }`}
                >
                  {isPreview ? <Square className="h-3.5 w-3.5 fill-current" /> : <Play className="h-3.5 w-3.5 fill-current" />}
                  {isPreview ? 'Stop' : 'Audition'}
                </button>

                <button
                  onClick={() => {
                    onAddLoopToProject(loop);
                    setAddedId(loop.id);
                    setTimeout(() => setAddedId(null), 1500);
                  }}
                  className="flex items-center gap-1.5 rounded-lg bg-violet-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-violet-500"
                >
                  {isAdded ? (
                    <>
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-300" /> Added to Timeline!
                    </>
                  ) : (
                    <>
                      <Plus className="h-3.5 w-3.5" /> Add to Studio
                    </>
                  )}
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {filtered.length > visibleLoops.length && (
        <div className="mt-4 flex justify-center">
          <button
            onClick={() => setVisibleLimit((v) => v + 48)}
            className="rounded-lg border border-slate-700 bg-[#121622] px-4 py-2 text-xs font-semibold text-cyan-300 hover:border-cyan-500"
          >
            Load More Loops ({filtered.length - visibleLoops.length} remaining)
          </button>
        </div>
      )}

      <div className="mt-4 flex items-center gap-2 rounded-lg border border-violet-500/20 bg-violet-500/5 px-3 py-2 text-xs text-slate-400">
        <Sparkles className="h-4 w-4 text-violet-400 shrink-0" />
        <span>
          All loops are tempo-synced to {projectBpm} BPM. Click <strong>Audition</strong> to preview in real time or <strong>Add to Studio</strong> to drop straight onto your arrangement.
        </span>
      </div>
    </div>
  );
};
