import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  ArrowLeft, BadgeCheck, CalendarClock, FilePlus2, Gavel, Lock, MessageSquare,
  PackageCheck, Send, ShieldAlert, StickyNote, Timer, UserPlus, Wallet, XCircle,
} from 'lucide-react';
import { api } from '../api.js';
import {
  useAuth, useCurrencies, useRealtimeEvent, useToast,
} from '../state.jsx';
import {
  Avatar, Badge, Button, CopyButton, CurrencyMark, EmptyState, Field,
  Skeleton, StatusBadge, Stepper, Textarea,
} from '../components/ui.jsx';
import { RiskGauge } from '../components/fx.jsx';
import Modal from '../components/Modal.jsx';
import {
  deadlineInfo, formatAmount, formatDate, timeAgo,
} from '../lib.js';

const EVENT_META = {
  created: { icon: FilePlus2, tone: 'violet' },
  funded: { icon: Lock, tone: 'cyan' },
  delivered: { icon: PackageCheck, tone: 'violet' },
  released: { icon: BadgeCheck, tone: 'green' },
  disputed: { icon: ShieldAlert, tone: 'rose' },
  resolved: { icon: Gavel, tone: 'green' },
  cancelled: { icon: XCircle, tone: 'neutral' },
  participant_joined: { icon: UserPlus, tone: 'cyan' },
  admin_note: { icon: StickyNote, tone: 'amber' },
};

const STEP_CURRENT = {
  awaiting_funds: 1, funded: 2, delivered: 3, released: 4,
  disputed: 3, refunded: 4, cancelled: 0,
};

