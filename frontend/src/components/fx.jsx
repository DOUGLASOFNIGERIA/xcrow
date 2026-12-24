import React, { useEffect, useRef, useState } from 'react';
import { animate, motion, useReducedMotion } from 'framer-motion';
import { formatAmount, riskTone } from '../lib.js';

export const easeOutExpo = [0.16, 1, 0.3, 1];

export const staggerContainer = {
  hidden: {},
  show: { transition: { staggerChildren: 0.06, delayChildren: 0.05 } },
};

export const staggerItem = {
  hidden: { opacity: 0, y: 14 },
  show: { opacity: 1, y: 0, transition: { duration: 0.5, ease: easeOutExpo } },
};

export function PageIntro({ children, className = '', delay = 0 }) {
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.55, ease: easeOutExpo, delay }}
    >
      {children}
    </motion.div>
  );
}

export function AnimatedNumber({ value, currency, className = '' }) {
  const reduce = useReducedMotion();
  const target = parseFloat(value) || 0;
  const [display, setDisplay] = useState(reduce ? target : 0);
  const prev = useRef(0);

  useEffect(() => {
    if (reduce) {
      setDisplay(target);
      return undefined;
    }
    const controls = animate(prev.current, target, {
      duration: 0.9,
      ease: easeOutExpo,
      onUpdate: (v) => setDisplay(v),
    });
    prev.current = target;
    return () => controls.stop();
  }, [target, reduce]);

  return <span className={className}>{formatAmount(display, currency)}</span>;
}

export function CountUp({ value, duration = 1.1, className = '' }) {
  const reduce = useReducedMotion();
  const [display, setDisplay] = useState(reduce ? value : 0);
  useEffect(() => {
    if (reduce) {
      setDisplay(value);
      return undefined;
    }
    const controls = animate(0, value, {
      duration,
      ease: easeOutExpo,
      onUpdate: (v) => setDisplay(Math.round(v)),
    });
    return () => controls.stop();
  }, [value, duration, reduce]);
  return <span className={className}>{display.toLocaleString('en-US')}</span>;
}

/** Animated success checkmark (SVG stroke draw). */
export function SuccessCheck({ size = 84, color = '#34d399' }) {
  return (
    <motion.svg width={size} height={size} viewBox="0 0 84 84" fill="none" aria-hidden="true">
      <motion.circle
        cx="42" cy="42" r="36"
        stroke={color} strokeWidth="3" opacity="0.35"
        initial={{ pathLength: 0 }}
        animate={{ pathLength: 1 }}
        transition={{ duration: 0.7, ease: 'easeOut' }}
      />
      <motion.path
        d="M26 43.5 37 54.5 59 31"
        stroke={color} strokeWidth="5" strokeLinecap="round" strokeLinejoin="round"
        initial={{ pathLength: 0 }}
        animate={{ pathLength: 1 }}
        transition={{ duration: 0.45, delay: 0.45, ease: 'easeOut' }}
      />
    </motion.svg>
  );
}

/** Canvas confetti burst. Remount / change burstKey to fire again. */
export function Confetti({ burstKey = 0, pieces = 110 }) {
  const ref = useRef(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return undefined;
    const ctx = canvas.getContext('2d');
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = window.innerWidth;
    const height = window.innerHeight;
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    const colors = ['#7c5cff', '#22d3ee', '#a3e635', '#fbbf24', '#fb7185', '#ffffff'];
    const parts = Array.from({ length: pieces }, (_, i) => ({
      x: width * 0.5 + (Math.random() - 0.5) * width * 0.25,
      y: height * 0.32,
      vx: (Math.random() - 0.5) * 16,
      vy: -Math.random() * 13 - 2,
      size: 3 + Math.random() * 6,
      color: colors[i % colors.length],
      rot: Math.random() * Math.PI,
      vr: (Math.random() - 0.5) * 0.35,
      life: 1,
    }));
    let raf;
    const start = performance.now();
    const tick = (t) => {
      const elapsed = t - start;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      for (const p of parts) {
        p.vy += 0.22;
        p.vx *= 0.992;
        p.x += p.vx;
        p.y += p.vy;
        p.rot += p.vr;
        p.life -= 0.0075;
        if (p.life <= 0) continue;
        ctx.save();
        ctx.translate(p.x * dpr, p.y * dpr);
        ctx.rotate(p.rot);
        ctx.globalAlpha = Math.max(p.life, 0);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.size * dpr / 2, -p.size * dpr / 4, p.size * dpr, p.size * dpr * 0.62);
        ctx.restore();
      }
      if (elapsed < 2800) raf = requestAnimationFrame(tick);
      else ctx.clearRect(0, 0, canvas.width, canvas.height);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [burstKey, pieces]);

  return <canvas ref={ref} className="confetti-canvas" aria-hidden="true" />;
}

/** Semicircular risk gauge. */
export function RiskGauge({ score = 0, band = 'moderate', size = 148 }) {
  const tone = riskTone(band);
  const clamped = Math.max(0, Math.min(100, score));
  return (
    <div className="risk-gauge" style={{ width: size }}>
      <svg viewBox="0 0 120 70" width={size} height={size * 0.62} fill="none">
        <path d="M10 62 A 50 50 0 0 1 110 62" stroke="rgba(255,255,255,0.08)" strokeWidth="8" strokeLinecap="round" />
        <motion.path
          d="M10 62 A 50 50 0 0 1 110 62"
          stroke={tone.color}
          strokeWidth="8"
          strokeLinecap="round"
          initial={{ pathLength: 0 }}
          animate={{ pathLength: clamped / 100 }}
          transition={{ duration: 1.1, ease: easeOutExpo }}
          style={{ filter: `drop-shadow(0 0 6px ${tone.color}66)` }}
        />
      </svg>
      <div className="risk-gauge-label">
        <strong style={{ color: tone.color }}>{clamped}</strong>
        <span>{tone.label}</span>
      </div>
    </div>
  );
}

export function Shake({ trigger, children, className = '' }) {
  return (
    <motion.div
      key={`${trigger}`}
      className={className}
      animate={trigger ? { x: [0, -9, 9, -6, 6, -3, 0] } : { x: 0 }}
      transition={{ duration: 0.42 }}
    >
      {children}
    </motion.div>
  );
}

export function FadeSwap({ swapKey, children, className = '' }) {
  return (
    <motion.div
      key={swapKey}
      className={className}
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -6 }}
      transition={{ duration: 0.28, ease: easeOutExpo }}
    >
      {children}
    </motion.div>
  );
}
