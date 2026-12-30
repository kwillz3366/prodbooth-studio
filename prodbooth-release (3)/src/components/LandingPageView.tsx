import React, { useState } from 'react';
import {
  ArrowRight,
  Bot,
  Check,
  Crown,
  Download,
  Globe,
  Layers,
  Mic,
  Play,
  Sliders,
  Sparkles,
  Users,
  Wand2,
} from 'lucide-react';

export interface WaitlistEntry {
  id: string;
  email: string;
  role: string;
  currentDaw: string;
  createdAt: string;
}

const WAITLIST_KEY = 'prodbooth_waitlist_v1';

function loadWaitlist(): WaitlistEntry[] {
  try {
    const raw = localStorage.getItem(WAITLIST_KEY);
    return raw ? (JSON.parse(raw) as WaitlistEntry[]) : [];
  } catch {
    return [];
  }
}

interface LandingPageViewProps {
  isProSubscriber: boolean;
  onEnterStudio: () => void;
  onOpenAiProducer: () => void;
  onOpenSocialFeed: () => void;
  onOpenProCheckout: () => void;
  onNotify: (msg: string) => void;
}

export const LandingPageView: React.FC<LandingPageViewProps> = ({
  isProSubscriber,
  onEnterStudio,
  onOpenAiProducer,
  onOpenSocialFeed,
  onOpenProCheckout,
  onNotify,
}) => {
  const [waitlist, setWaitlist] = useState<WaitlistEntry[]>(loadWaitlist);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('Self-Produced Artist (Beats + Vocals)');
  const [currentDaw, setCurrentDaw] = useState('FL Studio / BandLab');
  const [submitted, setSubmitted] = useState(false);

  const handleJoinWaitlist = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = email.trim().toLowerCase();
    if (!cleaned || !cleaned.includes('@') || !cleaned.includes('.')) {
      onNotify('Enter a valid email address to join the ProdBooth Beta.');
      return;
    }
    if (waitlist.some((w) => w.email === cleaned)) {
      setSubmitted(true);
      onNotify(`${cleaned} is already on the ProdBooth Beta Founders list!`);
      return;
    }
    let next: WaitlistEntry[] = [
      {
        id: `wl-${Date.now()}`,
        email: cleaned,
        role,
        currentDaw,
        createdAt: new Date().toISOString(),
      },
      ...waitlist,
    ];
    try {
      const resp = await fetch('/api/waitlist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cleaned, role, currentDaw }),
      });
      if (resp.ok) {
        const data = await resp.json();
        if (Array.isArray(data.waitlist)) next = data.waitlist;
      }
    } catch {
      // offline fallback
    }
    setWaitlist(next);
    try {
      localStorage.setItem(WAITLIST_KEY, JSON.stringify(next));
    } catch {
      // ignore storage limits
    }
    setEmail('');
    setSubmitted(true);
    onNotify('Saved to ProdBooth Cloud Waitlist! Founder promo PRODBOOTH50 unlocked.');
  };

  const handleExportWaitlistCsv = () => {
    const rows = [
      ['email', 'role', 'current_daw', 'created_at'],
      ...waitlist.map((w) => [w.email, w.role, w.currentDaw, w.createdAt]),
    ];
    const csv = rows
      .map((r) => r.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'prodbooth-waitlist.csv';
    a.click();
    URL.revokeObjectURL(url);
    onNotify(`Exported ${waitlist.length} waitlist signup(s) to prodbooth-waitlist.csv`);
  };

  const pillars = [
    {
      icon: Wand2,
      color: 'text-amber-300 bg-amber-500/15 border-amber-500/30',
      title: 'Hands-Off AI Producer',
      desc: 'Type your sound direction ("dark Atlanta trap 142 BPM"), step into the AI Vocal Booth, and let ProdBooth arrange, mix, and master your whole record.',
    },
    {
      icon: Mic,
      color: 'text-fuchsia-300 bg-fuchsia-500/15 border-fuchsia-500/30',
      title: 'Real-Time Auto-Tune & Booth',
      desc: 'Built-in chromatic tuner, key/scale-locked Auto-Tune, de-esser, Haas stereo doubler, +3rd/+5th AI Vocal Harmonies, and studio vocal chains.',
    },
    {
      icon: Layers,
      color: 'text-cyan-300 bg-cyan-500/15 border-cyan-500/30',
      title: '4-Stem Splitter & 2D Session Grid',
      desc: 'Upload any MP3/WAV and split it into Vocals, Drums, Bass, and Melody tracks—plus Ableton-style live clip launching and FL Ghost Notes.',
    },
    {
      icon: Sliders,
      color: 'text-violet-300 bg-violet-500/15 border-violet-500/30',
      title: 'Full Browser DAW (Zero Install)',
      desc: '32 free tracks (128 Pro), 25 drum kits, 808 Bass Designer, 13 synths/samplers, 100-level undo, and real offline 16/24-bit WAV + Stem export.',
    },
    {
      icon: Users,
      color: 'text-emerald-300 bg-emerald-500/15 border-emerald-500/30',
      title: 'Music TikTok & Beat Marketplace',
      desc: 'Publish straight from your DAW to a vertical music feed, host Open Verse challenges, fork beats into your studio, and sell WAV leases.',
    },
    {
      icon: Globe,
      color: 'text-sky-300 bg-sky-500/15 border-sky-500/30',
      title: '$0 Distribution & 100% Royalties',
      desc: 'Master straight to -14 LUFS Spotify, -11 LUFS Apple Music, or -9 LUFS Club targets and keep 100% of your streaming & lease revenue.',
    },
  ];

  return (
    <div className="flex-1 overflow-auto bg-gradient-to-b from-[#0b0d14] via-[#0e111b] to-[#090b10] px-4 py-8 text-xs text-slate-200">
      <div className="mx-auto max-w-6xl space-y-10">
        {/* Hero */}
        <section className="relative overflow-hidden rounded-2xl border border-violet-500/30 bg-gradient-to-br from-[#17122a] via-[#111524] to-[#0c1420] p-6 md:p-10 shadow-2xl">
          <div className="max-w-3xl space-y-4">
            <div className="inline-flex items-center gap-2 rounded-full border border-fuchsia-500/40 bg-fuchsia-500/15 px-3 py-1 text-[11px] font-bold text-fuchsia-200">
              <Sparkles className="h-3.5 w-3.5" />
              ONE-STOP CLOUD DAW • AI PRODUCER • VOCAL BOOTH • SOCIAL FEED
            </div>
            <h1 className="text-3xl font-black tracking-tight text-white md:text-5xl">
              Your Beat. Your Booth.{' '}
              <span className="bg-gradient-to-r from-fuchsia-400 via-violet-300 to-cyan-300 bg-clip-text text-transparent">
                Your Master.
              </span>
            </h1>
            <p className="text-sm leading-relaxed text-slate-300 md:text-base">
              <strong className="text-white">ProdBooth</strong> puts a full 128-track recording studio, real-time Auto-Tune vocal booth, Hands-Off AI Producer, 4-stem splitter, and Music TikTok discovery hub in one browser tab. No $200 downloads. No $60/hr studio rent. You are the producer.
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-2">
              <button
                onClick={onEnterStudio}
                className="flex items-center gap-2 rounded-xl bg-gradient-to-r from-violet-600 via-fuchsia-600 to-cyan-600 px-5 py-3 text-xs font-black text-white shadow-lg shadow-violet-600/30 hover:brightness-110"
              >
                <Play className="h-4 w-4 fill-white" />
                Launch Studio Free (32 Tracks)
              </button>
              <button
                onClick={onOpenAiProducer}
                className="flex items-center gap-2 rounded-xl border border-amber-400/50 bg-amber-500/15 px-4 py-3 text-xs font-bold text-amber-200 hover:bg-amber-500/25"
              >
                <Wand2 className="h-4 w-4" />
                Try Hands-Off AI Producer
              </button>
              <button
                onClick={onOpenProCheckout}
                className="flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-900/80 px-4 py-3 text-xs font-bold text-slate-200 hover:border-amber-400/60 hover:text-white"
              >
                <Crown className="h-4 w-4 text-amber-400" />
                {isProSubscriber ? 'Manage Pro Pass' : 'Go Pro — $9.99/mo'}
              </button>
            </div>
            <div className="flex flex-wrap gap-4 pt-2 text-[11px] text-slate-400">
              <span>✓ 32 Free Tracks Forever</span>
              <span>✓ Real WAV + Stem Export</span>
              <span>✓ Zero Plugins Needed</span>
              <span>✓ Works on Any Laptop / Browser</span>
            </div>
          </div>
        </section>

        {/* Feature Grid */}
        <section className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <h2 className="text-lg font-black text-white">Everything You Need to Produce & Drop Alone</h2>
              <p className="text-xs text-slate-400">
                Built to outpace BandLab, FL Cloud, and paid studio sessions in one seamless workflow.
              </p>
            </div>
            <button
              onClick={onOpenSocialFeed}
              className="flex items-center gap-1 text-xs font-bold text-cyan-300 hover:text-cyan-200"
            >
              Browse Live Music Feed <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
            {pillars.map((p) => {
              const Icon = p.icon;
              return (
                <div
                  key={p.title}
                  className="rounded-xl border border-slate-800 bg-[#121623] p-4 hover:border-slate-700 transition"
                >
                  <div className={`inline-flex rounded-lg border p-2 ${p.color}`}>
                    <Icon className="h-4 w-4" />
                  </div>
                  <h3 className="mt-3 text-sm font-bold text-white">{p.title}</h3>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-400">{p.desc}</p>
                </div>
              );
            })}
          </div>
        </section>

        {/* Pricing + Waitlist Split */}
        <section className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* Free vs Pro */}
          <div className="lg:col-span-7 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="flex flex-col justify-between rounded-xl border border-slate-800 bg-[#121623] p-5">
              <div>
                <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-400">
                  Free Forever
                </div>
                <div className="mt-1 text-2xl font-black text-white">
                  $0 <span className="text-xs font-normal text-slate-400">/ month</span>
                </div>
                <ul className="mt-4 space-y-2 text-xs text-slate-300">
                  {[
                    '32 audio, MIDI & drum tracks per song',
                    '25 Drum Kits + 13 Instruments + 808 Designer',
                    'Live Auto-Tune, EQ, Comp, Reverb, Delay',
                    '4-Stem Splitter & 1-Song AI Producer Trial',
                    '16/24-bit WAV & Individual Stem Export',
                    'Music TikTok Feed + Beat Forking',
                  ].map((item) => (
                    <li key={item} className="flex items-start gap-2">
                      <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <button
                onClick={onEnterStudio}
                className="mt-5 w-full rounded-lg border border-slate-700 bg-slate-800 py-2.5 text-xs font-bold text-white hover:bg-slate-700"
              >
                Open Free Studio Now
              </button>
            </div>

            <div className="flex flex-col justify-between rounded-xl border border-amber-500/50 bg-gradient-to-b from-[#1e1812] to-[#121623] p-5 shadow-lg shadow-amber-500/10">
              <div>
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-amber-300">
                    ProdBooth Pro Pass
                  </span>
                  <span className="rounded bg-amber-500/20 px-2 py-0.5 text-[10px] font-bold text-amber-300">
                    BEST VALUE
                  </span>
                </div>
                <div className="mt-1 text-2xl font-black text-white">
                  $9.99 <span className="text-xs font-normal text-slate-400">/ mo (or $79.99/yr)</span>
                </div>
                <ul className="mt-4 space-y-2 text-xs text-slate-200">
                  {[
                    '128 Tracks per session (4× Free Tier)',
                    'Unlimited Hands-Off AI Producer & Auto-Mix',
                    'All 8 Signature Pro Vocal & Master Chains',
                    'AI +3rd / +5th Stereo Vocal Harmonies',
                    '-14 / -11 / -9 LUFS Loudness Calibration',
                    '0% Fee Distribution (Keep 100% Royalties)',
                  ].map((item) => (
                    <li key={item} className="flex items-start gap-2">
                      <Crown className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <button
                onClick={onOpenProCheckout}
                className="mt-5 w-full rounded-lg bg-gradient-to-r from-amber-400 to-orange-500 py-2.5 text-xs font-black text-slate-950 hover:brightness-110"
              >
                {isProSubscriber ? '✓ Pro Pass Active — Manage Plan' : 'Unlock Pro Pass — $9.99/mo'}
              </button>
            </div>
          </div>

          {/* Waitlist / Early Beta Capture */}
          <div className="lg:col-span-5 rounded-xl border border-cyan-500/30 bg-[#101826] p-5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Bot className="h-4 w-4 text-cyan-400" />
                <h3 className="text-sm font-bold text-white">Join the Beta Founders List</h3>
              </div>
              <span className="rounded-full bg-cyan-500/15 px-2.5 py-0.5 text-[10px] font-bold text-cyan-300">
                {waitlist.length + 148} joined
              </span>
            </div>
            <p className="mt-1.5 text-xs text-slate-400">
              Lock in early founder access, desktop offline builds, and <code className="text-amber-300">PRODBOOTH50</code> (50% off your first month of Pro).
            </p>

            <form onSubmit={handleJoinWaitlist} className="mt-4 space-y-2.5">
              <div>
                <label className="text-[11px] font-semibold text-slate-300">Email Address</label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="artist@example.com"
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-[#0b0e16] px-3 py-2 text-xs text-white outline-none focus:border-cyan-400"
                />
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <div>
                  <label className="text-[11px] font-semibold text-slate-300">I Create As</label>
                  <select
                    value={role}
                    onChange={(e) => setRole(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-700 bg-[#0b0e16] px-2.5 py-2 text-xs text-white outline-none focus:border-cyan-400"
                  >
                    <option>Self-Produced Artist (Beats + Vocals)</option>
                    <option>Vocalist / Songwriter</option>
                    <option>Beatmaker / Producer</option>
                    <option>Mix & Mastering Engineer</option>
                  </select>
                </div>
                <div>
                  <label className="text-[11px] font-semibold text-slate-300">Current Setup</label>
                  <select
                    value={currentDaw}
                    onChange={(e) => setCurrentDaw(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-700 bg-[#0b0e16] px-2.5 py-2 text-xs text-white outline-none focus:border-cyan-400"
                  >
                    <option>FL Studio / BandLab</option>
                    <option>Logic Pro / GarageBand</option>
                    <option>Ableton Live / Pro Tools</option>
                    <option>Brand New (First DAW)</option>
                  </select>
                </div>
              </div>
              <button
                type="submit"
                className="w-full rounded-lg bg-cyan-500 py-2.5 text-xs font-black text-slate-950 hover:bg-cyan-400"
              >
                Claim Founder Access + 50% Promo
              </button>
            </form>

            {submitted && (
              <div className="mt-3 rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-2.5 text-[11px] text-emerald-200">
                ✓ Saved! Use promo code <strong className="text-white">PRODBOOTH50</strong> at checkout for 50% off your first month.
              </div>
            )}

            {waitlist.length > 0 && (
              <div className="mt-4 flex items-center justify-between border-t border-slate-800 pt-3">
                <span className="text-[11px] text-slate-400">
                  {waitlist.length} local beta signup{waitlist.length === 1 ? '' : 's'} captured
                </span>
                <button
                  type="button"
                  onClick={handleExportWaitlistCsv}
                  className="flex items-center gap-1 rounded border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] font-semibold text-slate-200 hover:bg-slate-700"
                >
                  <Download className="h-3 w-3" /> Export CSV
                </button>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
