import React, { useCallback, useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Activity, BadgeCheck, BookOpen, Boxes, Gavel, RefreshCw, RotateCcw,
  ShieldAlert, ShieldCheck, Users, Wallet,
} from 'lucide-react';
import { api } from '../api.js';
import { useCurrencies, useToast } from '../state.jsx';
import {
  Avatar, Badge, Button, EmptyState, Skeleton, StatusBadge, Tabs, Textarea,
} from '../components/ui.jsx';
import { CountUp } from '../components/fx.jsx';
import Modal from '../components/Modal.jsx';
import {
  formatAmount, formatDate, timeAgo,
} from '../lib.js';

export default function Admin() {
  const { byCode } = useCurrencies();
  const toast = useToast();

  const [stats, setStats] = useState(null);
  const [disputes, setDisputes] = useState(null);
  const [audit, setAudit] = useState(null);
  const [error, setError] = useState('');
  const [tab, setTab] = useState('disputes');
  const [selected, setSelected] = useState(null);
  const [resolution, setResolution] = useState('release');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setError('');
    const [s, d, a] = await Promise.allSettled([
      api.get('/api/admin/stats'),
      api.get('/api/admin/disputes'),
      api.get('/api/admin/audit'),
    ]);
    if (s.status === 'fulfilled') setStats(s.value);
    else setError(s.reason?.message || 'Admin service unavailable');
    setDisputes(d.status === 'fulfilled' ? (d.value.disputes || []) : []);
    setAudit(a.status === 'fulfilled' ? (a.value.logs || []) : []);
  }, []);

  useEffect(() => { load(); }, [load]);

  const openDispute = (e) => {
    setSelected(e);
    setResolution('release');
    setNote('');
  };

  const resolve = async () => {
    if (!selected || busy) return;
    setBusy(true);
    try {
      await api.post(`/api/admin/disputes/${selected.id}/resolve`, { resolution, note });
      toast.success(
        'Dispute resolved',
        resolution === 'release' ? 'Funds released to the seller.' : 'Escrow refunded to the buyer.',
      );
      setSelected(null);
      await load();
    } catch (err) {
      toast.error('Could not resolve', err.message);
    } finally {
      setBusy(false);
    }
  };

  const core = stats?.core;
  const ledger = stats?.ledger;
  const escrowCount = core ? Object.values(core.escrowsByStatus || {}).reduce((a, b) => a + b, 0) : 0;
  const volume = Object.entries(core?.volumeByCurrency || {}).filter(([, v]) => parseFloat(v) > 0);

  return (
    <div className="stack-lg">
      <div className="page-head" style={{ marginBottom: 0 }}>
        <div>
          <h1>Admin console</h1>
          <p className="sub">
            Arbitration, platform metrics and audit trail. Served by the Rails admin API
            through the Go gateway.
          </p>
        </div>
        <div className="row">
          <Badge tone="violet"><ShieldCheck size={11} /> Administrator</Badge>
          <Button variant="secondary" size="sm" icon={<RefreshCw size={14} />} onClick={load}>Refresh</Button>
        </div>
      </div>

      {error && (
        <div className="banner error">
          <span>{error} · is the Rails service running on :8083?</span>
          <button type="button" className="btn btn-ghost btn-sm" onClick={load}>Retry</button>
        </div>
      )}

      <div className="stat-row">
        <div className="stat-card card">
          <div className="row-between"><span className="label">Users</span><span className="stat-icon"><Users size={15} /></span></div>
          <span className="value">{stats ? <CountUp value={core?.users || 0} /> : <Skeleton height={26} width={60} />}</span>
          <span className="meta">registered accounts</span>
        </div>
        <div className="stat-card card">
          <div className="row-between"><span className="label">Escrows</span><span className="stat-icon cyan"><Boxes size={15} /></span></div>
          <span className="value">{stats ? <CountUp value={escrowCount} /> : <Skeleton height={26} width={60} />}</span>
          <span className="meta">{core?.escrowsByStatus?.released || 0} released</span>
        </div>
        <div className="stat-card card">
          <div className="row-between"><span className="label">Open disputes</span><span className="stat-icon amber"><ShieldAlert size={15} /></span></div>
          <span className="value">{stats ? <CountUp value={core?.openDisputes || 0} /> : <Skeleton height={26} width={60} />}</span>
          <span className="meta">{disputes?.length || 0} in the queue</span>
        </div>
        <div className="stat-card card">
          <div className="row-between"><span className="label">Holds held</span><span className="stat-icon green"><Wallet size={15} /></span></div>
          <span className="value">{stats ? <CountUp value={ledger?.holdsHeld || 0} /> : <Skeleton height={26} width={60} />}</span>
          <span className="meta">{ledger?.journalEntries || 0} ledger entries</span>
        </div>
      </div>

      <div className="card card-pad">
        <div className="row-between wrap" style={{ gap: 12 }}>
          <div className="row wrap" style={{ gap: 7 }}>
            <span className="rail-title" style={{ marginRight: 4 }}>Volume</span>
            {volume.length === 0 && <span className="faint" style={{ fontSize: 12 }}>No escrow volume yet.</span>}
            {volume.slice(0, 10).map(([code, amount]) => {
              const cur = byCode[code];
              return (
                <span className="currency-pill" key={code}>
                  <span className="sym" style={{ background: cur?.color || '#7c5cff' }}>{cur?.symbol || code[0]}</span>
                  {formatAmount(amount, cur)} {code}
                </span>
              );
            })}
          </div>
          <span className="faint" style={{ fontSize: 11 }}>
            {stats ? `generated ${timeAgo(stats.generatedAt)}` : 'loading…'}
          </span>
        </div>
      </div>

      <Tabs
        tabs={[
          { value: 'disputes', label: 'Dispute queue', count: disputes?.length || 0 },
          { value: 'audit', label: 'Audit log', count: audit?.length || 0 },
        ]}
        value={tab}
        onChange={setTab}
      />

      {tab === 'disputes' && (
        <div className="card">
          {disputes === null ? (
            <div className="stack" style={{ padding: 20 }}><Skeleton height={54} /><Skeleton height={54} /><Skeleton height={54} /></div>
          ) : disputes.length === 0 ? (
            <EmptyState
              icon={<Gavel size={22} />}
              title="No open disputes"
              message="When a buyer or seller disputes an escrow, it appears here for arbitration."
            />
          ) : (
            <div className="table-wrap" style={{ border: 'none', borderRadius: 0, background: 'transparent' }}>
              <table className="data">
                <thead>
                  <tr><th>Escrow</th><th>Amount</th><th>Parties</th><th>Opened</th><th /></tr>
                </thead>
                <tbody>
                  {disputes.map((d) => {
                    const cur = byCode[d.currency];
                    return (
                      <tr key={d.id}>
                        <td>
                          <strong className="mono" style={{ fontSize: 12 }}>{d.reference}</strong>
                          <div className="faint" style={{ fontSize: 11.5, marginTop: 2 }}>{d.title}</div>
                        </td>
                        <td>
                          <strong>{formatAmount(d.amount, cur)}</strong>
                          <div className="faint" style={{ fontSize: 10.5 }}>{d.currency}</div>
                        </td>
                        <td>
                          <div className="row" style={{ gap: 6 }}>
                            <Avatar name={d.buyer?.name} size="sm" color={d.buyer?.avatarColor} />
                            <span style={{ fontSize: 11.5 }} className="muted">vs</span>
                            <Avatar name={d.seller?.name || d.sellerEmail} size="sm" color={d.seller?.avatarColor || '#22d3ee'} />
                          </div>
                        </td>
                        <td className="faint" style={{ fontSize: 11.5, whiteSpace: 'nowrap' }}>{timeAgo(d.dispute?.createdAt)}</td>
                        <td>
                          <Button size="sm" variant="secondary" onClick={() => openDispute(d)}>Review</Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {tab === 'audit' && (
        <div className="card">
          {audit === null ? (
            <div className="stack" style={{ padding: 20 }}><Skeleton height={40} /><Skeleton height={40} /></div>
          ) : audit.length === 0 ? (
            <EmptyState
              icon={<BookOpen size={22} />}
              title="No arbitration actions yet"
              message="Resolving a dispute writes an immutable audit entry here."
            />
          ) : (
            <div className="table-wrap" style={{ border: 'none', borderRadius: 0, background: 'transparent' }}>
              <table className="data">
                <thead><tr><th>When</th><th>Admin</th><th>Action</th><th>Escrow</th><th>Outcome</th><th>Note</th></tr></thead>
                <tbody>
                  {audit.map((log) => (
                    <tr key={log.id}>
                      <td className="faint" style={{ fontSize: 11.5, whiteSpace: 'nowrap' }}>{formatDate(log.created_at, { hour: '2-digit', minute: '2-digit' })}</td>
                      <td>{log.admin_email}</td>
                      <td><Badge tone="violet">{log.action}</Badge></td>
                      <td className="mono" style={{ fontSize: 11.5 }}>{log.escrow_reference || '—'}</td>
                      <td><Badge tone={log.resolution === 'release' ? 'green' : 'cyan'}>{log.resolution || '—'}</Badge></td>
                      <td className="muted" style={{ maxWidth: 240, fontSize: 12 }}>{log.note || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      <Modal
        open={!!selected}
        onClose={() => setSelected(null)}
        title={selected ? `Dispute · ${selected.reference}` : 'Dispute'}
        subtitle={selected?.title}
        width={620}
        footer={(
          <>
            <Button variant="ghost" onClick={() => setSelected(null)}>Close</Button>
            <Button
              variant={resolution === 'release' ? 'success' : 'danger'}
              loading={busy}
              onClick={resolve}
              icon={resolution === 'release' ? <BadgeCheck size={14} /> : <RotateCcw size={14} />}
            >
              {resolution === 'release' ? 'Release to seller' : 'Refund buyer'}
            </Button>
          </>
        )}
      >
        {selected && (
          <div className="stack">
            <div className="row-between wrap" style={{ gap: 8 }}>
              <StatusBadge status={selected.status} />
              <span className="mono faint" style={{ fontSize: 11.5 }}>
                {formatAmount(selected.amount, byCode[selected.currency])} {selected.currency}
              </span>
            </div>

            <div className="admin-parties">
              <div className="party-card">
                <Avatar name={selected.buyer?.name} color={selected.buyer?.avatarColor} />
                <div className="party-info"><strong>{selected.buyer?.name}</strong><span>{selected.buyer?.email}</span></div>
                <Badge tone="cyan">Buyer</Badge>
              </div>
              <div className="party-card">
                <Avatar name={selected.seller?.name || selected.sellerEmail} color={selected.seller?.avatarColor || '#22d3ee'} />
                <div className="party-info"><strong>{selected.seller?.name || selected.sellerEmail}</strong><span>{selected.seller?.email || 'Not joined yet'}</span></div>
                <Badge tone="violet">Seller</Badge>
              </div>
            </div>

            <div className="dispute-quote">
              <span className="rail-title">Buyer/seller claim</span>
              <p>{selected.dispute?.reason}</p>
              <span className="faint" style={{ fontSize: 10.5 }}>opened {timeAgo(selected.dispute?.createdAt)}</span>
            </div>

            <div>
              <div className="field-label" style={{ marginBottom: 8 }}>Resolution</div>
              <div className="resolution-grid">
                <button type="button" className={`resolution-option ${resolution === 'release' ? 'active release' : ''}`} onClick={() => setResolution('release')}>
                  <BadgeCheck size={18} />
                  <strong>Release to seller</strong>
                  <span>Pay the seller the held amount minus the platform fee.</span>
                </button>
                <button type="button" className={`resolution-option ${resolution === 'refund' ? 'active refund' : ''}`} onClick={() => setResolution('refund')}>
                  <RotateCcw size={18} />
                  <strong>Refund buyer</strong>
                  <span>Return the full held amount to the buyer's wallet.</span>
                </button>
              </div>
              {resolution === 'release' && !selected.sellerId && (
                <p className="field-error" style={{ marginTop: 8 }}>The seller has not joined XCROW yet, so a release is not possible.</p>
              )}
            </div>

            <div>
              <div className="field-label" style={{ marginBottom: 6 }}>Arbitrator note <span className="faint">(optional, visible to both parties)</span></div>
              <Textarea
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Evidence reviewed: delivered files matched the brief…"
                rows={3}
                maxLength={1000}
              />
            </div>

            <div className="row" style={{ gap: 8, color: 'var(--amber)', fontSize: 11.5 }}>
              <Activity size={13} />
              This action moves real ledger balances and is recorded in the audit log.
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
