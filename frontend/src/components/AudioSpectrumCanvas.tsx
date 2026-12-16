import React, { useEffect, useRef } from "react";

interface AudioSpectrumCanvasProps {
  isSpeaking: boolean;
  isListening: boolean;
  micLevel: number; // 0..100 live mic energy
  initials: string;
  size?: number;
}

/**
 * GPU-friendly high-DPI 60fps canvas visualizer rendering a radial frequency ring
 * and waveform halo around the Principal Engineer avatar.
 */
export const AudioSpectrumCanvas: React.FC<AudioSpectrumCanvasProps> = ({
  isSpeaking,
  isListening,
  micLevel,
  initials,
  size = 116,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef({ isSpeaking, isListening, micLevel });

  useEffect(() => {
    stateRef.current = { isSpeaking, isListening, micLevel };
  }, [isSpeaking, isListening, micLevel]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    ctx.scale(dpr, dpr);

    let rafId = 0;
    const bars = 36;
    const phases = Array.from({ length: bars }, (_, i) => i * 0.42);
    const smoothed = new Float32Array(bars);

    const draw = (timeMs: number) => {
      const { isSpeaking: spk, isListening: lst, micLevel: lvl } = stateRef.current;
      const t = timeMs * 0.004;
      const cx = size / 2;
      const cy = size / 2;
      const innerR = size * 0.31;

      ctx.clearRect(0, 0, size, size);

      // Subtle ambient studio glow
      const glow = ctx.createRadialGradient(cx, cy, innerR * 0.6, cx, cy, size * 0.49);
      if (spk) {
        glow.addColorStop(0, "rgba(37, 99, 235, 0.28)");
        glow.addColorStop(1, "rgba(37, 99, 235, 0)");
      } else if (lst) {
        glow.addColorStop(0, "rgba(16, 185, 129, 0.26)");
        glow.addColorStop(1, "rgba(16, 185, 129, 0)");
      } else {
        glow.addColorStop(0, "rgba(148, 163, 184, 0.12)");
        glow.addColorStop(1, "rgba(148, 163, 184, 0)");
      }
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(cx, cy, size * 0.49, 0, Math.PI * 2);
      ctx.fill();

      // Radial frequency bars
      for (let i = 0; i < bars; i++) {
        const angle = (i / bars) * Math.PI * 2 - Math.PI / 2;
        let target = 2.5;
        if (spk) {
          target =
            5 +
            Math.abs(Math.sin(t * 1.9 + phases[i])) * 9 +
            Math.abs(Math.cos(t * 3.1 - phases[i] * 0.7)) * 5;
        } else if (lst) {
          const energy = Math.max(0.15, Math.min(1, lvl / 55));
          target = 3.5 + energy * (6 + Math.abs(Math.sin(t * 2.4 + phases[i])) * 10);
        } else {
          target = 2 + Math.sin(t * 0.6 + phases[i]) * 1;
        }

        smoothed[i] += (target - smoothed[i]) * 0.22;
        const barLen = smoothed[i];

        const x1 = cx + Math.cos(angle) * (innerR + 4);
        const y1 = cy + Math.sin(angle) * (innerR + 4);
        const x2 = cx + Math.cos(angle) * (innerR + 4 + barLen);
        const y2 = cy + Math.sin(angle) * (innerR + 4 + barLen);

        ctx.strokeStyle = spk
          ? "rgba(96, 165, 250, 0.9)"
          : lst
          ? "rgba(52, 211, 153, 0.9)"
          : "rgba(148, 163, 184, 0.35)";
        ctx.lineWidth = 2.1;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
      }

      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, [size]);

  return (
    <div
      className="relative flex items-center justify-center shrink-0"
      style={{ width: size, height: size }}
    >
      <canvas
        ref={canvasRef}
        style={{ width: size, height: size }}
        className="pointer-events-none"
      />
      <div
        className={`absolute rounded-full flex items-center justify-center font-semibold text-base tracking-wide border transition-colors ${
          isSpeaking
            ? "bg-blue-600/25 border-blue-400/60 text-blue-100"
            : isListening
            ? "bg-emerald-600/25 border-emerald-400/60 text-emerald-100"
            : "bg-slate-800/90 border-white/15 text-slate-200"
        }`}
        style={{ width: size * 0.56, height: size * 0.56 }}
      >
        {initials}
      </div>
    </div>
  );
};
