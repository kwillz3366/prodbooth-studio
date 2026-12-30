import React from 'react';
import { CheckCircle2, Circle, Mic, Sliders, Sparkles, Upload, Wand2, X } from 'lucide-react';

export interface OnboardingProgress {
  dismissed: boolean;
  beatStep: boolean;
  boothStep: boolean;
  mixStep: boolean;
  dropStep: boolean;
}

interface OnboardingTourProps {
  progress: OnboardingProgress;
  onJumpStep: (step: 'beat' | 'booth' | 'mix' | 'drop') => void;
  onDismiss: () => void;
}

export const OnboardingTour: React.FC<OnboardingTourProps> = ({
  progress,
  onJumpStep,
  onDismiss,
}) => {
  if (progress.dismissed) return null;

  const steps = [
    {
      id: 'beat' as const,
      done: progress.beatStep,
      label: '1. Cook or Prompt Beat',
      hint: 'Beat Grid or AI Producer',
      icon: Wand2,
    },
    {
      id: 'booth' as const,
      done: progress.boothStep,
      label: '2. Step in the Booth',
      hint: 'Record or Check Mic Tuner',
      icon: Mic,
    },
    {
      id: 'mix' as const,
      done: progress.mixStep,
      label: '3. Auto-Tune & Harmonies',
      hint: 'FX Rack + Pro Chains',
      icon: Sliders,
    },
    {
      id: 'drop' as const,
      done: progress.dropStep,
      label: '4. Master & Drop',
      hint: 'Export WAV or Post to Feed',
      icon: Upload,
    },
  ];

  const completed = steps.filter((s) => s.done).length;

  return (
    <div className="border-b border-violet-500/30 bg-gradient-to-r from-[#141126] via-[#111728] to-[#0f1922] px-3 py-1.5 text-[11px]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1 rounded-full bg-violet-500/20 px-2 py-0.5 font-bold text-violet-200">
            <Sparkles className="h-3 w-3 text-fuchsia-400" />
            Quickstart ({completed}/4)
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            {steps.map((s) => {
              const Icon = s.icon;
              return (
                <button
                  key={s.id}
                  onClick={() => onJumpStep(s.id)}
                  title={s.hint}
                  className={`flex items-center gap-1.5 rounded-md border px-2 py-1 font-semibold transition ${
                    s.done
                      ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200'
                      : 'border-slate-700/80 bg-slate-900/70 text-slate-300 hover:border-violet-400 hover:text-white'
                  }`}
                >
                  {s.done ? (
                    <CheckCircle2 className="h-3 w-3 text-emerald-400" />
                  ) : (
                    <Circle className="h-3 w-3 text-slate-500" />
                  )}
                  <Icon className="h-3 w-3 opacity-80" />
                  <span>{s.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <button
          onClick={onDismiss}
          className="flex items-center gap-1 rounded px-2 py-0.5 text-[10px] text-slate-400 hover:bg-slate-800 hover:text-white"
          title="Hide Quickstart Bar"
        >
          <X className="h-3 w-3" /> Hide
        </button>
      </div>
    </div>
  );
};
