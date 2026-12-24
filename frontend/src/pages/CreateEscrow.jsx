import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowLeft, ArrowRight, Check, Info, Lock, Search, ShieldCheck, Sparkles,
  Timer, UserRound, Wallet as WalletIcon,
} from 'lucide-react';
import { api } from '../api.js';
import {
  useAuth, useCurrencies, useRealtimeEvent, useToast,
} from '../state.jsx';
import {
  Badge, Button, CurrencyMark, Field, Input, ProgressBar, Stepper, Textarea,
} from '../components/ui.jsx';
import {
  Confetti, RiskGauge, SuccessCheck, easeOutExpo,
} from '../components/fx.jsx';
import { formatAmount, formatUSD, usdEstimate } from '../lib.js';

const STEP_LABELS = ['Details', 'Counterparty', 'Amount', 'Review'];

const variants = {
  enter: (dir) => ({ opacity: 0, x: dir > 0 ? 46 : -46, filter: 'blur(4px)' }),
  center: { opacity: 1, x: 0, filter: 'blur(0px)' },
  exit: (dir) => ({ opacity: 0, x: dir > 0 ? -46 : 46, filter: 'blur(4px)' }),
};

function amountValid(value, decimals) {
  if (!/^\d+(\.\d+)?$/.test(value)) return false;
  const frac = value.split('.')[1] || '';
  return frac.length <= decimals && parseFloat(value) > 0;
}

