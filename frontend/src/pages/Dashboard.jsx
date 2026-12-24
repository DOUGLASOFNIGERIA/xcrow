import React, {
  useCallback, useEffect, useMemo, useState,
} from 'react';
import { useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  ArrowDownToLine, ArrowUpRight, Boxes, CircleDollarSign, Clock3,
  PlusCircle, ShieldCheck, Sparkles, Wallet as WalletIcon,
} from 'lucide-react';
import { api } from '../api.js';
import {
  useAuth, useCurrencies, useRealtimeEvent, useToast,
} from '../state.jsx';
import {
  Avatar, Button, CurrencyMark, EmptyState, Skeleton, Tabs,
} from '../components/ui.jsx';
import { AnimatedNumber, CountUp } from '../components/fx.jsx';
import EscrowCard from '../components/EscrowCard.jsx';
import { formatAmount, formatUSD } from '../lib.js';

const FILTERS = [
  { value: 'all', label: 'All' },
  { value: 'action', label: 'Needs you' },
  { value: 'active', label: 'Active' },
  { value: 'disputed', label: 'Disputed' },
  { value: 'done', label: 'Completed' },
];

const ACTIVE = ['awaiting_funds', 'funded', 'delivered', 'disputed'];
const DONE = ['released', 'refunded', 'cancelled'];

function needsAction(e) {
  return (e.role === 'buyer' && (e.status === 'awaiting_funds' || e.status === 'delivered'))
    || (e.role === 'seller' && e.status === 'funded');
}

function greeting() {
  const h = new Date().getHours();
  if (h < 12) return 'Good morning';
  if (h < 18) return 'Good afternoon';
  return 'Good evening';
}

