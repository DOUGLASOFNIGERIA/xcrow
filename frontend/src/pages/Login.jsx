import React, { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowRight, Eye, EyeOff, KeyRound, Lock, Mail, ShieldCheck,
} from 'lucide-react';
import AuthLayout from '../components/AuthLayout.jsx';
import CodeInput from '../components/CodeInput.jsx';
import { Button, Field, Input } from '../components/ui.jsx';
import { Shake } from '../components/fx.jsx';
import { useAuth, useToast } from '../state.jsx';

const variants = {
  enter: { opacity: 0, x: 42, filter: 'blur(4px)' },
  center: { opacity: 1, x: 0, filter: 'blur(0px)' },
  exit: { opacity: 0, x: -42, filter: 'blur(4px)' },
};

export default function Login() {
  const {
    login, verifyTwoFactor, isAuthed,
  } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const from = location.state?.from || '/app';

  const [mode, setMode] = useState('password');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [challengeId, setChallengeId] = useState('');
  const [devCode, setDevCode] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [shake, setShake] = useState(0);

  useEffect(() => {
    if (isAuthed) navigate(from, { replace: true });
    // Only on mount: post-login navigation is explicit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const submitPassword = async (e) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const data = await login(email.trim(), password);
      if (data.twoFactorRequired) {
        setChallengeId(data.challengeId);
        setDevCode(data.devCode || '');
        setMode('2fa');
        toast.info('Two-factor required', 'Enter the 6-digit code to finish signing in.');
        return;
      }
      toast.success('Welcome back', data.user?.name ? `Signed in as ${data.user.name}` : undefined);
      navigate(from, { replace: true });
    } catch (err) {
      setError(err.message);
      setShake((k) => k + 1);
    } finally {
      setBusy(false);
    }
  };

  const submit2fa = async (e) => {
    e.preventDefault();
    if (code.length < 6 || busy) return;
    setBusy(true);
    setError('');
    try {
      await verifyTwoFactor(challengeId, code);
      toast.success('Welcome back', 'Two-factor verified.');
      navigate(from, { replace: true });
    } catch (err) {
      setError(err.message);
      setShake((k) => k + 1);
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthLayout mode="login">
      <div className="auth-card">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={mode}
            variants={variants}
            initial="enter"
            animate="center"
            exit="exit"
            transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
          >
            {mode === 'password' ? (
              <>
                <h1>Sign in</h1>
                <p className="auth-sub">Pick up where your escrows left off.</p>
                <form className="auth-form" onSubmit={submitPassword}>
                  <Shake trigger={shake}>
                    <div className="stack">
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
                      <Field label="Password">
                        <Input
                          icon={<Lock size={16} />}
                          type={showPw ? 'text' : 'password'}
                          placeholder="••••••••••"
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          autoComplete="current-password"
                          required
                          trailing={(
                            <button type="button" className="pw-toggle" onClick={() => setShowPw((v) => !v)} aria-label={showPw ? 'Hide password' : 'Show password'}>
                              {showPw ? <EyeOff size={16} /> : <Eye size={16} />}
                            </button>
                          )}
                        />
                      </Field>
                    </div>
                  </Shake>
                  {error && <p className="field-error">{error}</p>}
                  <Button type="submit" block size="lg" loading={busy} disabled={!email || !password} icon={<ArrowRight size={16} />}>
                    Continue
                  </Button>
                </form>
                <p className="auth-switch">
                  New to XCROW? <Link to="/register">Create an account</Link>
                </p>
              </>
            ) : (
              <>
                <h1>Two-factor check</h1>
                <p className="auth-sub">Enter the 6-digit code to finish signing in.</p>
                <form className="auth-form" onSubmit={submit2fa}>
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
                  <Button type="submit" block size="lg" loading={busy} disabled={code.length < 6} icon={<ShieldCheck size={16} />}>
                    Verify & sign in
                  </Button>
                  <Button type="button" variant="ghost" size="sm" onClick={() => { setMode('password'); setCode(''); setError(''); }}>
                    Back to password
                  </Button>
                </form>
              </>
            )}
          </motion.div>
        </AnimatePresence>
      </div>
    </AuthLayout>
  );
}
