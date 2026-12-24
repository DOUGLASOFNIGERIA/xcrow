import React from 'react';
import { motion } from 'framer-motion';
import { ShieldCheck } from 'lucide-react';
import { Logo } from './Logo.jsx';
import { CurrencyMark } from './ui.jsx';
import { useCurrencies } from '../state.jsx';

const ORBIT = [
  { top: '2%', left: '18%', delay: 0 },
  { top: '18%', right: '2%', delay: 0.5 },
  { bottom: '20%', right: '8%', delay: 1 },
  { bottom: '4%', left: '22%', delay: 1.5 },
  { top: '40%', left: '0%', delay: 2 },
  { top: '46%', right: '16%', delay: 2.5 },
];

export default function AuthLayout({ children, mode = 'register' }) {
  const { currencies } = useCurrencies();
  const picks = ['BTC', 'USD', 'ETH', 'NGN', 'USDT', 'EUR']
    .map((code) => currencies.find((c) => c.code === code))
    .filter(Boolean);

  const isRegister = mode === 'register';

  return (
    <div className="auth-shell">
      <aside className="auth-brand-panel">
        <Logo />

        <div className="auth-brand-copy">
          <span className="eyebrow">{isRegister ? 'Join XCROW' : 'Welcome back'}</span>
          <h2 style={{ marginTop: 14 }}>
            {isRegister ? (
              <>Trust is the <span className="gradient-text">currency</span>.</>
            ) : (
              <>Your deals are <span className="gradient-text">waiting</span>.</>
            )}
          </h2>
          <p>
            {isRegister
              ? 'Escrow for fiat, stablecoins and crypto. Funds held until delivery, with human arbitration when it matters.'
              : 'Sign in to track your escrows, release funds, or defend a dispute.'}
          </p>
        </div>

        <div className="auth-orbit">
          <div className="orbit-ring" style={{ width: 240, height: 240 }} />
          <div className="orbit-ring" style={{ width: 170, height: 170 }} />
          <motion.div
            className="orbit-core"
            animate={{ boxShadow: ['0 0 0 0 rgba(124,92,255,0.25)', '0 0 0 18px rgba(124,92,255,0)', '0 0 0 0 rgba(124,92,255,0.25)'] }}
            transition={{ duration: 4, repeat: Infinity, ease: 'easeOut' }}
          >
            <ShieldCheck size={42} strokeWidth={1.3} style={{ color: '#c4b5fd' }} />
          </motion.div>
          {picks.map((c, i) => (
            <motion.div
              key={c.code}
              className="orbit-chip"
              style={ORBIT[i % ORBIT.length]}
              animate={{ y: [0, -9, 0] }}
              transition={{ duration: 4 + i * 0.4, repeat: Infinity, ease: 'easeInOut', delay: ORBIT[i % ORBIT.length].delay }}
            >
              <CurrencyMark currency={c} size={22} />
              <span>{c.code}</span>
            </motion.div>
          ))}
        </div>

        <div className="auth-brand-foot">
          <span>22 currencies</span>
          <span>·</span>
          <span>Funds held, never touched</span>
          <span>·</span>
          <span>Dispute arbitration</span>
        </div>
      </aside>

      <main className="auth-panel">{children}</main>
    </div>
  );
}
