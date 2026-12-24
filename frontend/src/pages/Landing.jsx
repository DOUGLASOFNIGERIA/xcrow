import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowRight, ArrowUpRight, BadgeCheck, Boxes, Coins, Gauge, Globe2,
  Handshake, Lock, MessageSquare, Scale, ShieldCheck, Wallet, Zap,
} from 'lucide-react';
import { Logo } from '../components/Logo.jsx';
import { Badge, CurrencyMark } from '../components/ui.jsx';
import { useCurrencies } from '../state.jsx';
import { formatAmount, formatUSD } from '../lib.js';

const reveal = {
  initial: { opacity: 0, y: 28 },
  whileInView: { opacity: 1, y: 0 },
  viewport: { once: true, margin: '-70px' },
  transition: { duration: 0.65, ease: [0.16, 1, 0.3, 1] },
};

const PHASES = [
  { label: 'Funds secured', icon: Lock, color: '#22d3ee', detail: '1,250.00 USDC held by XCROW' },
  { label: 'Delivery confirmed', icon: Boxes, color: '#a78bfa', detail: 'Seller submitted the work' },
  { label: 'Released to seller', icon: BadgeCheck, color: '#34d399', detail: 'Payout sent · fee 1.5%' },
];

function HeroWidget() {
  const [phase, setPhase] = useState(0);
  useEffect(() => {
    const t = window.setInterval(() => setPhase((p) => (p + 1) % PHASES.length), 2900);
    return () => window.clearInterval(t);
  }, []);
  const active = PHASES[phase];
  const Icon = active.icon;

  return (
    <motion.div
      className="hero-widget card"
      initial={{ opacity: 0, y: 34, rotate: -1.5 }}
      animate={{ opacity: 1, y: 0, rotate: 0 }}
      transition={{ delay: 0.25, duration: 0.9, ease: [0.16, 1, 0.3, 1] }}
    >
      <div className="hero-widget-head">
        <div className="row" style={{ gap: 8 }}>
          <span className="widget-dot" />
          <span className="mono" style={{ fontSize: 11.5, color: 'var(--muted)' }}>ESCROW · XC-8F2A91</span>
        </div>
        <Badge tone="green" dot>Protected</Badge>
      </div>

      <div className="hero-widget-amount">
        <span className="widget-sym">$</span>
        <span>1,250<span className="widget-dec">.00</span></span>
        <span className="widget-code">USDC</span>
      </div>

      <div className="hero-widget-parties">
        <div className="party">
          <span className="avatar avatar-sm" style={{ background: '#7c5cff' }}>AB</span>
          <div><strong>Alice</strong><em>Buyer</em></div>
        </div>
        <div className="party-arrow">⇄</div>
        <div className="party">
          <span className="avatar avatar-sm" style={{ background: '#22d3ee' }}>BS</span>
          <div><strong>Bob</strong><em>Seller</em></div>
        </div>
      </div>

      <div className="widget-rail">
        {PHASES.map((p, i) => (
          <div key={p.label} className={`widget-step ${i < phase ? 'done' : ''} ${i === phase ? 'active' : ''}`}>
            <span className="widget-step-dot">{i < phase ? '✓' : i + 1}</span>
            {i < PHASES.length - 1 && (
              <span className="widget-step-line"><span style={{ width: i < phase ? '100%' : '0%' }} /></span>
            )}
          </div>
        ))}
      </div>

      <div className="widget-status">
        <AnimatePresence mode="wait">
          <motion.div
            key={phase}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.25 }}
            className="row"
            style={{ gap: 10 }}
          >
            <span className="widget-status-icon" style={{ background: `${active.color}1c`, color: active.color, borderColor: `${active.color}44` }}>
              <Icon size={16} />
            </span>
            <div>
              <strong>{active.label}</strong>
              <p>{active.detail}</p>
            </div>
          </motion.div>
        </AnimatePresence>
      </div>
    </motion.div>
  );
}

const STEPS = [
  { icon: Handshake, title: 'Agree the terms', text: 'Create an escrow with the amount, currency and what is being delivered.' },
  { icon: Lock, title: 'Buyer funds it', text: 'The amount is held in a dedicated escrow hold — not the seller’s wallet.' },
  { icon: Boxes, title: 'Seller delivers', text: 'Work is submitted and marked delivered, with a full timeline of events.' },
  { icon: Scale, title: 'Release or dispute', text: 'Buyer releases the funds, or arbitration steps in to decide the outcome.' },
];

