import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import {
  ArrowDownToLine, ArrowUpRight, BadgeCheck, Banknote, Coins, CreditCard,
  Landmark, Lock, Percent, RotateCcw, Send, Wallet as WalletIcon,
} from 'lucide-react';
import { api } from '../api.js';
import { useCurrencies, useRealtimeEvent, useToast } from '../state.jsx';
import {
  Badge, Button, CurrencyMark, EmptyState, Field, Input, Select, Skeleton,
} from '../components/ui.jsx';
import { AnimatedNumber, SuccessCheck } from '../components/fx.jsx';
import Modal from '../components/Modal.jsx';
import {
  formatAmount, formatDate, formatUSD, timeAgo,
} from '../lib.js';

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, Math.max(0, ms)));

const TX_META = {
  deposit: { label: 'Deposit', tone: 'green', icon: ArrowDownToLine },
  withdrawal: { label: 'Withdrawal', tone: 'amber', icon: ArrowUpRight },
  hold: { label: 'Escrow hold', tone: 'violet', icon: Lock },
  release_out: { label: 'Escrow released', tone: 'cyan', icon: Send },
  release_in: { label: 'Payout received', tone: 'green', icon: BadgeCheck },
  fee: { label: 'Platform fee', tone: 'neutral', icon: Percent },
  refund_in: { label: 'Escrow refund', tone: 'cyan', icon: RotateCcw },
};

const METHODS = [
  { value: 'card', label: 'Card', icon: CreditCard },
  { value: 'bank', label: 'Bank', icon: Landmark },
  { value: 'crypto', label: 'Crypto', icon: Coins },
];

function CurrencySelect({ value, onChange, currencies, filter }) {
  const list = filter ? currencies.filter(filter) : currencies;
  const groups = ['fiat', 'stablecoin', 'crypto'];
  return (
    <Select value={value} onChange={(e) => onChange(e.target.value)}>
      {groups.map((kind) => {
        const items = list.filter((c) => c.kind === kind);
        if (!items.length) return null;
        return (
          <optgroup key={kind} label={kind === 'fiat' ? 'Fiat' : kind === 'stablecoin' ? 'Stablecoins' : 'Crypto'}>
            {items.map((c) => <option key={c.code} value={c.code}>{c.code} · {c.name}</option>)}
          </optgroup>
        );
      })}
    </Select>
  );
}

function DepositModal({ open, onClose, currencies, onDone }) {
  const { byCode } = useCurrencies();
  const [currency, setCurrency] = useState('USD');
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState('card');
  const [phase, setPhase] = useState('form');
  const [error, setError] = useState('');
  const cur = byCode[currency] || { code: 'USD', symbol: '$', decimals: 2 };

  useEffect(() => {
    if (open) { setPhase('form'); setAmount(''); setError(''); }
  }, [open]);

  const valid = /^\d+(\.\d+)?$/.test(amount) && parseFloat(amount) > 0;

  const submit = async (e) => {
    e.preventDefault();
    if (!valid || phase !== 'form') return;
    setPhase('processing');
    setError('');
    const started = Date.now();
    try {
      await api.post('/api/wallet/deposit', { currency, amount, method });
      await wait(950 - (Date.now() - started));
      setPhase('done');
      onDone();
    } catch (err) {
      setError(err.message);
      setPhase('form');
    }
  };

  return (
    <Modal open={open} onClose={phase === 'processing' ? undefined : onClose} title={phase === 'done' ? 'Deposit complete' : 'Add funds'} subtitle={phase === 'done' ? undefined : 'Demo rails: no real payment is processed.'}>
      {phase === 'done' ? (
        <div className="pay-success">
          <SuccessCheck size={76} />
          <h3>Wallet topped up</h3>
          <p className="muted">{formatAmount(amount, cur)} {currency} added to your available balance.</p>
          <Button onClick={onClose}>Done</Button>
        </div>
      ) : (
        <form onSubmit={submit} className="stack">
          <Field label="Currency">
            <CurrencySelect value={currency} onChange={setCurrency} currencies={currencies} />
          </Field>
          <Field label="Amount" hint={`No fee on deposits · demo cap $10M equivalent`}>
            <Input
              suffix={currency}
              inputMode="decimal"
              placeholder="0.00"
              value={amount}
              onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ''))}
              autoFocus
            />
            <div className="row wrap" style={{ gap: 5 }}>
              {['100', '500', '1000', '5000'].map((v) => (
                <button type="button" key={v} className={`chip-select ${amount === v ? 'active' : ''}`} onClick={() => setAmount(v)}>{v}</button>
              ))}
            </div>
          </Field>
          <Field label="Funding source">
            <div className="method-row">
              {METHODS.map(({ value, label, icon: Icon }) => (
                <button
                  type="button"
                  key={value}
                  className={`method-btn ${method === value ? 'active' : ''}`}
                  onClick={() => setMethod(value)}
                >
                  <Icon size={16} />
                  {label}
                </button>
              ))}
            </div>
          </Field>
          {error && <p className="field-error">{error}</p>}
          <Button type="submit" block size="lg" loading={phase === 'processing'} disabled={!valid} icon={<ArrowDownToLine size={15} />}>
            {phase === 'processing' ? 'Settling deposit…' : `Deposit ${currency}`}
          </Button>
        </form>
      )}
    </Modal>
  );
}

