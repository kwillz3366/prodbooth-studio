import React, { useState } from 'react';
import { ArrowRight, BookOpen, CheckCircle2, Circle, GraduationCap, PlayCircle, Trophy } from 'lucide-react';

interface AcademyViewProps {
  onJumpToStudioTool: (target: 'sequencer' | 'piano' | 'fx' | 'ai_producer' | 'social' | 'distribute') => void;
}

interface Course {
  id: string;
  title: string;
  level: 'Beginner' | 'Intermediate' | 'Pro';
  duration: string;
  toolTarget: 'sequencer' | 'piano' | 'fx' | 'ai_producer' | 'social' | 'distribute';
  toolLabel: string;
  summary: string;
  lessons: { id: string; title: string; tip: string }[];
}

const COURSES: Course[] = [
  {
    id: 'c-beatmaking',
    title: 'Beatmaking 101: Drums, Swing & 808s',
    level: 'Beginner',
    duration: '12 min',
    toolTarget: 'sequencer',
    toolLabel: 'Open Beat Sequencer & 808',
    summary: 'Master 16/32-step drum pockets, hi-hat rolls with step probability, and tuning 808s to your key.',
    lessons: [
      { id: 'l1', title: '1. Programming a Trap / Boom Bap Kick & Snare Pocket', tip: 'Put snares on steps 5 & 13 (beats 2 & 4), then build bounce with syncopated kicks.' },
      { id: 'l2', title: '2. Using Swing & Step Probability (%) for Human Feel', tip: 'Lower hi-hat probability to 70% on off-beats so your beat stays alive across 8 bars.' },
      { id: 'l3', title: '3. Tuning Your 808 Sub to Your Chord Root Notes', tip: 'Enable Ghost Notes in the Piano Roll so your 808 slides hit the exact root pitch.' },
    ],
  },
  {
    id: 'c-vocals',
    title: 'Phone Mic to Radio-Ready Vocals & Auto-Tune',
    level: 'Beginner',
    duration: '15 min',
    toolTarget: 'fx',
    toolLabel: 'Open Pro Auto-Tune & Vocal Rack',
    summary: 'Record clean vocals anywhere without expensive gear, then dial in Auto-Tune retune speed & clarity.',
    lessons: [
      { id: 'v1', title: '1. Recording Clean Takes & Setting Noise Gate', tip: 'Record 6 inches from your phone mic in a closet/soft room and set Noise Gate around -50 dB.' },
      { id: 'v2', title: '2. Dialing Retune Speed (0ms Robotic vs 30ms Natural)', tip: 'Use 0–5ms for melodic trap hooks, or 25–45ms for natural R&B and pop polish.' },
      { id: 'v3', title: '3. Cutting Mud (100Hz HPF) & Adding Air EQ (+4dB High)', tip: 'Always roll off below 90–100Hz on vocals so they never clash with your 808 or kick.' },
    ],
  },
  {
    id: 'c-mixing',
    title: 'Pro Mixing & Sidechain Mastery',
    level: 'Intermediate',
    duration: '18 min',
    toolTarget: 'fx',
    toolLabel: 'Open Mixing & Mastering Suite',
    summary: 'Learn gain staging, EQ carving, sidechain kick ducking, and hitting -14 LUFS loudness cleanly.',
    lessons: [
      { id: 'm1', title: '1. Sidechain Pump: Making Kick & Bass Coexist', tip: 'Turn Sidechain Pump to 35–60% on your 808 or Pad track so the kick punches right through.' },
      { id: 'm2', title: '2. Stereo Width: Panning & Chorus on Hooks', tip: 'Keep Kick, Snare, Bass, and Lead Vocal dead center (Pan 0); pan keys/guitars L15–R20.' },
      { id: 'm3', title: '3. Mastering Bus: Glue Comp & Limiter Ceiling', tip: 'Keep Limiter Ceiling at -1.0 dB so Spotify & Apple Music transcoders never clip your track.' },
    ],
  },
  {
    id: 'c-ai',
    title: 'Hands-Off Production with AI Producer',
    level: 'Beginner',
    duration: '8 min',
    toolTarget: 'ai_producer',
    toolLabel: 'Open AI Producer Mode',
    summary: 'Write clear sound direction prompts so the AI Producer composes, mixes, and masters for you.',
    lessons: [
      { id: 'a1', title: '1. Writing Effective Sound Direction Prompts', tip: 'Include Genre + Mood + Bass/Drum character + Vocal Auto-Tune style + Master target.' },
      { id: 'a2', title: '2. Recording Vocals in Hands-Off Artist Booth', tip: 'Use Artist Booth to lay down vocals immediately while AI handles EQ, compression & reverb.' },
    ],
  },
  {
    id: 'c-growth',
    title: 'Music TikTok Growth, Beat Sales & $0 Distribution',
    level: 'Pro',
    duration: '14 min',
    toolTarget: 'social',
    toolLabel: 'Open Music TikTok Feed',
    summary: 'Turn Open Verse challenges, virtual gifts, beat leases, and $0 DSP distribution into recurring income.',
    lessons: [
      { id: 'g1', title: '1. Running Open Verse Challenges to Grow Fans', tip: 'Leave 8 bars open in your arrangement and post with #OpenVerse so vocalists fork & tag you.' },
      { id: 'g2', title: '2. Setting Beat Lease Tiers & Split Sheets', tip: 'Offer $29 MP3, $49 WAV, and split royalties cleanly before releasing to Spotify.' },
    ],
  },
];