const FEATURES = [
  { icon: Globe2, title: 'Every currency, one ledger', text: '12 fiat currencies, stablecoins and 10 crypto assets with exact decimal accounting.' },
  { icon: ShieldCheck, title: 'Funds never move early', text: 'Escrow holds are isolated from wallets until delivery is accepted or a dispute resolves.' },
  { icon: Gauge, title: 'Risk scored per trade', text: 'A C++ risk engine prices each escrow by value, velocity and account maturity.' },
  { icon: MessageSquare, title: 'Real-time everything', text: 'Chat, notifications and status updates stream instantly over server-sent events.' },
  { icon: Wallet, title: 'Wallets that reconcile', Blake: true, text: 'Deposits, withdrawals and payouts journal every movement with idempotent writes.' },
  { icon: Scale, title: 'Human arbitration', Blake: true, text: 'Disputed escrows land in an admin console where an arbitrator releases or refunds.' },
];

function FloatingCoins({ currencies }) {
  const picks = ['BTC', 'USD', 'ETH', 'NGN', 'USDT', 'EUR', 'SOL', 'JPY'];
  const spots = [
    { top: '-4%', left: '-2%' },
    { top: '12%', right: '-6%' },
    { bottom: '18%', left: '-7%' },
    { bottom: '-2%', right: '6%' },
    { top: '46%', right: '-9%' },
    { top: '62%', left: '-4%' },
    { top: '2%', right: '22%' },
    { bottom: '34%', right: '-4%' },
  ];
  const list = picks.map((code) => currencies.find((c) => c.code === code)).filter(Boolean);
  return list.map((c, i) => (
    <motion.div
      key={c.code}
      className="float-coin"
      style={spots[i % spots.length]}
      animate={{ y: [0, -11, 0], rotate: [0, i % 2 ? 2.5 : -2.5, 0] }}
      transition={{ duration: 4.6 + i * 0.55, repeat: Infinity, ease: 'easeInOut', delay: i * 0.35 }}
    >
      <CurrencyMark currency={c} size={22} />
      <span>{c.code}</span>
    </motion.div>
  ));
}

