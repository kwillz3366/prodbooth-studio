import React, { useMemo, useRef, useState } from 'react';
import { Play, Plus, Search, Square, X } from 'lucide-react';
import { audioEngine } from '../audio/audioEngine';
import { DEFAULT_808_PARAMS, DEFAULT_SYNTH_PARAMS, LOOP_LIBRARY } from '../data/presets';
import { getExpandedLoopCatalog } from '../data/samplePackGenerator';
import { LoopItem } from '../types/studio';

interface StudioLoopSidebarProps {
  projectBpm: number;
  onAddLoop: (loop: LoopItem) => void;
  onClose: () => void;
}

const CATS = ['All', 'Drums', 'Bass & 808', 'Keys & Chords', 'Synth & Lead', 'Lo-Fi', 'Guitar & Acoustic'] as const;

export const StudioLoopSidebar: React.FC<StudioLoopSidebarProps> = ({
  projectBpm,
  onAddLoop,
  onClose,
}) => {
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<string>('All');
  const [previewId, setPreviewId] = useState<string | null>(null);
  const timerRef = useRef<number | null>(null);

  const catalog = useMemo(() => getExpandedLoopCatalog(LOOP_LIBRARY), []);
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return catalog
      .filter((l) => category === 'All' || l.category === category)
      .filter(
        (l) =>
          !q ||
          l.title.toLowerCase().includes(q) ||
          l.genre.toLowerCase().includes(q) ||
          l.musicalKey.toLowerCase().includes(q)
      )
      .slice(0, 60);
  }, [catalog, category, search]);

  const stopPreview = () => {
    if (timerRef.current) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setPreviewId(null);
  };

  const previewLoop = (loop: LoopItem) => {
    if (previewId === loop.id) {
      stopPreview();
      return;
    }
    stopPreview();
    setPreviewId(loop.id);
    const ctx = audioEngine.ensureContext();
    const dest = audioEngine.getDestination();
    const secPerBeat = 60 / projectBpm;
    const now = ctx.currentTime + 0.04;

    if (loop.drumSteps) {
      const stepSec = secPerBeat / 4;
      for (const ds of loop.drumSteps) {
        for (const s of ds.steps) {
          audioEngine.playDrumHit(ctx, dest, 'trap', ds.voice, now + s * stepSec, 105);
        }
      }
    } else if (loop.notes) {
      for (const n of loop.notes) {
        audioEngine.playInstrumentNote(
          ctx,
          dest,
          loop.instrument === 'drums' ? 'synth' : loop.instrument,
          n.pitch,
          n.velocity,
          now + n.startBeat * secPerBeat,
          n.durationBeats * secPerBeat,
          DEFAULT_SYNTH_PARAMS,
          DEFAULT_808_PARAMS
        );
      }
    }
    timerRef.current = window.setTimeout(() => setPreviewId(null), loop.bars * 4 * secPerBeat * 1000);
  };

  return (
    <aside className="flex w-64 shrink-0 flex-col border-r border-[#252832] bg-[#16181f] text-xs select-none">
      <div className="flex items-center justify-between border-b border-[#232630] bg-[#1b1d25] px-2.5 py-2">
        <span className="text-[11px] font-bold tracking-wide text-zinc-200">
          Sounds & Loops ({catalog.length})
        </span>
        <button
          onClick={onClose}
          className="rounded p-0.5 text-zinc-500 hover:bg-[#262a34] hover:text-white"
          title="Close Sounds Browser"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="space-y-1.5 border-b border-[#232630] p-2">
        <div className="flex items-center gap-1.5 rounded border border-[#282c37] bg-[#101217] px-2 py-1">
          <Search className="h-3 w-3 text-zinc-500" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search loops, genre, key..."
            className="w-full bg-transparent text-[11px] text-zinc-200 placeholder-zinc-500 outline-none"
          />
        </div>
        <select
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          className="w-full rounded border border-[#282c37] bg-[#101217] px-2 py-1 text-[11px] text-zinc-300 outline-none cursor-pointer"
        >
          {CATS.map((c) => (
            <option key={c} value={c} className="bg-zinc-900">
              {c}
            </option>
          ))}
        </select>
      </div>

      <div className="flex-1 overflow-y-auto divide-y divide-[#20232c]">
        {filtered.map((loop) => {
          const isPrev = previewId === loop.id;
          return (
            <div
              key={loop.id}
              className="flex items-center justify-between gap-1.5 px-2.5 py-2 hover:bg-[#1e212a]"
            >
              <button
                onClick={() => previewLoop(loop)}
                className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border transition ${
                  isPrev
                    ? 'border-[#ff922b] bg-[#ff922b] text-zinc-950'
                    : 'border-[#313644] bg-[#232732] text-zinc-300 hover:text-white'
                }`}
                title="Audition Loop"
              >
                {isPrev ? <Square className="h-2.5 w-2.5 fill-current" /> : <Play className="h-2.5 w-2.5 fill-current" />}
              </button>

              <div className="min-w-0 flex-1">
                <div className="truncate text-[11px] font-medium text-zinc-100">{loop.title}</div>
                <div className="truncate text-[9px] text-zinc-500">
                  {loop.genre} · {loop.bpm} BPM · {loop.musicalKey}
                </div>
              </div>

              <button
                onClick={() => onAddLoop(loop)}
                className="flex h-6 shrink-0 items-center gap-0.5 rounded border border-[#323746] bg-[#252934] px-1.5 text-[10px] font-semibold text-zinc-200 hover:border-zinc-500 hover:bg-[#313645]"
                title="Add to Timeline"
              >
                <Plus className="h-3 w-3" /> Add
              </button>
            </div>
          );
        })}
      </div>
    </aside>
  );
};