export const AcademyView: React.FC<AcademyViewProps> = ({ onJumpToStudioTool }) => {
  const [selectedCourseId, setSelectedCourseId] = useState(COURSES[0].id);
  const [completedLessons, setCompletedLessons] = useState<string[]>(['l1']);

  const course = COURSES.find((c) => c.id === selectedCourseId) ?? COURSES[0];
  const totalLessons = COURSES.reduce((acc, c) => acc + c.lessons.length, 0);
  const progressPct = Math.round((completedLessons.length / totalLessons) * 100);

  const toggleLesson = (id: string) => {
    setCompletedLessons((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  return (
    <div className="grid h-full grid-cols-1 gap-4 overflow-auto bg-[#0b0d12] p-4 text-xs text-slate-200 lg:grid-cols-12">
      {/* Left 4 Cols: Course Catalog */}
      <div className="lg:col-span-4 flex flex-col gap-3">
        <div className="rounded-xl border border-emerald-500/30 bg-gradient-to-r from-[#12201d] to-[#121622] p-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-bold text-white">
              <GraduationCap className="h-5 w-5 text-emerald-400" /> Creator Academy
            </div>
            <span className="flex items-center gap-1 rounded-full bg-emerald-500/20 px-2.5 py-0.5 text-[11px] font-bold text-emerald-300">
              <Trophy className="h-3 w-3" /> {progressPct}% Done
            </span>
          </div>
          <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-800">
            <div className="h-full bg-emerald-400 transition-all" style={{ width: `${progressPct}%` }} />
          </div>
        </div>

        <div className="space-y-2">
          {COURSES.map((c) => {
            const active = c.id === course.id;
            const doneCount = c.lessons.filter((l) => completedLessons.includes(l.id)).length;
            return (
              <button
                key={c.id}
                onClick={() => setSelectedCourseId(c.id)}
                className={`w-full rounded-xl border p-3 text-left transition ${
                  active
                    ? 'border-cyan-400 bg-[#171d2e]'
                    : 'border-slate-800 bg-[#121622] hover:border-slate-700'
                }`}
              >
                <div className="flex items-center justify-between text-[10px]">
                  <span className="rounded bg-violet-500/20 px-1.5 py-0.5 font-semibold text-violet-300">
                    {c.level}
                  </span>
                  <span className="text-slate-400">{c.duration} • {doneCount}/{c.lessons.length}</span>
                </div>
                <div className="mt-1.5 text-sm font-bold text-white">{c.title}</div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Right 8 Cols: Active Course Lessons + 2026 DAW Research Benchmark */}
      <div className="lg:col-span-8 flex flex-col gap-4">
        <div className="rounded-xl border border-slate-800 bg-[#121622] p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-cyan-400">
                <BookOpen className="h-3.5 w-3.5" /> Interactive Training Course
              </div>
              <h2 className="mt-1 text-lg font-bold text-white">{course.title}</h2>
              <p className="mt-1 text-slate-400">{course.summary}</p>
            </div>
            <button
              onClick={() => onJumpToStudioTool(course.toolTarget)}
              className="flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-violet-600 to-cyan-600 px-3.5 py-2 font-bold text-white hover:brightness-110"
            >
              <PlayCircle className="h-4 w-4" /> {course.toolLabel} <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="mt-4 space-y-2.5">
            {course.lessons.map((lesson) => {
              const done = completedLessons.includes(lesson.id);
              return (
                <div
                  key={lesson.id}
                  onClick={() => toggleLesson(lesson.id)}
                  className={`cursor-pointer rounded-xl border p-3.5 transition ${
                    done
                      ? 'border-emerald-500/40 bg-emerald-500/10'
                      : 'border-slate-800 bg-[#0b0d12] hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 font-bold text-white">
                      {done ? (
                        <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
                      ) : (
                        <Circle className="h-4 w-4 text-slate-500 shrink-0" />
                      )}
                      <span>{lesson.title}</span>
                    </div>
                    <span className="text-[10px] text-slate-400">{done ? 'Completed' : 'Click to complete'}</span>
                  </div>
                  <p className="mt-1.5 pl-6 text-slate-300">{lesson.tip}</p>
                </div>
              );
            })}
          </div>
        </div>

        {/* 2026-2027 Top DAW Feature Synthesis Matrix */}
        <div className="rounded-xl border border-slate-800 bg-[#121622] p-4">
          <h3 className="text-xs font-bold uppercase tracking-wider text-amber-300">
            2026–2027 Top DAW Research: Combined Into One Studio
          </h3>
          <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3 text-[11px]">
            {[
              { daw: 'Ableton Live 12', loved: 'Session View Live Clip Launching & Warping', ours: 'Built-in Live Session Clip Launcher Grid' },
              { daw: 'FL Studio 2026', loved: 'Channel Rack, Ghost Notes Piano Roll & Gopher AI', ours: 'Step Sequencer + Ghost Notes + AI Producer' },
              { daw: 'Logic Pro 13', loved: 'AI Session Players, Mastering Assistant & Loops', ours: 'AI Producer + 1-Click Auto-Master + 13 Synths' },
              { daw: 'Fender Studio Pro 8', loved: 'Drag-Drop Workflow, Smart Templates & Pitch Tool', ours: 'Studio Templates + Pro Auto-Tune & Formant FX' },
              { daw: 'BandLab / Social', loved: 'Free Browser/Mobile Access & Forking', ours: 'Music TikTok Feed, Gifts, Beat Sales & $0 DSPs' },
              { daw: 'Cubase 16 / Pro Tools', loved: 'Precision Editing, Stems & Pro Mixing', ours: '32-Track Non-Destructive DAW + Stem WAV Bounce' },
            ].map((row) => (
              <div key={row.daw} className="rounded-lg border border-slate-800 bg-[#0b0d12] p-2.5">
                <div className="font-bold text-white">{row.daw}</div>
                <div className="mt-0.5 text-slate-400">Top feature: {row.loved}</div>
                <div className="mt-1 font-semibold text-emerald-300">✓ Ours: {row.ours}</div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
