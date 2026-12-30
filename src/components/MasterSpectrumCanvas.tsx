import React, { useEffect, useRef } from 'react';
import { audioEngine } from '../audio/audioEngine';

interface MasterSpectrumCanvasProps {
  isPlaying: boolean;
  masterLevel: number;
}

export const MasterSpectrumCanvas: React.FC<MasterSpectrumCanvasProps> = ({
  isPlaying,
  masterLevel,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    let raf = 0;
    const draw = () => {
      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          const w = canvas.width;
          const h = canvas.height;
          ctx.clearRect(0, 0, w, h);

          ctx.fillStyle = '#080a0f';
          ctx.fillRect(0, 0, w, h);

          // subtle grid
          ctx.strokeStyle = 'rgba(148,163,184,0.08)';
          ctx.lineWidth = 1;
          for (let y = h * 0.25; y < h; y += h * 0.25) {
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.lineTo(w, y);
            ctx.stroke();
          }

          const binCount = audioEngine.getAnalyserBinCount();
          const data = new Uint8Array(binCount);
          const hasData = audioEngine.getMasterFrequencyData(data);

          const bars = 40;
          const barW = w / bars;
          for (let i = 0; i < bars; i++) {
            const idx = Math.min(binCount - 1, Math.floor((i / bars) * binCount * 0.85));
            const val = hasData && isPlaying ? data[idx] / 255 : 0.04;
            const barH = Math.max(2, val * (h - 4));
            const grad = ctx.createLinearGradient(0, h, 0, h - barH);
            grad.addColorStop(0, '#8b5cf6');
            grad.addColorStop(0.6, '#06b6d4');
            grad.addColorStop(1, '#34d399');
            ctx.fillStyle = grad;
            ctx.fillRect(i * barW + 1, h - barH, Math.max(2, barW - 2), barH);
          }
        }
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [isPlaying]);

  const lufsApprox = masterLevel <= 0.01 ? '-∞' : `${(-28 + masterLevel * 18).toFixed(1)}`;

  return (
    <div className="flex flex-col gap-1">
      <canvas
        ref={canvasRef}
        width={220}
        height={64}
        className="w-full rounded-lg border border-slate-800 bg-[#080a0f]"
      />
      <div className="flex items-center justify-between text-[10px] font-mono text-slate-400">
        <span>FFT SPECTRUM</span>
        <span className="text-emerald-300">~{lufsApprox} LUFS</span>
      </div>
    </div>
  );
};