export default function Dashboard() {
  const { user } = useAuth();
  const { byCode } = useCurrencies();
  const toast = useToast();
  const navigate = useNavigate();
  const [escrows, setEscrows] = useState(null);
  const [wallet, setWallet] = useState(null);
  const [filter, setFilter] = useState('all');
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const [e, w] = await Promise.all([api.get('/api/escrows'), api.get('/api/wallet')]);
      setEscrows(e.escrows || []);
      setWallet(w.wallet);
      setError('');
    } catch (err) {
      setError(err.message);
    }
  }, []);

  useEffect(() => { load(); }, [load]);
  useRealtimeEvent((ev) => {
    if (['escrow.updated', 'wallet.updated', 'notification'].includes(ev.type)) load();
  });

  const balances = useMemo(() => Object.entries(wallet?.balances || {})
    .filter(([, b]) => parseFloat(b.available) > 0 || parseFloat(b.held) > 0)
    .sort((a, b) => ((parseFloat(b[1].available) + parseFloat(b[1].held)) * (byCode[b[0]]?.usdPerUnit || 0))
      - ((parseFloat(a[1].available) + parseFloat(a[1].held)) * (byCode[a[0]]?.usdPerUnit || 0))), [wallet, byCode]);

  const totalUsd = balances.reduce(
    (sum, [code, b]) => sum + (parseFloat(b.available) + parseFloat(b.held)) * (byCode[code]?.usdPerUnit || 0),
    0,
  );

  const list = escrows || [];
  const active = list.filter((e) => ACTIVE.includes(e.status));
  const action = list.filter(needsAction);
  const disputed = list.filter((e) => e.status === 'disputed');
  const done = list.filter((e) => DONE.includes(e.status));
  const heldUsd = list
    .filter((e) => ['funded', 'delivered', 'disputed'].includes(e.status))
    .reduce((sum, e) => sum + parseFloat(e.amount) * (byCode[e.currency]?.usdPerUnit || 0), 0);

  const filtered = useMemo(() => {
    switch (filter) {
      case 'action': return action;
      case 'active': return active;
      case 'disputed': return disputed;
      case 'done': return done;
      default: return list;
    }
  }, [filter, list, action, active, disputed, done]);

  const usdPseudo = { kind: 'fiat', decimals: 2 };

  return (
    <div>
      <div className="dash-head">
        <div>
          <motion.h1 initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}>
            {greeting()}, {user?.name?.split(' ')[0]}.
          </motion.h1>
          <p className="sub">
            {action.length > 0
              ? `${action.length} escrow${action.length > 1 ? 's' : ''} waiting on you.`
              : 'Everything is settled up. Ready for the next deal?'}
          </p>
        </div>
        <div className="row wrap">
          <Button variant="secondary" icon={<ArrowDownToLine size={15} />} onClick={() => navigate('/app/wallet')}>
            Top up
          </Button>
          <Button icon={<PlusCircle size={15} />} onClick={() => navigate('/app/escrows/new')}>
            New escrow
          </Button>
        </div>
      </div>

      {error && (
        <div className="banner error">
          {error}
          <button type="button" className="btn btn-ghost btn-sm" onClick={load}>Retry</button>
        </div>
      )}

      <div className="stat-row">
        <motion.div className="stat-card card" initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.02 }}>
          <div className="row-between"><span className="label">Active escrows</span><span className="stat-icon"><Boxes size={15} /></span></div>
          <span className="value"><CountUp value={active.length} /></span>
          <span className="meta">{list.length} lifetime</span>
        </motion.div>
        <motion.div className="stat-card card" initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.06 }}>
          <div className="row-between"><span className="label">Needs you</span><span className="stat-icon amber"><Clock3 size={15} /></span></div>
          <span className="value"><CountUp value={action.length} /></span>
          <span className="meta">{action.length ? 'Fund, deliver or release' : 'Nothing pending'}</span>
        </motion.div>
        <motion.div className="stat-card card" initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.1 }}>
          <div className="row-between"><span className="label">In escrow</span><span className="stat-icon cyan"><ShieldCheck size={15} /></span></div>
          <span className="value">${formatUSD(heldUsd)}</span>
          <span className="meta">across held currencies</span>
        </motion.div>
        <motion.div className="stat-card card" initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.14 }}>
          <div className="row-between"><span className="label">Completed</span><span className="stat-icon green"><Sparkles size={15} /></span></div>
          <span className="value"><CountUp value={done.filter((e) => e.status === 'released').length} /></span>
          <span className="meta">released cleanly</span>
        </motion.div>
      </div>

      <div className="dash-grid">
        <section>
          <div className="row-between" style={{ marginBottom: 14, flexWrap: 'wrap', gap: 10 }}>
            <Tabs
              tabs={FILTERS.map((f) => ({
                ...f,
                count: f.value === 'all' ? list.length
                  : f.value === 'action' ? action.length
                    : f.value === 'active' ? active.length
                      : f.value === 'disputed' ? disputed.length
                        : done.length,
              }))}
              value={filter}
              onChange={setFilter}
            />
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => navigate('/app/wallet')}>
              Wallet <ArrowUpRight size={13} />
            </button>
          </div>

          {escrows === null ? (
            <div className="escrow-list">
              {[0, 1, 2, 3].map((i) => <Skeleton key={i} height={168} radius={16} />)}
            </div>
          ) : filtered.length === 0 ? (
            <div className="card">
              <EmptyState
                icon={<Boxes size={22} />}
                title={filter === 'all' ? 'No escrows yet' : 'Nothing in this filter'}
                message={filter === 'all'
                  ? 'Create your first escrow and invite a counterparty by email.'
                  : 'Try another filter, or start a new escrow.'}
                action={filter === 'all' && (
                  <Button size="sm" onClick={() => navigate('/app/escrows/new')}>Create escrow</Button>
                )}
              />
            </div>
          ) : (
            <div className="escrow-list">
              {filtered.map((e, i) => <EscrowCard key={e.id} escrow={e} index={i} />)}
            </div>
          )}
        </section>

        <aside className="stack">
          <div className="rail-card card">
            <div className="row-between">
              <span className="rail-title">Wallet balance</span>
              <WalletIcon size={15} className="faint" />
            </div>
            <div className="wallet-total">
              $<AnimatedNumber value={totalUsd.toFixed(2)} currency={usdPseudo} />
              {' '}<small>USD est.</small>
            </div>
            <div>
              {balances.length === 0 && (
                <p className="faint" style={{ fontSize: 12 }}>Your wallet is empty. Top up to fund escrows.</p>
              )}
              {balances.slice(0, 4).map(([code, b]) => {
                const cur = byCode[code];
                return (
                  <div className="balance-row" key={code}>
                    <CurrencyMark currency={cur || { code, color: '#7c5cff', symbol: code[0] }} size={22} />
                    <span className="grow">{code}</span>
                    <span className="mono" style={{ fontSize: 12 }}>{formatAmount(b.available, cur)}</span>
                    {parseFloat(b.held) > 0 && (
                      <span className="badge badge-amber" style={{ height: 18, fontSize: 9.5 }}>
                        {formatAmount(b.held, cur)} held
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
            <div className="row" style={{ gap: 8 }}>
              <Button size="sm" variant="secondary" block icon={<ArrowDownToLine size={14} />} onClick={() => navigate('/app/wallet')}>Deposit</Button>
              <Button size="sm" variant="secondary" block icon={<ArrowUpRight size={14} />} onClick={() => navigate('/app/wallet')}>Withdraw</Button>
            </div>
          </div>

          <div className="rail-card card">
            <div className="row-between">
              <span className="rail-title">Action center</span>
              {action.length > 0 && <span className="badge badge-amber">{action.length}</span>}
            </div>
            {action.length === 0 && (
              <div className="row" style={{ gap: 10, color: 'var(--muted)', fontSize: 12.5, padding: '6px 0' }}>
                <CircleDollarSign size={16} style={{ color: 'var(--green)' }} />
                All clear. No escrow needs your signature.
              </div>
            )}
            {action.slice(0, 4).map((e) => (
              <button
                type="button"
                key={e.id}
                className="action-item"
                onClick={() => navigate(`/app/escrows/${e.id}`)}
              >
                <Avatar name={e.title} size="sm" color={byCode[e.currency]?.color || '#7c5cff'} />
                <span style={{ minWidth: 0 }}>
                  <strong style={{ fontSize: 12.5, display: 'block' }}>{e.title}</strong>
                  <span className="faint" style={{ fontSize: 11 }}>
                    {e.role === 'buyer'
                      ? (e.status === 'awaiting_funds' ? 'Fund this escrow' : 'Review & release')
                      : 'Mark as delivered'}
                  </span>
                </span>
              </button>
            ))}
          </div>

          <div className="rail-card card hint-card">
            <span className="rail-title">Escrow tip</span>
            <p style={{ fontSize: 12.5, color: 'var(--muted)' }}>
              Keep the deliverable inside the escrow chat. Messages and timeline events are
              your evidence if a dispute is opened.
            </p>
          </div>
        </aside>
      </div>
    </div>
  );
}