function WithdrawModal({ open, onClose, currencies, balances, onDone }) {
  const { byCode } = useCurrencies();
  const funded = useMemo(() => Object.keys(balances || {}).filter((code) => parseFloat(balances[code]?.available) > 0), [balances]);
  const [currency, setCurrency] = useState(funded[0] || 'USD');
  const [amount, setAmount] = useState('');
  const [destination, setDestination] = useState('');
  const [phase, setPhase] = useState('form');
  const [error, setError] = useState('');
  const cur = byCode[currency] || { code: 'USD', symbol: '$', decimals: 2 };
  const available = balances?.[currency]?.available ?? '0';

  useEffect(() => {
    if (open) {
      setPhase('form');
      setAmount('');
      setDestination('');
      setError('');
      setCurrency(funded[0] || 'USD');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const valid = /^\d+(\.\d+)?$/.test(amount)
    && parseFloat(amount) > 0
    && parseFloat(amount) <= parseFloat(available)
    && destination.trim().length >= 4;

  const submit = async (e) => {
    e.preventDefault();
    if (!valid || phase !== 'form') return;
    setPhase('processing');
    setError('');
    const started = Date.now();
    try {
      await api.post('/api/wallet/withdraw', { currency, amount, destination: destination.trim() });
      await wait(950 - (Date.now() - started));
      setPhase('done');
      onDone();
    } catch (err) {
      setError(err.message);
      setPhase('form');
    }
  };

  return (
    <Modal open={open} onClose={phase === 'processing' ? undefined : onClose} title={phase === 'done' ? 'Withdrawal submitted' : 'Withdraw funds'} subtitle={phase === 'done' ? undefined : 'Demo rails: simulated payout, no real transfer.'}>
      {phase === 'done' ? (
        <div className="pay-success">
          <SuccessCheck size={76} color="#22d3ee" />
          <h3>On its way</h3>
          <p className="muted">{formatAmount(amount, cur)} {currency} is being sent to {destination}.</p>
          <Button onClick={onClose}>Done</Button>
        </div>
      ) : (
        <form onSubmit={submit} className="stack">
          {funded.length === 0 ? (
            <EmptyState icon={<WalletIcon size={20} />} title="No available balance" message="Deposit funds first, then withdraw." />
          ) : (
            <>
              <Field label="Currency" hint={`Available: ${formatAmount(available, cur)} ${currency}`}>
                <CurrencySelect
                  value={currency}
                  onChange={(v) => { setCurrency(v); setAmount(''); }}
                  currencies={currencies}
                  filter={(c) => funded.includes(c.code)}
                />
              </Field>
              <Field label="Amount">
                <Input
                  suffix={currency}
                  inputMode="decimal"
                  placeholder="0.00"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ''))}
                />
                <div className="row wrap" style={{ gap: 5 }}>
                  {[25, 50, 100].map((pct) => (
                    <button
                      type="button"
                      key={pct}
                      className="chip-select"
                      onClick={() => setAmount(((parseFloat(available) * pct) / 100).toFixed(cur.decimals))}
                    >
                      {pct}%
                    </button>
                  ))}
                  <button type="button" className="chip-select" onClick={() => setAmount(available)}>Max</button>
                </div>
              </Field>
              <Field label="Destination" hint="Crypto address, IBAN or account reference.">
                <Input
                  icon={<Landmark size={15} />}
                  placeholder={cur.kind === 'fiat' ? 'IBAN / account number' : `${cur.network || currency} address`}
                  value={destination}
                  onChange={(e) => setDestination(e.target.value)}
                />
              </Field>
            </>
          )}
          {error && <p className="field-error">{error}</p>}
          <Button type="submit" block size="lg" loading={phase === 'processing'} disabled={!valid} icon={<ArrowUpRight size={15} />}>
            {phase === 'processing' ? 'Submitting withdrawal…' : 'Withdraw'}
          </Button>
        </form>
      )}
    </Modal>
  );
}

