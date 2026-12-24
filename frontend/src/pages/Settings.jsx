import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  BadgeCheck, Fingerprint, KeyRound, LogOut, Mail, Palette, ScanFace,
  ShieldCheck, UserRound,
} from 'lucide-react';
import { api } from '../api.js';
import { useAuth, useToast } from '../state.jsx';
import {
  Avatar, Badge, Button, Field, Input, Select,
} from '../components/ui.jsx';
import { SuccessCheck } from '../components/fx.jsx';
import { formatDate } from '../lib.js';

const PALETTE = ['#7c5cff', '#22d3ee', '#f59e0b', '#34d399', '#f472b6', '#60a5fa', '#fb7185', '#a78bfa'];

const COUNTRIES = [
  ['US', 'United States'], ['GB', 'United Kingdom'], ['NG', 'Nigeria'], ['KE', 'Kenya'],
  ['ZA', 'South Africa'], ['IN', 'India'], ['DE', 'Germany'], ['FR', 'France'],
  ['BR', 'Brazil'], ['AE', 'United Arab Emirates'], ['JP', 'Japan'], ['AU', 'Australia'],
];

function Switch({ checked, onChange, disabled }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      className={`switch ${checked ? 'on' : ''}`}
      onClick={onChange}
    >
      <span />
    </button>
  );
}