export default function CreateEscrow() {
  const { user } = useAuth();
  const { currencies, byCode } = useCurrencies();
  const toast = useToast();
  const navigate = useNavigate();

  const [step, setStep] = useState(0);
  const [direction, setDirection] = useState(1);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [sellerEmail, setSellerEmail] = useState('');
  const [deadlineDays, setDeadlineDays] = useState(7);
  const [currencyCode, setCurrencyCode] = useState('USD');
  const [amount, setAmount] = useState('500');
  const [search, setSearch] = useState('');
  const [wallet, setWallet] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [created, setCreated] = useState(null);
  const [funded, setFunded] = useState(false);

  const currency = byCode[currencyCode] || { code: 'USD', symbol: '$', decimals: 2, color: '#22c55e', kind: 'fiat' };

  const loadWallet = () => api.get('/api/wallet').then((d) => setWallet(d.wallet)).catch(() => {});
  useEffect(() => { loadWallet(); }, []);
  useRealtimeEvent((ev) => { if (ev.type === 'wallet.updated') loadWallet(); });

  const available = wallet?.balances?.[currencyCode]?.available ?? '0';
  const hasFunds = parseFloat(available) >= (parseFloat(amount) || 0);
  const usd = usdEstimate(amount, currency);
  const estFee = (parseFloat(amount) || 0) * 0.015;

  const filteredCurrencies = useMemo(() => currencies.filter((c) => {
    const q = search.trim().toLowerCase();
    return !q || c.code.toLowerCase().includes(q) || c.name.toLowerCase().includes(q);
  }), [currencies, search]);

  const groups = useMemo(() => {
    const order = ['fiat', 'stablecoin', 'crypto'];
    const labels = { fiat: 'Fiat', stablecoin: 'Stablecoins', crypto: 'Crypto' };
    return order
      .map((kind) => ({ kind, label: labels[kind], items: filteredCurrencies.filter((c) => c.kind === kind) }))
      .filter((g) => g.items.length);
  }, [filteredCurrencies]);

  const stepValid = [
    title.trim().length >= 4,
    /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(sellerEmail.trim()) && sellerEmail.trim().toLowerCase() !== user?.email?.toLowerCase(),
    amountValid(amount, currency.decimals),
    true,
  ][step];

  const go = (next) => {
    setDirection(next > step ? 1 : -1);
    setStep(next);
    setError('');
  };

  const submit = async () => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const escrow = await api.post('/api/escrows', {
        sellerEmail: sellerEmail.trim(),
        title: title.trim(),
        description: description.trim(),
        amount,
        currency: currencyCode,
        deadlineHours: deadlineDays * 24,
      });
      setCreated(escrow);
      toast.success('Escrow created', `${escrow.reference} is waiting for funding.`);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const fund = async () => {
    if (busy || !created) return;
    setBusy(true);
    setError('');
    try {
      await api.post(`/api/escrows/${created.id}/fund`, {});
      setFunded(true);
      loadWallet();
      toast.success('Funds secured', 'The seller can now deliver.');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  if (created) {
    const cur = byCode[created.currency];
    const quote = created.feeQuote;
    return (
      <div className="wizard-shell">
        {funded && <Confetti burstKey={2} />}
        <div className="success-card card">
          <SuccessCheck size={88} color={funded ? '#34d399' : '#7c5cff'} />
          <h1>{funded ? 'Funds secured.' : 'Escrow created.'}</h1>
          <p className="muted" style={{ maxWidth: 440 }}>
            {funded
              ? 'The money is held by XCROW. The seller has been notified and can deliver.'
              : 'Fund the escrow to lock the amount. The seller cannot be paid until you release.'}
          </p>

          <div className="success-summary">
            <div className="row-between"><span className="faint">Reference</span><span className="mono">{created.reference}</span></div>
            <div className="row-between"><span className="faint">Amount</span><strong>{formatAmount(created.amount, cur)} {created.currency}</strong></div>
            <div className="row-between"><span className="faint">Seller</span><span>{created.seller?.name || created.sellerEmail}</span></div>
            <div className="row-between"><span className="faint">Platform fee ({((quote?.feeBps || 150) / 100).toFixed(2)}%)</span><span>{formatAmount(((parseFloat(created.amount) * (quote?.feeBps || 150)) / 10000).toFixed(cur?.decimals || 2), cur)} {created.currency}</span></div>
            <div className="row-between"><span className="faint">Status</span><Badge tone={funded ? 'cyan' : 'amber'} dot>{funded ? 'Funds secured' : 'Awaiting funding'}</Badge></div>
          </div>

          {quote && (
            <div className="row" style={{ gap: 18, alignItems: 'center', justifyContent: 'center' }}>
              <RiskGauge score={quote.riskScore} band={quote.riskBand} size={130} />
              <div style={{ maxWidth: 200 }}>
                <span className="rail-title">Risk engine</span>
                <p className="faint" style={{ fontSize: 11.5, marginTop: 4 }}>
                  Scored by the C++ pricing engine. {quote.flags?.length ? `Signals: ${quote.flags.join(', ')}.` : 'No risk flags raised.'}
                </p>
              </div>
            </div>
          )}

          {error && <p className="field-error">{error}</p>}

          <div className="row wrap" style={{ justifyContent: 'center' }}>
            {!funded && (
              <Button size="lg" icon={<Lock size={15} />} loading={busy} onClick={fund}>
                Fund {formatAmount(created.amount, cur)} {created.currency}
              </Button>
            )}
            <Button size="lg" variant={funded ? 'primary' : 'secondary'} icon={<ArrowRight size={15} />} onClick={() => navigate(`/app/escrows/${created.id}`)}>
              Open escrow
            </Button>
          </div>
          {!funded && !hasFunds && (
            <button type="button" className="linkish" onClick={() => navigate('/app/wallet')}>
              Wallet balance may be low · top up first
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="wizard-shell">
      <div className="wizard-head">
        <div>
          <h1>New escrow</h1>
          <p className="muted" style={{ fontSize: 13.5, marginTop: 4 }}>
            You are the buyer. Funds are held until you approve delivery.
          </p>
        </div>
        <Badge tone="violet"><ShieldCheck size={11} /> Buyer protected</Badge>
      </div>

      <Stepper steps={STEP_LABELS} current={step} />

      <div className="wizard-grid">
        <div className="card card-pad wizard-card">
          <AnimatePresence mode="wait" custom={direction} initial={false}>
            <motion.div
              key={step}
              custom={direction}
              variants={variants}
              initial="enter"
              animate="center"
              exit="exit"
              transition={{ duration: 0.32, ease: easeOutExpo }}
            >
              {step === 0 && (
                <div className="stack">
                  <div>
                    <h2 className="wizard-title">What is the deal?</h2>
                    <p className="muted" style={{ fontSize: 13 }}>A clear title helps your counterparty know what they are accepting.</p>
                  </div>
                  <Field label="Title">
                    <Input
                      placeholder="e.g. Logo design for XCROW launch"
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      maxLength={120}
                      autoFocus
                    />
                  </Field>
                  <Field label="Description" hint={`${description.length}/4000 · scope, deliverable, acceptance criteria`}>
                    <Textarea
                      placeholder="Describe what is being delivered, when, and what 'done' means."
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      maxLength={4000}
                      rows={5}
                    />
                  </Field>
                  <Field label="Delivery deadline">
                    <div className="row wrap" style={{ gap: 7 }}>
                      {[1, 3, 7, 14, 30].map((d) => (
                        <button
                          type="button"
                          key={d}
                          className={`chip-select ${deadlineDays === d ? 'active' : ''}`}
                          onClick={() => setDeadlineDays(d)}
                        >
                          {d === 1 ? '24 hours' : `${d} days`}
                        </button>
                      ))}
                    </div>
                  </Field>
                </div>
              )}

              {step === 1 && (
                <div className="stack">
                  <div>
                    <h2 className="wizard-title">Who is the seller?</h2>
                    <p className="muted" style={{ fontSize: 13 }}>They can accept by email, even before creating an account.</p>
                  </div>
                  <Field label="Seller email" hint="If they join XCROW later with this email, the escrow links automatically.">
                    <Input
                      icon={<UserRound size={16} />}
                      type="email"
                      placeholder="seller@example.com"
                      value={sellerEmail}
                      onChange={(e) => setSellerEmail(e.target.value)}
                      autoFocus
                    />
                  </Field>
                  {sellerEmail.trim().toLowerCase() === user?.email?.toLowerCase() && (
                    <p className="field-error">You cannot be both sides of an escrow.</p>
                  )}
                  <div className="info-tile">
                    <Info size={15} />
                    <span>Seller gets notified instantly, can chat inside the escrow, and is paid only after you release funds or arbitration decides.</span>
                  </div>
                </div>
              )}

              {step === 2 && (
                <div className="stack">
                  <div>
                    <h2 className="wizard-title">How much is at stake?</h2>
                    <p className="muted" style={{ fontSize: 13 }}>Pick any supported currency. All 22 are settled in the same ledger.</p>
                  </div>

                  <div className="amount-box">
                    <div className="row-between">
                      <span className="field-label">Escrow amount</span>
                      <span className="faint" style={{ fontSize: 11 }}>
                        Available: {formatAmount(available, currency)} {currencyCode}
                      </span>
                    </div>
                    <div className="amount-line">
                      <span className="amount-sym">{currency.symbol}</span>
                      <input
                        className="amount-input"
                        inputMode="decimal"
                        value={amount}
                        onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ''))}
                        placeholder="0.00"
                        aria-label="Escrow amount"
                      />
                      <span className="amount-code">{currencyCode}</span>
                    </div>
                    <div className="row-between">
                      <span className="faint" style={{ fontSize: 11.5 }}>≈ {formatUSD(usd)} at demo rates</span>
                      {!hasFunds && <span className="badge badge-amber">Wallet short</span>}
                    </div>
                  </div>

                  <Field label="Currency" right={<span className="faint" style={{ fontSize: 11 }}>{currencies.length} supported</span>}>
                    <Input
                      icon={<Search size={15} />}
                      placeholder="Search currency or chain…"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                    />
                    <div className="currency-picker">
                      {groups.map((group) => (
                        <div key={group.kind}>
                          <div className="picker-group">{group.label}</div>
                          <div className="picker-grid">
                            {group.items.map((c) => (
                              <button
                                type="button"
                                key={c.code}
                                className={`picker-item ${currencyCode === c.code ? 'active' : ''}`}
                                onClick={() => setCurrencyCode(c.code)}
                              >
                                <CurrencyMark currency={c} size={26} />
                                <span className="picker-code">{c.code}</span>
                                <span className="picker-name">{c.name}</span>
                                {currencyCode === c.code && <Check size={13} className="picker-check" />}
                              </button>
                            ))}
                          </div>
                        </div>
                      ))}
                      {groups.length === 0 && <p className="faint" style={{ padding: 12, fontSize: 12 }}>No currency matches “{search}”.</p>}
                    </div>
                  </Field>
                </div>
              )}

              {step === 3 && (
                <div className="stack">
                  <div>
                    <h2 className="wizard-title">Review & create</h2>
                    <p className="muted" style={{ fontSize: 13 }}>Nothing moves yet. You fund the escrow in the next step.</p>
                  </div>
                  <div className="review-list">
                    <div className="review-row"><span>Title</span><strong>{title}</strong></div>
                    {description && <div className="review-row"><span>Description</span><strong className="review-desc">{description}</strong></div>}
                    <div className="review-row"><span>Seller</span><strong>{sellerEmail}</strong></div>
                    <div className="review-row">
                      <span>Amount</span>
                      <strong className="row" style={{ gap: 7 }}>
                        <CurrencyMark currency={currency} size={20} />
                        {formatAmount(amount, currency)} {currency.code}
                      </strong>
                    </div>
                    <div className="review-row"><span>Deadline</span><strong>{deadlineDays === 1 ? '24 hours' : `${deadlineDays} days`}</strong></div>
                    <div className="review-row"><span>Estimated fee</span><strong>{formatAmount(estFee.toFixed(currency.decimals), currency)} {currency.code}</strong></div>
                  </div>
                  <div className="info-tile">
                    <Lock size={15} />
                    <span>Your funds are held by XCROW, not the seller. Release only when you are satisfied, or open a dispute.</span>
                  </div>
                  {error && <p className="field-error">{error}</p>}
                </div>
              )}
            </motion.div>
          </AnimatePresence>

          <div className="wizard-actions">
            <Button
              variant="ghost"
              icon={<ArrowLeft size={15} />}
              onClick={() => go(Math.max(0, step - 1))}
              disabled={step === 0}
            >
              Back
            </Button>
            {step < 3 ? (
              <Button
                icon={<ArrowRight size={15} />}
                onClick={() => go(step + 1)}
                disabled={!stepValid}
              >
                Continue
              </Button>
            ) : (
              <Button icon={<Sparkles size={15} />} loading={busy} onClick={submit} disabled={!title || !sellerEmail}>
                Create escrow
              </Button>
            )}
          </div>
        </div>

        <aside className="stack wizard-rail">
          <div className="rail-card card">
            <span className="rail-title">Escrow preview</span>
            <div className="preview-amount">
              <span>{currency.symbol}</span>{formatAmount(amount || '0', currency)}
              <em>{currencyCode}</em>
            </div>
            <p className="faint" style={{ fontSize: 11.5 }}>≈ {formatUSD(usd)} · estimated fee {formatAmount(estFee.toFixed(currency.decimals), currency)} {currencyCode}</p>
            <div className="progress-meta"><span>Wizard progress</span><span>{Math.round(((step + 1) / 4) * 100)}%</span></div>
            <ProgressBar value={((step + 1) / 4) * 100} />
            <div className="preview-rows">
              <div><span><UserRound size={13} /> Seller</span><span>{sellerEmail || 'Not set'}</span></div>
              <div><span><Timer size={13} /> Deadline</span><span>{deadlineDays}d</span></div>
              <div><span><WalletIcon size={13} /> You pay</span><span>{formatAmount(amount || '0', currency)} {currencyCode}</span></div>
            </div>
          </div>
          <div className="rail-card card hint-card">
            <span className="rail-title">How protection works</span>
            <ul className="mini-list">
              <li><Lock size={13} /> Funds held in a dedicated escrow hold</li>
              <li><ShieldCheck size={13} /> Release only on your approval</li>
              <li><Sparkles size={13} /> Dispute arbitration if delivery fails</li>
            </ul>
          </div>
        </aside>
      </div>
    </div>
  );
}