export default function EscrowDetail() {
  const { id } = useParams();
  const { user } = useAuth();
  const { byCode } = useCurrencies();
  const toast = useToast();
  const navigate = useNavigate();

  const [escrow, setEscrow] = useState(null);
  const [messages, setMessages] = useState([]);
  const [wallet, setWallet] = useState(null);
  const [error, setError] = useState('');
  const [modal, setModal] = useState(null);
  const [reason, setReason] = useState('');
  const [busyAction, setBusyAction] = useState('');
  const [draft, setDraft] = useState('');
  const chatRef = useRef(null);
  const [, setTick] = useState(0);

  const load = async () => {
    try {
      const data = await api.get(`/api/escrows/${id}`);
      setEscrow(data.escrow);
      setMessages(data.messages || []);
      setError('');
    } catch (err) {
      setError(err.message);
    }
  };

  const loadWallet = () => api.get('/api/wallet').then((d) => setWallet(d.wallet)).catch(() => {});

  useEffect(() => { load(); loadWallet(); }, [id]);
  useEffect(() => {
    const t = window.setInterval(() => setTick((v) => v + 1), 30000);
    return () => window.clearInterval(t);
  }, []);
  useEffect(() => {
    const el = chatRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages]);

  useRealtimeEvent((ev) => {
    if (ev.type === 'escrow.updated' && ev.data?.escrowId === id) load();
    if (ev.type === 'chat.message' && ev.data?.escrowId === id) {
      setMessages((prev) => (prev.some((m) => m.id === ev.data.id) ? prev : [...prev, ev.data]));
    }
  });

  const currency = escrow ? byCode[escrow.currency] : null;
  const decimals = currency?.decimals ?? 2;
  const available = wallet?.balances?.[escrow?.currency]?.available ?? '0';
  const deadline = escrow ? deadlineInfo(escrow.deadlineAt) : null;

  const runAction = async (action, payload = {}) => {
    setBusyAction(action);
    try {
      await api.post(`/api/escrows/${id}/${action}`, payload);
      setModal(null);
      setReason('');
      toast.success('Done', {
        fund: 'Funds secured in escrow.',
        deliver: 'Delivery marked. The buyer was notified.',
        release: 'Funds released to the seller.',
        dispute: 'Dispute opened. Arbitration will review it.',
        cancel: 'Escrow cancelled.',
      }[action]);
      await load();
      loadWallet();
    } catch (err) {
      toast.error('Action failed', err.message);
    } finally {
      setBusyAction('');
    }
  };

  const send = async (e) => {
    e.preventDefault();
    const body = draft.trim();
    if (!body) return;
    setDraft('');
    try {
      const m = await api.post(`/api/escrows/${id}/messages`, { body });
      setMessages((prev) => (prev.some((x) => x.id === m.id) ? prev : [...prev, m]));
    } catch (err) {
      toast.error('Message failed', err.message);
      setDraft(body);
    }
  };

  const can = useMemo(() => {
    if (!escrow) return {};
    return {
      fund: escrow.role === 'buyer' && escrow.status === 'awaiting_funds',
      cancel: escrow.role === 'buyer' && escrow.status === 'awaiting_funds',
      deliver: escrow.role === 'seller' && escrow.status === 'funded',
      release: escrow.role === 'buyer' && ['funded', 'delivered'].includes(escrow.status),
      dispute: ['buyer', 'seller'].includes(escrow.role) && ['funded', 'delivered'].includes(escrow.status),
    };
  }, [escrow]);

  if (error) {
    return (
      <div className="card" style={{ maxWidth: 560, margin: '40px auto' }}>
        <EmptyState
          icon={<ShieldAlert size={22} />}
          title="Escrow unavailable"
          message={error}
          action={<Button variant="secondary" onClick={() => navigate('/app')}>Back to dashboard</Button>}
        />
      </div>
    );
  }

  if (!escrow) {
    return (
      <div className="stack">
        <Skeleton height={28} width={220} />
        <Skeleton height={150} radius={20} />
        <div className="detail-grid">
          <Skeleton height={340} radius={20} />
          <Skeleton height={340} radius={20} />
        </div>
      </div>
    );
  }

  const timeline = [...escrow.timeline].reverse();

  return (
    <div className="stack-lg">
      <div>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => navigate('/app')}>
          <ArrowLeft size={14} /> Dashboard
        </button>

        <motion.div
          className="detail-head card"
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45 }}
        >
          <div className="row-between wrap" style={{ gap: 18 }}>
            <div style={{ minWidth: 0 }}>
              <div className="row wrap" style={{ gap: 10 }}>
                <StatusBadge status={escrow.status} />
                <span className="mono faint" style={{ fontSize: 11 }}>{escrow.reference}</span>
                <CopyButton value={escrow.reference} label="Copy ref" />
              </div>
              <h1 className="detail-title">{escrow.title}</h1>
              <p className="muted" style={{ fontSize: 13, marginTop: 6, maxWidth: 640 }}>
                {escrow.description || 'No description provided.'}
              </p>
            </div>
            <div className="detail-amount">
              <div className="detail-amount-main">
                <CurrencyMark currency={currency} size={36} />
                <strong>{formatAmount(escrow.amount, currency)}</strong>
              </div>
              <span>{escrow.currency}</span>
            </div>
          </div>

          <div style={{ marginTop: 22 }}>
            <Stepper steps={['Created', 'Funded', 'Delivered', 'Released']} current={STEP_CURRENT[escrow.status] ?? 0} />
          </div>

          {(escrow.status === 'disputed' || escrow.status === 'refunded' || escrow.status === 'cancelled') && (
            <div className={`banner ${escrow.status === 'disputed' ? 'error' : 'info'}`} style={{ margin: '16px 0 0' }}>
              {escrow.status === 'disputed' && <ShieldAlert size={15} />}
              {escrow.status === 'refunded' && <BadgeCheck size={15} />}
              {escrow.status === 'cancelled' && <XCircle size={15} />}
              <span style={{ flex: 1 }}>
                {escrow.status === 'disputed' && `Dispute open: ${escrow.dispute?.reason}`}
                {escrow.status === 'refunded' && 'Arbitration refunded this escrow to the buyer.'}
                {escrow.status === 'cancelled' && 'This escrow was cancelled.'}
              </span>
            </div>
          )}

          <div className="row wrap" style={{ marginTop: 18, gap: 9 }}>
            {can.fund && (
              <Button icon={<Lock size={15} />} onClick={() => { setModal('fund'); loadWallet(); }}>
                Fund escrow
              </Button>
            )}
            {can.deliver && (
              <Button icon={<PackageCheck size={15} />} loading={busyAction === 'deliver'} onClick={() => runAction('deliver')}>
                Mark delivered
              </Button>
            )}
            {can.release && (
              <Button variant="success" icon={<BadgeCheck size={15} />} onClick={() => setModal('release')}>
                Release funds
              </Button>
            )}
            {can.dispute && (
              <Button variant="danger" icon={<ShieldAlert size={15} />} onClick={() => setModal('dispute')}>
                Open dispute
              </Button>
            )}
            {can.cancel && (
              <Button variant="ghost" onClick={() => setModal('cancel')}>Cancel escrow</Button>
            )}
            {escrow.status === 'released' && <Badge tone="green" dot>Escrow complete</Badge>}
          </div>
        </motion.div>
      </div>

      <div className="detail-grid">
        <div className="stack">
          <div className="card card-pad">
            <div className="row-between" style={{ marginBottom: 18 }}>
              <h2 className="card-title">Timeline</h2>
              <span className="faint" style={{ fontSize: 11 }}>{escrow.timeline.length} events</span>
            </div>
            <div className="timeline">
              {timeline.map((ev, i) => {
                const meta = EVENT_META[ev.type] || { icon: StickyNote, tone: 'neutral' };
                const Icon = meta.icon;
                return (
                  <motion.div
                    key={ev.id}
                    className="tl-item"
                    initial={{ opacity: 0, x: -10 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ delay: Math.min(i * 0.05, 0.5), duration: 0.4 }}
                  >
                    <span className={`tl-icon ${meta.tone}`}><Icon size={14} /></span>
                    <div className="tl-body">
                      <div className="row-between" style={{ gap: 10 }}>
                        <strong>{ev.message}</strong>
                        <em>{timeAgo(ev.at)}</em>
                      </div>
                      {ev.actorName && <span className="tl-actor">by {ev.actorName}</span>}
                    </div>
                  </motion.div>
                );
              })}
            </div>
          </div>

          <div className="card chat">
            <div className="chat-head">
              <span className="row" style={{ gap: 8 }}><MessageSquare size={15} /> Escrow chat</span>
              <span className="badge badge-neutral">{messages.length}</span>
            </div>
            <div className="chat-body" ref={chatRef}>
              {messages.length === 0 && (
                <p className="faint" style={{ fontSize: 12, textAlign: 'center', padding: '26px 10px' }}>
                  No messages yet. Agree the details here so everything is on record.
                </p>
              )}
              {messages.map((m) => {
                const mine = m.senderId === user.id;
                return (
                  <motion.div
                    key={m.id}
                    className={`chat-msg ${mine ? 'mine' : ''}`}
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                  >
                    {!mine && <Avatar name={m.senderName} size="sm" color="#22d3ee" />}
                    <div className="chat-bubble">
                      {!mine && <strong>{m.senderName}</strong>}
                      <p>{m.body}</p>
                      <em>{timeAgo(m.createdAt)}</em>
                    </div>
                  </motion.div>
                );
              })}
            </div>
            <form className="chat-input" onSubmit={send}>
              <input
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder="Message the other party…"
                maxLength={4000}
                aria-label="Message"
              />
              <Button type="submit" size="sm" icon={<Send size={14} />} disabled={!draft.trim()}>
                Send
              </Button>
            </form>
          </div>
        </div>

        <aside className="stack">
          <div className="rail-card card">
            <span className="rail-title">Parties</span>
            <div className="party-card">
              <Avatar name={escrow.buyer?.name} color={escrow.buyer?.avatarColor} />
              <div className="party-info">
                <strong>{escrow.buyer?.name}{escrow.buyer?.id === user.id ? ' (you)' : ''}</strong>
                <span>{escrow.buyer?.email}</span>
              </div>
              <Badge tone="cyan">Buyer</Badge>
            </div>
            <div className="party-card">
              <Avatar name={escrow.seller?.name || escrow.sellerEmail} color={escrow.seller?.avatarColor || '#22d3ee'} />
              <div className="party-info">
                <strong>{escrow.seller?.name || escrow.sellerEmail}{escrow.seller?.id === user.id ? ' (you)' : ''}</strong>
                <span>{escrow.seller?.email || 'Invited · not joined yet'}</span>
              </div>
              <Badge tone="violet">Seller</Badge>
            </div>
          </div>

          <div className="rail-card card">
            <span className="rail-title">Money</span>
            <div className="money-row"><span>Escrow amount</span><strong>{formatAmount(escrow.amount, currency)} {escrow.currency}</strong></div>
            <div className="money-row"><span>Platform fee {(escrow.feeQuote?.feeBps ?? 150) / 100}%</span>
              <strong>{escrow.platformFee ? `${formatAmount(escrow.platformFee, currency)} ${escrow.currency}` : 'on release'}</strong>
            </div>
            <div className="money-row"><span>Seller receives</span>
              <strong>{escrow.netToSeller ? `${formatAmount(escrow.netToSeller, currency)} ${escrow.currency}` : 'pending'}</strong>
            </div>
            {escrow.holdId && (
              <div className="money-row"><span>Hold</span><span className="mono faint" style={{ fontSize: 10.5 }}>{escrow.holdId}</span></div>
            )}
            {escrow.feeQuote && <RiskGauge score={escrow.feeQuote.riskScore} band={escrow.feeQuote.riskBand} size={130} />}
          </div>

          <div className="rail-card card">
            <span className="rail-title">Details</span>
            <div className="meta-row"><CalendarClock size={13} /><span>Created</span><em>{formatDate(escrow.createdAt)}</em></div>
            {escrow.deadlineAt && (
              <div className="meta-row">
                <Timer size={13} />
                <span>Deadline</span>
                <em className={deadline?.overdue ? 'overdue' : ''}>{deadline?.overdue ? `overdue by ${deadline.label}` : deadline?.label}</em>
              </div>
            )}
            {escrow.fundedAt && <div className="meta-row"><Lock size={13} /><span>Funded</span><em>{formatDate(escrow.fundedAt)}</em></div>}
            {escrow.releasedAt && <div className="meta-row"><BadgeCheck size={13} /><span>Settled</span><em>{formatDate(escrow.releasedAt)}</em></div>}
            {escrow.feeQuote && (
              <div className="meta-row"><Gavel size={13} /><span>Risk engine</span><em>{escrow.feeQuote.engine}</em></div>
            )}
          </div>

          {escrow.dispute && (
            <div className="rail-card card dispute-card">
              <span className="rail-title">Dispute</span>
              <div className="row-between"><Badge tone={escrow.dispute.status === 'open' ? 'rose' : 'green'} dot>{escrow.dispute.status}</Badge><span className="faint" style={{ fontSize: 11 }}>{timeAgo(escrow.dispute.createdAt)}</span></div>
              <p style={{ fontSize: 12.5, color: 'var(--muted)' }}>{escrow.dispute.reason}</p>
              {escrow.dispute.adminNote && <p style={{ fontSize: 12, color: 'var(--amber)' }}>Arbitrator: {escrow.dispute.adminNote}</p>}
            </div>
          )}
        </aside>
      </div>

      <Modal
        open={modal === 'fund'}
        onClose={() => setModal(null)}
        title="Fund this escrow"
        subtitle="The amount moves from your wallet into a secure escrow hold."
      >
        <div className="stack">
          <div className="confirm-summary">
            <div className="row-between"><span className="faint">Escrow</span><span className="mono">{escrow.reference}</span></div>
            <div className="row-between"><span className="faint">Amount</span><strong>{formatAmount(escrow.amount, currency)} {escrow.currency}</strong></div>
            <div className="row-between"><span className="faint">Wallet available</span><span>{formatAmount(available, currency)} {escrow.currency}</span></div>
          </div>
          {parseFloat(available) < parseFloat(escrow.amount) && (
            <div className="banner error" style={{ margin: 0 }}>
              Your {escrow.currency} balance is too low. Top up your wallet first.
            </div>
          )}
          <div className="row" style={{ justifyContent: 'flex-end', gap: 8 }}>
            <Button variant="ghost" onClick={() => setModal(null)}>Cancel</Button>
            <Button
              icon={<Lock size={14} />}
              loading={busyAction === 'fund'}
              onClick={() => runAction('fund')}
              disabled={parseFloat(available) < parseFloat(escrow.amount)}
            >
              Fund escrow
            </Button>
          </div>
        </div>
      </Modal>

      <Modal
        open={modal === 'release'}
        onClose={() => setModal(null)}
        title="Release funds"
        subtitle="This pays the seller and completes the escrow. It cannot be undone."
      >
        <div className="stack">
          <div className="confirm-summary">
            <div className="row-between"><span className="faint">Escrow amount</span><strong>{formatAmount(escrow.amount, currency)} {escrow.currency}</strong></div>
            <div className="row-between"><span className="faint">Platform fee ({((escrow.feeQuote?.feeBps ?? 150) / 100).toFixed(2)}%)</span><span>{formatAmount(((parseFloat(escrow.amount) * (escrow.feeQuote?.feeBps ?? 150)) / 10000).toFixed(decimals), currency)} {escrow.currency}</span></div>
            <div className="row-between"><span className="faint">Seller receives</span><strong>{formatAmount((parseFloat(escrow.amount) * (1 - (escrow.feeQuote?.feeBps ?? 150) / 10000)).toFixed(decimals), currency)} {escrow.currency}</strong></div>
          </div>
          <div className="row" style={{ justifyContent: 'flex-end', gap: 8 }}>
            <Button variant="ghost" onClick={() => setModal(null)}>Not yet</Button>
            <Button variant="success" icon={<BadgeCheck size={14} />} loading={busyAction === 'release'} onClick={() => runAction('release')}>
              Release to seller
            </Button>
          </div>
        </div>
      </Modal>

      <Modal
        open={modal === 'dispute'}
        onClose={() => setModal(null)}
        title="Open a dispute"
        subtitle="An XCROW arbitrator reviews the evidence and releases or refunds."
      >
        <div className="stack">
          <Field label="What went wrong?" hint="Be specific: what was promised vs. delivered.">
            <Textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="The delivered files are incomplete: the agreed 3 revisions are missing…"
              rows={5}
              maxLength={2000}
            />
          </Field>
          <div className="row" style={{ justifyContent: 'flex-end', gap: 8 }}>
            <Button variant="ghost" onClick={() => setModal(null)}>Cancel</Button>
            <Button variant="danger" icon={<ShieldAlert size={14} />} loading={busyAction === 'dispute'} disabled={reason.trim().length < 10} onClick={() => runAction('dispute', { reason })}>
              Submit dispute
            </Button>
          </div>
        </div>
      </Modal>

      <Modal open={modal === 'cancel'} onClose={() => setModal(null)} title="Cancel escrow?">
        <div className="stack">
          <p className="muted" style={{ fontSize: 13 }}>
            Nothing was funded yet, so no money moves. The seller will be notified.
          </p>
          <div className="row" style={{ justifyContent: 'flex-end', gap: 8 }}>
            <Button variant="ghost" onClick={() => setModal(null)}>Keep it</Button>
            <Button variant="danger" loading={busyAction === 'cancel'} onClick={() => runAction('cancel')}>Cancel escrow</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
