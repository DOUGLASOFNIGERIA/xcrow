import React, { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowRight, Check, Eye, EyeOff, KeyRound, Lock, Mail, User,
} from 'lucide-react';
import AuthLayout from '../components/AuthLayout.jsx';
import CodeInput from '../components/CodeInput.jsx';
import {
  Button, Field, Input,
} from '../components/ui.jsx';
import { Confetti, Shake, SuccessCheck } from '../components/fx.jsx';
import { useAuth, useToast } from '../state.jsx';

const STEPS = ['Account', 'Verify', 'Ready'];

const STRENGTH = [
  { label: 'Too weak', color: '#fb7185' },
  { label: 'Weak', color: '#fb7185' },
  { label: 'Fair', color: '#fbbf24' },
  { label: 'Good', color: '#22d3ee' },
  { label: 'Strong', color: '#34d399' },
];

function passwordScore(pw) {
  let s = 0;
  if (pw.length >= 10) s += 1;
  if (pw.length >= 14) s += 1;
  if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) s += 1;
  if (/\d/.test(pw)) s += 1;
  if (/[^A-Za-z0-9]/.test(pw)) s += 1;
  return Math.min(s, 4);
}

const stepVariants = {
  enter: { opacity: 0, x: 46, filter: 'blur(4px)' },
  center: { opacity: 1, x: 0, filter: 'blur(0px)' },
  exit: { opacity: 0, x: -46, filter: 'blur(4px)' },
};

export default function Register() {
  const {
    register, verifyEmail, isAuthed,
  } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();

  const [step, setStep] = useState(0);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [code, setCode] = useState('');
  const [devCode, setDevCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [shake, setShake] = useState(0);
  const [doneName, setDoneName] = useState('');

  const score = passwordScore(password);
  const strength = STRENGTH[score];
  const emailOk = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim());
  const canSubmit = name.trim().length >= 2 && emailOk && password.length >= 10 && score >= 2;

  useEffect(() => {
    if (step !== 2) return undefined;
    const t = window.setTimeout(() => navigate('/app'), 2400);
    return () => window.clearTimeout(t);
  }, [step, navigate]);

  if (isAuthed && step < 2) return <Navigate to="/app" replace />;

  const submitAccount = async (e) => {
    e.preventDefault();
    if (!canSubmit || busy) return;
    setBusy(true);
    setError('');
    try {
      const res = await register(name.trim(), email.trim(), password);
      setDevCode(res.devCode || '');
      setDoneName(res.user?.name || name.trim());
      setStep(1);
      toast.info('Account created', 'Enter the 6-digit code to verify your email.');
    } catch (err) {
      setError(err.message);
      setShake((k) => k + 1);
    } finally {
      setBusy(false);
    }
  };

  const submitCode = async (e) => {
    e.preventDefault();
    if (code.length < 6 || busy) return;
    setBusy(true);
    setError('');
    try {
      await verifyEmail(email.trim(), code);
      setStep(2);
    } catch (err) {
      setError(err.message);
      setShake((k) => k + 1);
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthLayout mode="register">
      <div className="auth-card">
        <div className="auth-steps">
          {STEPS.map((label, i) => (
            <React.Fragment key={label}>
              {i > 0 && <span className="auth-step-line" />}
              <div className={`auth-step ${i === step ? 'active' : ''} ${i < step ? 'done' : ''}`}>
                <span className="auth-step-dot">{i < step ? <Check size={10} /> : i + 1}</span>
                {label}
              </div>
            </React.Fragment>
          ))}
        </div>

        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={step}
            variants={stepVariants}
            initial="enter"
            animate="center"
            exit="exit"
            transition={{ duration: 0.32, ease: [0.16, 1, 0.3, 1] }}
          >
            {step === 0 && (
              <>
                <h1>Create your account</h1>
                <p className="auth-sub">One account for every escrow, wallet and dispute.</p>
                <form className="auth-form" onSubmit={submitAccount}>
                  <Shake trigger={shake}>
                    <div className="stack">
                      <Field label="Full name">
                        <Input
                          icon={<User size={16} />}
                          placeholder="Ada Lovelace"
                          value={name}
                          onChange={(e) => setName(e.target.value)}
                          autoComplete="name"
                          required
                        />
                      </Field>
                      <Field label="Email">
                        <Input
                          icon={<Mail size={16} />}
                          type="email"
                          placeholder="you@company.com"
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          autoComplete="email"
                          required
                        />
                      </Field>
                      <Field label="Password" hint="At least 10 characters with a letter and a number.">
                        <Input
                          icon={<Lock size={16} />}
                          type={showPw ? 'text' : 'password'}
                          placeholder="••••••••••"
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          autoComplete="new-password"
                          required
                          trailing={(
                            <button type="button" className="pw-toggle" onClick={() => setShowPw((v) => !v)} aria-label={showPw ? 'Hide password' : 'Show password'}>
                              {showPw ? <EyeOff size={16} /> : <Eye size={16} />}
                            </button>
                          )}
                        />
                      </Field>
                      {password.length > 0 && (
                        <div>
                          <div className="strength-meter">
                            {[0, 1, 2, 3].map((i) => (
                              <span key={i} style={{ background: i < Math.max(score, 1) ? strength.color : undefined }} />
                            ))}
                          </div>
                          <div className="strength-label">
                            <span>Password strength</span>
                            <span style={{ color: strength.color, fontWeight: 650 }}>{strength.label}</span>
                          </div>
                        </div>
                      )}
                    </div>
                  </Shake>

                  {error && <p className="field-error">{error}</p>}

                  <Button type="submit" block size="lg" loading={busy} disabled={!canSubmit} icon={<ArrowRight size={16} />}>
                    Create account
                  </Button>
                  <p className="faint" style={{ fontSize: 11 }}>
                    By continuing you agree to XCROW's demo terms. This is a demonstration app
                    and does not move real money.
                  </p>
                </form>
                <p className="auth-switch">
                  Already have an account? <Link to="/login">Sign in</Link>
                </p>
              </>
            )}

            {step === 1 && (
              <>
                <h1>Verify your email</h1>
                <p className="auth-sub">
                  We sent a 6-digit code to <strong style={{ color: 'var(--text)' }}>{email}</strong>.
                </p>
                <form className="auth-form" onSubmit={submitCode}>
                  <Shake trigger={shake}>
                    <div className="stack">
                      <CodeInput value={code} onChange={setCode} error={!!error} autoFocus />
                      {devCode && (
                        <div className="dev-hint">
                          <KeyRound size={13} />
                          Demo inbox · code <strong>{devCode}</strong>
                          <button type="button" onClick={() => setCode(devCode)}>Autofill</button>
                        </div>
                      )}
                    </div>
                  </Shake>
                  {error && <p className="field-error">{error}</p>}
                  <Button type="submit" block size="lg" loading={busy} disabled={code.length < 6}>
                    Verify & continue
                  </Button>
                </form>
                <p className="auth-switch">
                  Wrong email? <a href="/register">Start over</a>
                </p>
              </>
            )}

            {step === 2 && (
              <div className="auth-success">
                <Confetti burstKey={1} />
                <SuccessCheck size={92} />
                <h2>Welcome to XCROW, {doneName.split(' ')[0]}.</h2>
                <p>Your account is verified and your multi-currency wallet is ready.</p>
                <Button size="lg" icon={<ArrowRight size={16} />} onClick={() => navigate('/app')}>
                  Enter the dashboard
                </Button>
              </div>
            )}
          </motion.div>
        </AnimatePresence>
      </div>
    </AuthLayout>
  );
}