export default function Wallet() {
  const { byCode, currencies } = useCurrencies();
  const toast = useToast();
  const [wallet, setWallet] = useState(null);
  const [txns, setTxns] = useState(null);
  const [modal, setModal] = useState(null);

  const load = useCallback(async () => {
    try {
      const [w, t] = await Promise.all([api.get('/api/wallet'), api.get('/api/wallet/transactions')]);
      setWallet(w.wallet);
      setTxns(t.transactions || []);
    } catch (err) {
      toast.error('Wallet unavailable', err.message);
    }
  }, [toast]);

  useEffect(() => { load(); }, [load]);
  useRealtimeEvent((ev) => { if (ev.type === 'wallet.updated') load(); });

  const balances = wallet?.balances || {};
  const entries = Object.entries(balances)
    .filter(([, b]) => parseFloat(b.available) > 0 || parseFloat(b.held) > 0)
    .sort((a, b) => ((parseFloat(b[1].available) + parseFloat(b[1].held)) * (byCode[b[0]]?.usdPerUnit || 0))
      - ((parseFloat(a[1].available) + parseFloat(a[1].held)) * (byCode[a[0]]?.usdPerUnit || 0)));

  const totalAvailable = entries.reduce((sum, [code, b]) => sum + parseFloat(b.available) * (byCode[code]?.usdPerUnit || 0), 0);
  const totalHeld = entries.reduce((sum, [code, b]) => sum + parseFloat(b.held) * (byCode[code]?.usdPerUnit || 0), 0);
  const usdPseudo = { kind: 'fiat', decimals: 2 };

  return (
    <div className="stack-lg">
      <div className="page-head" style={{ marginBottom: 0 }}>
        <div>
          <h1>Wallet</h1>
          <p className="sub">One balance per currency. Escrow holds are isolated from what you can spend.</p>
        </div>
        <div className="row wrap">
          <Button variant="secondary" icon={<ArrowUpRight size={15} />} onClick={() => setModal('withdraw')}>Withdraw</Button>
          <Button icon={<ArrowDownToLine size={15} />} onClick={() => setModal('deposit')}>Deposit</Button>
        </div>
      </div>

      <motion.div className="wallet-hero card" initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }}>
        <div>
          <span className="rail-title">Total available</span>
          <div className="wallet-hero-amount">
            $<AnimatedNumber value={totalAvailable.toFixed(2)} currency={usdPseudo} />
            <small>USD est.</small>
          </div>
          <div className="row wrap" style={{ gap: 8, marginTop: 8 }}>
            <Badge tone="violet"><Lock size={10} /> {formatUSD(totalHeld)} in escrow holds</Badge>
            <Badge tone="neutral">{entries.length} currencies</Badge>
          </div>
        </div>
        <div className="wallet-hero-icon"><WalletIcon size={30} strokeWidth={1.3} /></div>
      </motion.div>

      {wallet === null ? (
        <div className="balance-grid">
          {[0, 1, 2].map((i) => <Skeleton key={i} height={118} radius={16} />)}
        </div>
      ) : entries.length === 0 ? (
        <div className="card">
          <EmptyState
            icon={<WalletIcon size={22} />}
            title="Your wallet is empty"
            message="Deposit fiat, stablecoins or crypto to start funding escrows."
            action={<Button onClick={() => setModal('deposit')}>Add funds</Button>}
          />
        </div>
      ) : (
        <div className="balance-grid">
          {entries.map(([code, b], i) => {
            const cur = byCode[code] || { code, symbol: code[0], color: '#7c5cff', decimals: 2 };
            return (
              <motion.div
                key={code}
                className="balance-card card"
                initial={{ opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: i * 0.04 }}
              >
                <div className="row-between">
                  <span className="row" style={{ gap: 9 }}>
                    <CurrencyMark currency={cur} size={30} />
                    <span>
                      <strong className="balance-code">{code}</strong>
                      <span className="balance-name">{cur.name || code}</span>
                    </span>
                  </span>
                  <Badge tone={cur.kind === 'fiat' ? 'neutral' : cur.kind === 'stablecoin' ? 'green' : 'violet'}>
                    {cur.kind}
                  </Badge>
                </div>
                <div className="balance-amount">{formatAmount(b.available, cur)}</div>
                <div className="row-between">
                  <span className="faint" style={{ fontSize: 11 }}>
                    ≈ {formatUSD(parseFloat(b.available) * (cur.usdPerUnit || 0))}
                  </span>
                  {parseFloat(b.held) > 0 && (
                    <span className="badge badge-amber" style={{ height: 19, fontSize: 9.5 }}>
                      <Lock size={9} /> {formatAmount(b.held, cur)} held
                    </span>
                  )}
                </div>
              </motion.div>
            );
          })}
        </div>
      )}

      <div className="card">
        <div className="row-between" style={{ padding: '18px 20px', borderBottom: '1px solid var(--stroke)' }}>
          <h2 style={{ fontSize: 16 }}>Transactions</h2>
          <Badge tone="neutral">{txns?.length ?? 0}</Badge>
        </div>
        {txns === null ? (
          <div style={{ padding: 20 }} className="stack-sm"><Skeleton height={40} /><Skeleton height={40} /><Skeleton height={40} /></div>
        ) : txns.length === 0 ? (
          <EmptyState icon={<Banknote size={22} />} title="No movements yet" message="Deposits, holds, releases and refunds appear here." />
        ) : (
          <div className="table-wrap" style={{ border: 'none', borderRadius: 0, background: 'transparent' }}>
            <table className="data">
              <thead>
                <tr><th>Type</th><th>Description</th><th>Amount</th><th>When</th></tr>
              </thead>
              <tbody>
                {txns.map((t) => {
                  const meta = TX_META[t.type] || { label: t.type, tone: 'neutral', icon: Banknote };
                  const Icon = meta.icon;
                  const cur = byCode[t.currency];
                  return (
                    <tr key={t.id}>
                      <td>
                        <Badge tone={meta.tone}><Icon size={10} /> {meta.label}</Badge>
                      </td>
                      <td className="muted" style={{ maxWidth: 320 }}>{t.description}</td>
                      <td>
                        <span className={`txn-amount ${t.direction === 'in' ? 'in' : 'out'}`}>
                          {t.direction === 'in' ? '+' : '−'}{formatAmount(t.amount, cur)} {t.currency}
                        </span>
                      </td>
                      <td className="faint" style={{ fontSize: 11.5, whiteSpace: 'nowrap' }} title={formatDate(t.createdAt, { hour: '2-digit', minute: '2-digit' })}>
                        {timeAgo(t.createdAt)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <DepositModal open={modal === 'deposit'} onClose={() => setModal(null)} currencies={currencies} onDone={load} />
      <WithdrawModal open={modal === 'withdraw'} onClose={() => setModal(null)} currencies={currencies} balances={balances} onDone={load} />
    </div>
  );
}