export default function Landing() {
  const { currencies, byCode } = useCurrencies();
  const [amount, setAmount] = useState(2500);
  const [code, setCode] = useState('USD');
  const currency = byCode[code] || { code: 'USD', symbol: '$', decimals: 2, usdPerUnit: 1 };

  const marquee = useMemo(() => (currencies.length ? [...currencies, ...currencies] : []), [currencies]);
  const fee = amount * 0.015;
  const net = amount - fee;
  const usd = currency ? amount * (currency.usdPerUnit || 1) : amount;
  const fiatCount = currencies.filter((c) => c.kind === 'fiat').length;
  const cryptoCount = currencies.filter((c) => c.kind !== 'fiat').length;

  return (
    <div className="landing">
      <nav className="land-nav">
        <Logo />
        <div className="land-links">
          <a href="#how">How it works</a>
          <a href="#features">Product</a>
          <a href="#fees">Fees</a>
          <a href="#security">Security</a>
        </div>
        <div className="grow" />
        <Link to="/login" className="btn btn-ghost btn-sm">Sign in</Link>
        <Link to="/register" className="btn btn-primary btn-sm">Get started <ArrowRight size={14} /></Link>
      </nav>

      <section className="hero">
        <div className="hero-copy">
          <motion.span className="eyebrow" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.1 }}>
            Escrow for every currency
          </motion.span>
          <motion.h1
            initial={{ opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1], delay: 0.16 }}
          >
            Hold funds.<br /><span className="gradient-text">Release trust.</span>
          </motion.h1>
          <motion.p
            className="lead"
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, delay: 0.28 }}
          >
            The multi-currency escrow layer for deals between strangers. Fiat, stablecoins
            and crypto secured in one ledger until both sides are satisfied.
          </motion.p>
          <motion.div
            className="hero-actions"
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, delay: 0.4 }}
          >
            <Link to="/register" className="btn btn-primary btn-lg">Start an escrow <ArrowRight size={16} /></Link>
            <a href="#how" className="btn btn-secondary btn-lg">How it works</a>
          </motion.div>
          <motion.div
            className="hero-proof"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 0.55 }}
          >
            <span><Globe2 size={14} /> {currencies.length || 22} currencies</span>
            <span><Scale size={14} /> Dispute arbitration</span>
            <span><Zap size={14} /> Real-time updates</span>
          </motion.div>
        </div>

        <div className="hero-visual">
          <HeroWidget />
          <FloatingCoins currencies={currencies} />
        </div>
      </section>

      <div className="marquee-wrap">
        <div className="marquee">
          <div className="marquee-track">
            {marquee.map((c, i) => (
              <span className="currency-pill" key={`${c.code}-${i}`}>
                <span className="sym" style={{ background: c.color }}>{c.symbol || c.code[0]}</span>
                {c.code}
                <em>{c.kind === 'fiat' ? c.region : c.network}</em>
              </span>
            ))}
          </div>
        </div>
        <p className="marquee-note">
          {fiatCount} fiat currencies · {cryptoCount} digital assets · one escrow engine
        </p>
      </div>

      <section className="section" id="how">
        <motion.div className="section-head" {...reveal}>
          <span className="eyebrow">The flow</span>
          <h2>Four steps from handshake to payout</h2>
          <p>Every escrow is a state machine with an auditable timeline. Nothing moves without a recorded event.</p>
        </motion.div>
        <div className="steps-grid">
          {STEPS.map(({ icon: Icon, title, text }, i) => (
            <motion.div className="step-card card" key={title} {...reveal} transition={{ ...reveal.transition, delay: i * 0.07 }}>
              <div className="step-num">0{i + 1}</div>
              <span className="feature-icon"><Icon size={18} /></span>
              <h3>{title}</h3>
              <p>{text}</p>
            </motion.div>
          ))}
        </div>
      </section>

      <section className="section" id="features">
        <motion.div className="section-head" {...reveal}>
          <span className="eyebrow">Built like a bank, feels like an app</span>
          <h2>Escrow infrastructure, end to end</h2>
          <p>Four services, one experience: a Go core, a PHP ledger, a Rails admin console and a C++ risk engine.</p>
        </motion.div>
        <div className="feature-grid">
          {FEATURES.map(({ icon: Icon, title, text }, i) => (
            <motion.div className="feature-card card" key={title} {...reveal} transition={{ ...reveal.transition, delay: (i % 3) * 0.07 }}>
              <span className="feature-icon"><Icon size={18} /></span>
              <h3>{title}</h3>
              <p>{text}</p>
            </motion.div>
          ))}
        </div>
      </section>

      <section className="section" id="fees">
        <div className="fee-demo">
          <motion.div {...reveal}>
            <span className="eyebrow">Transparent pricing</span>
            <h2 style={{ fontSize: 'clamp(28px, 3.4vw, 42px)', margin: '14px 0 14px' }}>See the split before you commit</h2>
            <p className="muted" style={{ maxWidth: 460 }}>
              Drag the amount. The platform fee is quoted per escrow by the risk engine and
              shown before funding — never deducted from the buyer's deposit.
            </p>
            <div className="fee-controls">
              <div className="row-between">
                <span className="field-label">Escrow amount</span>
                <strong className="mono" style={{ fontSize: 15 }}>{currency.symbol}{amount.toLocaleString('en-US')}</strong>
              </div>
              <input
                type="range"
                min="100"
                max="50000"
                step="100"
                value={amount}
                onChange={(e) => setAmount(Number(e.target.value))}
                className="range"
                aria-label="Escrow amount"
              />
              <div className="row wrap" style={{ gap: 6 }}>
                {['USD', 'EUR', 'NGN', 'BTC', 'USDT'].map((c) => (
                  <button
                    key={c}
                    type="button"
                    className={`chip-select ${code === c ? 'active' : ''}`}
                    onClick={() => setCode(c)}
                  >
                    {c}
                  </button>
                ))}
              </div>
            </div>
          </motion.div>

          <motion.div className="fee-card card" {...reveal}>
            <div className="row-between">
              <span className="muted" style={{ fontSize: 12.5, fontWeight: 600 }}>Escrow summary</span>
              <Badge tone="violet"><Zap size={11} /> Live quote</Badge>
            </div>
            <div className="fee-big">
              <span>{currency.symbol}</span>{formatAmount(amount, currency)}
              <em>{currency.code}</em>
            </div>
            <p className="faint" style={{ fontSize: 12 }}>≈ {formatUSD(usd)} at indicative rates</p>
            <div className="fee-split">
              <motion.div className="fee-split-seller" animate={{ width: '98.5%' }} transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1] }}>
                Seller receives
              </motion.div>
              <div className="fee-split-fee" />
            </div>
            <div className="fee-rows">
              <div className="fee-row"><span>Seller receives</span><strong>{currency.symbol}{formatAmount(net, currency)}</strong></div>
              <div className="fee-row"><span>Platform fee (1.5%)</span><strong>{currency.symbol}{formatAmount(fee, currency)}</strong></div>
              <div className="fee-row muted"><span>Buyer pays</span><strong>{currency.symbol}{formatAmount(amount, currency)}</strong></div>
            </div>
          </motion.div>
        </div>
      </section>

      <section className="section" id="security">
        <motion.div className="security-band card" {...reveal}>
          <div className="security-copy">
            <span className="eyebrow">Defense in depth</span>
            <h2>Money movement with receipts</h2>
            <p>
              Escrow holds are idempotent, every balance change is journaled, and disputes are
              reviewed by an administrator with a full audit trail. Access tokens rotate, passwords
              are hashed with PBKDF2-SHA256, and service-to-service calls are key-locked.
            </p>
            <ul className="check-list">
              <li><ShieldCheck size={15} /> Idempotent holds, releases and refunds</li>
              <li><ShieldCheck size={15} /> Append-only ledger journal per wallet</li>
              <li><ShieldCheck size={15} /> Role-gated admin arbitration console</li>
              <li><ShieldCheck size={15} /> Rate-limited auth with rotating refresh tokens</li>
            </ul>
          </div>
          <div className="security-visual">
            <div className="receipt card">
              <div className="row-between">
                <span className="mono" style={{ fontSize: 11, color: 'var(--muted)' }}>PAYOUT RECEIPT</span>
                <Badge tone="green" dot>Settled</Badge>
              </div>
              <div className="receipt-amount">+ 1,231.25 <em>USDC</em></div>
              <div className="receipt-rows">
                <div><span>Escrow</span><span className="mono">XC-8F2A91</span></div>
                <div><span>From hold</span><span className="mono">hld_4f9c…21ab</span></div>
                <div><span>Fee</span><span>18.75 USDC</span></div>
                <div><span>Settled</span><span>just now</span></div>
              </div>
              <div className="receipt-stamp">XCROW VERIFIED</div>
            </div>
          </div>
        </motion.div>
      </section>

      <motion.section className="cta-band" {...reveal}>
        <span className="eyebrow" style={{ color: '#c4b5fd' }}>No custody risk, no blind trust</span>
        <h2>Make your next deal<br />a safe one.</h2>
        <p className="muted" style={{ maxWidth: 440 }}>
          Open an escrow in under a minute. Fiat, stablecoins and crypto welcome.
        </p>
        <div className="row wrap" style={{ justifyContent: 'center', marginTop: 6 }}>
          <Link to="/register" className="btn btn-primary btn-lg">Create your account <ArrowRight size={16} /></Link>
          <Link to="/login" className="btn btn-secondary btn-lg">I have an account</Link>
        </div>
      </motion.section>

      <footer className="footer">
        <div>
          <Logo />
          <p className="muted" style={{ fontSize: 12.5, marginTop: 12, maxWidth: 260 }}>
            Escrow infrastructure for fiat, stablecoins and crypto. Demo application for
            illustration only — not a regulated financial service.
          </p>
        </div>
        <div className="footer-col">
          <strong>Product</strong>
          <a href="#how">How it works</a>
          <a href="#fees">Pricing</a>
          <a href="#features">Features</a>
        </div>
        <div className="footer-col">
          <strong>Company</strong>
          <a href="#security">Security</a>
          <a href="#features">About</a>
          <a href="#fees">Contact</a>
        </div>
        <div className="footer-col">
          <strong>Legal</strong>
          <a href="#security">Terms</a>
          <a href="#security">Privacy</a>
          <a href="#security">Disclosures</a>
        </div>
      </footer>
    </div>
  );
}