export default function Settings() {
  const {
    user, setUser, logout,
  } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();

  const [name, setName] = useState(user?.name || '');
  const [color, setColor] = useState(user?.avatarColor || '#7c5cff');
  const [savingProfile, setSavingProfile] = useState(false);

  const [pw, setPw] = useState({ current: '', next: '', confirm: '' });
  const [savingPw, setSavingPw] = useState(false);

  const [twoFAPassword, setTwoFAPassword] = useState('');
  const [twoFABusy, setTwoFABusy] = useState(false);

  const [kyc, setKyc] = useState({ fullName: user?.name || '', documentType: 'passport', country: 'US' });
  const [kycBusy, setKycBusy] = useState(false);

  // A pending identity check completes asynchronously on the core service.
  useEffect(() => {
    if (user?.kycStatus !== 'pending') return undefined;
    const timer = window.setInterval(async () => {
      try {
        const data = await api.get('/api/me');
        if (data.user.kycStatus === 'verified') {
          setUser(data.user);
          toast.success('Identity verified', 'Your trust level just increased.');
          window.clearInterval(timer);
        }
      } catch { /* keep waiting */ }
    }, 2000);
    return () => window.clearInterval(timer);
  }, [user?.kycStatus, setUser, toast]);

  const saveProfile = async () => {
    setSavingProfile(true);
    try {
      const res = await api.patch('/api/me', { name, avatarColor: color });
      setUser(res.user);
      toast.success('Profile saved', 'Your counterparties will see the update.');
    } catch (err) {
      toast.error('Could not save profile', err.message);
    } finally {
      setSavingProfile(false);
    }
  };

  const changePassword = async (e) => {
    e.preventDefault();
    if (pw.next !== pw.confirm) {
      toast.error('Passwords do not match', 'Re-type the new password.');
      return;
    }
    setSavingPw(true);
    try {
      await api.post('/api/me/password', { currentPassword: pw.current, newPassword: pw.next });
      setPw({ current: '', next: '', confirm: '' });
      toast.success('Password updated', 'Other sessions were signed out.');
    } catch (err) {
      toast.error('Could not update password', err.message);
    } finally {
      setSavingPw(false);
    }
  };

  const toggle2FA = async () => {
    if (!twoFAPassword) {
      toast.info('Password required', 'Enter your password to change two-factor.');
      return;
    }
    setTwoFABusy(true);
    try {
      const enabled = !user.twoFAEnabled;
      await api.post('/api/me/2fa', { enabled, password: twoFAPassword });
      setUser({ ...user, twoFAEnabled: enabled });
      setTwoFAPassword('');
      toast.success(enabled ? 'Two-factor enabled' : 'Two-factor disabled');
    } catch (err) {
      toast.error('Could not update 2FA', err.message);
    } finally {
      setTwoFABusy(false);
    }
  };

  const submitKYC = async (e) => {
    e.preventDefault();
    setKycBusy(true);
    try {
      await api.post('/api/me/kyc', kyc);
      setUser({ ...user, kycStatus: 'pending' });
      toast.info('Verification started', 'Simulated provider check usually takes a few seconds.');
    } catch (err) {
      toast.error('Could not start verification', err.message);
    } finally {
      setKycBusy(false);
    }
  };

  const kycTone = { verified: 'green', pending: 'amber', none: 'neutral' }[user?.kycStatus] || 'neutral';

  return (
    <div className="stack-lg">
      <div className="page-head" style={{ marginBottom: 0 }}>
        <div>
          <h1>Settings</h1>
          <p className="sub">Profile, identity verification and account security.</p>
        </div>
        <Badge tone={kycTone} dot>{user?.kycStatus === 'verified' ? 'KYC verified' : user?.kycStatus === 'pending' ? 'KYC pending' : 'KYC not started'}</Badge>
      </div>

      <div className="settings-grid">
        <motion.section className="card card-pad settings-card" initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }}>
          <div className="settings-title">
            <span className="stat-icon"><UserRound size={15} /></span>
            <div><h2>Profile</h2><p className="muted">How you appear to counterparties.</p></div>
          </div>

          <div className="avatar-editor">
            <Avatar name={name || user?.name} color={color} size="lg" />
            <div style={{ flex: 1 }}>
              <div className="field-label">Avatar color</div>
              <div className="swatches">
                {PALETTE.map((c) => (
                  <button
                    key={c}
                    type="button"
                    className={`swatch ${color === c ? 'active' : ''}`}
                    style={{ background: c }}
                    onClick={() => setColor(c)}
                    aria-label={`Avatar color ${c}`}
                  />
                ))}
              </div>
            </div>
          </div>

          <Field label="Display name">
            <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} />
          </Field>
          <Field label="Email" hint="Email changes need re-verification and are disabled in this demo.">
            <Input value={user?.email || ''} icon={<Mail size={15} />} disabled />
          </Field>
          <div className="row-between">
            <span className="faint" style={{ fontSize: 11 }}>Member since {formatDate(user?.createdAt)}</span>
            <Button size="sm" loading={savingProfile} onClick={saveProfile} icon={<Palette size={14} />}>Save profile</Button>
          </div>
        </motion.section>

        <motion.section className="card card-pad settings-card" initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.05 }}>
          <div className="settings-title">
            <span className="stat-icon cyan"><Fingerprint size={15} /></span>
            <div><h2>Identity verification</h2><p className="muted">Higher limits and a trust badge.</p></div>
          </div>

          {user?.kycStatus === 'verified' && (
            <div className="kyc-verified">
              <SuccessCheck size={66} />
              <div>
                <strong>Identity verified</strong>
                <p className="muted" style={{ fontSize: 12 }}>You passed the simulated provider check.</p>
              </div>
            </div>
          )}

          {user?.kycStatus === 'pending' && (
            <div className="kyc-scan">
              <motion.div className="kyc-scan-line" animate={{ top: ['0%', '100%', '0%'] }} transition={{ duration: 2.6, repeat: Infinity, ease: 'easeInOut' }} />
              <ScanFace size={40} />
              <p>Checking your document…</p>
              <span className="faint" style={{ fontSize: 11 }}>Usually a few seconds in demo mode</span>
            </div>
          )}

          {(user?.kycStatus === 'none' || !user?.kycStatus) && (
            <form className="stack" onSubmit={submitKYC}>
              <Field label="Full legal name">
                <Input value={kyc.fullName} onChange={(e) => setKyc({ ...kyc, fullName: e.target.value })} placeholder="As on your document" />
              </Field>
              <Field label="Document type">
                <Select value={kyc.documentType} onChange={(e) => setKyc({ ...kyc, documentType: e.target.value })}>
                  <option value="passport">Passport</option>
                  <option value="national_id">National ID</option>
                  <option value="drivers_license">Driver's license</option>
                </Select>
              </Field>
              <Field label="Country">
                <Select value={kyc.country} onChange={(e) => setKyc({ ...kyc, country: e.target.value })}>
                  {COUNTRIES.map(([code, label]) => <option key={code} value={code}>{label}</option>)}
                </Select>
              </Field>
              <Button type="submit" size="sm" loading={kycBusy} icon={<ScanFace size={14} />}>Start verification</Button>
            </form>
          )}
        </motion.section>

        <motion.section className="card card-pad settings-card" initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.1 }}>
          <div className="settings-title">
            <span className="stat-icon amber"><KeyRound size={15} /></span>
            <div><h2>Security</h2><p className="muted">Passwords and two-factor.</p></div>
          </div>

          <div className="security-row">
            <div>
              <strong>Two-factor authentication</strong>
              <p className="muted">A one-time code is required at sign-in.</p>
            </div>
            <Switch checked={!!user?.twoFAEnabled} onChange={toggle2FA} disabled={twoFABusy} />
          </div>
          <div className="row" style={{ gap: 8 }}>
            <Input
              type="password"
              placeholder={user?.twoFAEnabled ? 'Password to disable 2FA' : 'Password to enable 2FA'}
              value={twoFAPassword}
              onChange={(e) => setTwoFAPassword(e.target.value)}
              style={{ flex: 1 }}
            />
            <Button size="sm" variant="secondary" onClick={toggle2FA} loading={twoFABusy}>
              {user?.twoFAEnabled ? 'Disable' : 'Enable'}
            </Button>
          </div>

          <hr className="divider" />

          <form className="stack" onSubmit={changePassword}>
            <Field label="Current password">
              <Input type="password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} autoComplete="current-password" />
            </Field>
            <Field label="New password" hint="10+ characters, letter and number.">
              <Input type="password" value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} autoComplete="new-password" />
            </Field>
            <Field label="Confirm new password">
              <Input type="password" value={pw.confirm} onChange={(e) => setPw({ ...pw, confirm: e.target.value })} autoComplete="new-password" />
            </Field>
            <Button type="submit" size="sm" loading={savingPw} disabled={!pw.current || !pw.next}>Update password</Button>
          </form>
        </motion.section>

        <motion.section className="card card-pad settings-card" initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.15 }}>
          <div className="settings-title">
            <span className="stat-icon green"><ShieldCheck size={15} /></span>
            <div><h2>Session</h2><p className="muted">This device is signed in.</p></div>
          </div>
          <div className="trust-row">
            <BadgeCheck size={15} />
            <span>Access tokens rotate every 2 hours; refresh tokens are single-use.</span>
          </div>
          <div className="trust-row">
            <Badge tone={user?.twoFAEnabled ? 'green' : 'neutral'} dot>{user?.twoFAEnabled ? '2FA on' : '2FA off'}</Badge>
            <Badge tone="violet">Trust {user?.trustPoints ?? 0}</Badge>
            <Badge tone="neutral">{user?.role}</Badge>
          </div>
          <Button
            variant="danger"
            size="sm"
            icon={<LogOut size={14} />}
            onClick={() => logout().then(() => navigate('/'))}
          >
            Sign out of this device
          </Button>
        </motion.section>
      </div>
    </div>
  );
}
