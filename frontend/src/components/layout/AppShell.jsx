import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  NavLink, Outlet, useLocation, useNavigate, useOutlet,
} from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Bell, Box, LayoutDashboard, LogOut, MessageSquare, PlusCircle, Settings,
  ShieldAlert, ShieldCheck, Wallet, Zap,
} from 'lucide-react';
import { Logo } from '../Logo.jsx';
import {
  Avatar, Badge, Button, EmptyState,
} from '../ui.jsx';
import Modal from '../Modal.jsx';
import {
  useAuth, useRealtime, useRealtimeEvent,
} from '../../state.jsx';
import { api } from '../../api.js';
import { cls, timeAgo } from '../../lib.js';

const NAV = [
  { to: '/app', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/app/escrows/new', label: 'New escrow', icon: PlusCircle },
  { to: '/app/wallet', label: 'Wallet', icon: Wallet },
  { to: '/app/settings', label: 'Settings', icon: Settings },
];

const TITLES = {
  '/app': 'Dashboard',
  '/app/escrows/new': 'New escrow',
  '/app/wallet': 'Wallet',
  '/app/settings': 'Settings',
  '/app/admin': 'Admin console',
};

const NOTIF_ICON = {
  payment: <Zap size={15} />,
  dispute: <ShieldAlert size={15} />,
  chat: <MessageSquare size={15} />,
  escrow: <Box size={15} />,
  admin: <ShieldCheck size={15} />,
};

export default function AppShell() {
  const { user, logout } = useAuth();
  const { connected } = useRealtime();
  const navigate = useNavigate();
  const location = useLocation();
  const outlet = useOutlet();
  const [notes, setNotes] = useState([]);
  const [unread, setUnread] = useState(0);
  const [notesOpen, setNotesOpen] = useState(false);

  const loadNotes = useCallback(() => {
    api.get('/api/notifications')
      .then((d) => { setNotes(d.notifications || []); setUnread(d.unread || 0); })
      .catch(() => {});
  }, []);

  useEffect(() => { loadNotes(); }, [loadNotes, location.pathname]);

  useRealtimeEvent((ev) => {
    if (ev.type === 'notification') loadNotes();
  });

  const title = useMemo(() => {
    if (location.pathname.startsWith('/app/escrows/') && location.pathname !== '/app/escrows/new') return 'Escrow detail';
    return TITLES[location.pathname] || 'XCROW';
  }, [location.pathname]);

  const markRead = async () => {
    try {
      await api.post('/api/notifications/read-all', {});
      loadNotes();
    } catch { /* ignore */ }
  };

  const openNotification = (n) => {
    setNotesOpen(false);
    if (n.escrowId) navigate(`/app/escrows/${n.escrowId}`);
  };

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand"><Logo /></div>

        <div className="nav-group">
          <div className="nav-label">Workspace</div>
          {NAV.map(({ to, label, icon: Icon, end }) => (
            <NavLink key={to} to={to} end={end} className={({ isActive }) => cls('nav-item', isActive && 'active')}>
              <Icon size={17} />
              <span>{label}</span>
            </NavLink>
          ))}
          {user?.role === 'admin' && (
            <NavLink to="/app/admin" className={({ isActive }) => cls('nav-item', isActive && 'active')}>
              <ShieldCheck size={17} />
              <span>Admin console</span>
            </NavLink>
          )}
        </div>

        <div className="sidebar-footer">
          <div
            className="user-chip"
            onClick={() => navigate('/app/settings')}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => { if (e.key === 'Enter') navigate('/app/settings'); }}
          >
            <Avatar name={user?.name} color={user?.avatarColor} size="sm" />
            <div className="meta">
              <strong>{user?.name}</strong>
              <span>{user?.email}</span>
            </div>
            <button
              type="button"
              className="btn btn-ghost btn-icon btn-sm"
              aria-label="Sign out"
              onClick={(e) => {
                e.stopPropagation();
                logout().then(() => navigate('/'));
              }}
            >
              <LogOut size={14} />
            </button>
          </div>
          <p className="faint" style={{ fontSize: 10.5, padding: '0 8px' }}>XCROW demo · v1.0</p>
        </div>
      </aside>

      <div className="main-col">
        <header className="topbar">
          <div className="mobile-brand"><Logo size={22} withWord={false} /></div>
          <span className="topbar-title">{title}</span>
          <div className="grow" />
          <span className={cls('live-pill', connected && 'on')}>
            <span className={connected ? 'pulse-dot' : 'idle-dot'} />
            {connected ? 'Live' : 'Offline'}
          </span>
          <button type="button" className="btn btn-ghost btn-icon" onClick={() => setNotesOpen(true)} aria-label="Notifications">
            <Bell size={18} />
            {unread > 0 && <span className="bell-count">{unread > 9 ? '9+' : unread}</span>}
          </button>
          <Button size="sm" icon={<PlusCircle size={15} />} onClick={() => navigate('/app/escrows/new')} className="hide-sm">
            New escrow
          </Button>
        </header>

        <main className="page">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={location.pathname}
              initial={{ opacity: 0, y: 12, filter: 'blur(3px)' }}
              animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
              exit={{ opacity: 0, y: -8, filter: 'blur(3px)' }}
              transition={{ duration: 0.22, ease: 'easeOut' }}
            >
              {outlet}
            </motion.div>
          </AnimatePresence>
        </main>
      </div>

      <Modal
        open={notesOpen}
        onClose={() => setNotesOpen(false)}
        title="Notifications"
        subtitle={unread ? `${unread} unread` : 'You are all caught up'}
        width={480}
        footer={(
          <Button variant="secondary" size="sm" onClick={markRead} disabled={!unread}>Mark all read</Button>
        )}
      >
        {notes.length === 0 ? (
          <EmptyState
            icon={<Bell size={22} />}
            title="Nothing here yet"
            message="Escrow updates, payouts and disputes will land here in real time."
          />
        ) : (
          <div className="notif-list">
            {notes.map((n) => (
              <button key={n.id} type="button" className={cls('notif-item', !n.read && 'unread')} onClick={() => openNotification(n)}>
                <span className="notif-icon">{NOTIF_ICON[n.type] || <Bell size={15} />}</span>
                <span className="notif-body">
                  <strong>{n.title}</strong>
                  <span>{n.body}</span>
                  <em>{timeAgo(n.createdAt)}</em>
                </span>
                {!n.read && <span className="notif-dot" />}
              </button>
            ))}
          </div>
        )}
      </Modal>
    </div>
  );
}
