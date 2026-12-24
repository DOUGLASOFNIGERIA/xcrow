import React from 'react';

export function Logo({ size = 30, withWord = true, className = '' }) {
  return (
    <div className={`brand-lockup ${className}`}>
      <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden="true">
        <defs>
          <linearGradient id="xcrow-mark" x1="0" y1="0" x2="32" y2="32">
            <stop stopColor="#7c5cff" />
            <stop offset="1" stopColor="#22d3ee" />
          </linearGradient>
        </defs>
        <path
          d="M16 2.5 27.7 9.2v13.6L16 29.5 4.3 22.8V9.2L16 2.5Z"
          stroke="url(#xcrow-mark)"
          strokeWidth="1.5"
          fill="rgba(124,92,255,0.07)"
        />
        <path d="M11 11.2l10 9.6M21 11.2l-10 9.6" stroke="url(#xcrow-mark)" strokeWidth="2.5" strokeLinecap="round" />
      </svg>
      {withWord && <span className="brand-word">XCROW</span>}
    </div>
  );
}
