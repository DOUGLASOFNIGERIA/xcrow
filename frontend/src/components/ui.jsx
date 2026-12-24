import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { AlertCircle, Check, Copy } from 'lucide-react';
import { cls, statusMeta, TONE_CLASS, initials } from '../lib.js';

const VARIANTS = {
  primary: 'btn-primary',
  secondary: 'btn-secondary',
  ghost: 'btn-ghost',
  danger: 'btn-danger',
  success: 'btn-success',
};

export function Button({
  variant = 'primary', size, block, loading, icon, children, className = '', disabled, ...rest
}) {
  return (
    <motion.button
      whileTap={{ scale: 0.97 }}
      className={cls('btn', VARIANTS[variant] || 'btn-primary', size && `btn-${size}`, block && 'btn-block', className)}
      disabled={loading || disabled}
      {...rest}
    >
      {loading ? <span className="spinner" /> : icon}
      {children}
    </motion.button>
  );
}

export function Badge({ tone = 'neutral', dot, children, className = '' }) {
  return (
    <span className={cls('badge', TONE_CLASS[tone] || 'badge-neutral', className)}>
      {dot && <span className="dot" />}
      {children}
    </span>
  );
}

export function StatusBadge({ status }) {
  const meta = statusMeta(status);
  return <Badge tone={meta.tone} dot>{meta.label}</Badge>;
}

export function Avatar({ name, color = '#7c5cff', size = 'md' }) {
  return (
    <span className={`avatar avatar-${size}`} style={{ background: color }}>
      {initials(name)}
    </span>
  );
}

export function Field({ label, hint, error, right, children }) {
  return (
    <div className="field">
      {(label || right) && (
        <div className="field-label">
          <span>{label}</span>
          {right}
        </div>
      )}
      {children}
      {error ? (
        <span className="field-error"><AlertCircle size={12} />{error}</span>
      ) : hint ? (
        <span className="field-hint">{hint}</span>
      ) : null}
    </div>
  );
}

export function Input({ icon, suffix, trailing, error, className = '', ...rest }) {
  return (
    <div className={cls('input-shell', error && 'is-error', className)}>
      {icon && <span className="input-icon">{icon}</span>}
      <input {...rest} />
      {suffix && <span className="input-suffix">{suffix}</span>}
      {trailing}
    </div>
  );
}

export function Textarea({ className = '', ...rest }) {
  return <textarea className={cls('input-area', className)} {...rest} />;
}

export function Select({ children, className = '', ...rest }) {
  return (
    <div className={cls('input-shell', className)}>
      <select {...rest}>{children}</select>
    </div>
  );
}

export function CurrencyMark({ currency, size = 28 }) {
  if (!currency) return null;
  return (
    <span
      className="currency-mark"
      style={{
        width: size,
        height: size,
        fontSize: size * 0.42,
        background: `${currency.color}1f`,
        color: currency.color,
        borderColor: `${currency.color}55`,
      }}
    >
      {currency.symbol || currency.code.slice(0, 2)}
    </span>
  );
}

export function CopyButton({ value, label = 'Copy' }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="btn btn-ghost btn-sm"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setCopied(true);
          window.setTimeout(() => setCopied(false), 1500);
        } catch {
          /* clipboard unavailable */
        }
      }}
    >
      {copied ? <Check size={13} /> : <Copy size={13} />}
      {copied ? 'Copied' : label}
    </button>
  );
}

export function EmptyState({ icon, title, message, action }) {
  return (
    <div className="empty-state">
      {icon && <div className="empty-icon">{icon}</div>}
      <strong style={{ color: 'var(--text)', fontSize: 15 }}>{title}</strong>
      {message && <p style={{ maxWidth: 380, fontSize: 13.5 }}>{message}</p>}
      {action}
    </div>
  );
}

export function Skeleton({ height = 16, width = '100%', radius = 8, style }) {
  return <div className="skeleton" style={{ height, width, borderRadius: radius, ...style }} />;
}

export function Spinner({ size = 16 }) {
  return <span className="spinner" style={{ width: size, height: size }} />;
}

export function ProgressBar({ value = 0, tone = 'var(--grad-primary)', height = 6 }) {
  return (
    <div className="progress-track" style={{ height }}>
      <motion.div
        className="progress-fill"
        style={{ background: tone }}
        initial={{ width: 0 }}
        animate={{ width: `${Math.max(0, Math.min(100, value))}%` }}
        transition={{ duration: 0.8, ease: [0.16, 1, 0.3, 1] }}
      />
    </div>
  );
}

export function Stepper({ steps, current }) {
  return (
    <div className="stepper">
      {steps.map((step, i) => {
        const done = i < current;
        const active = i === current;
        return (
          <div key={step} className={cls('stepper-item', done && 'done', active && 'active')}>
            <div className="stepper-rail">
              <motion.span
                className="stepper-dot"
                initial={false}
                animate={{ scale: active ? 1.08 : 1 }}
              >
                {done ? <Check size={11} /> : i + 1}
              </motion.span>
              {i < steps.length - 1 && <span className="stepper-line"><span style={{ width: done ? '100%' : '0%' }} /></span>}
            </div>
            <span className="stepper-label">{step}</span>
          </div>
        );
      })}
    </div>
  );
}

export function Tabs({ tabs, value, onChange }) {
  return (
    <div className="tabs">
      {tabs.map((tab) => (
        <button
          key={tab.value}
          type="button"
          className={cls('tab', value === tab.value && 'active')}
          onClick={() => onChange(tab.value)}
        >
          {value === tab.value && <motion.span layoutId="tab-pill" className="tab-pill" transition={{ type: 'spring', stiffness: 420, damping: 34 }} />}
          <span className="tab-label">{tab.label}{tab.count != null && <em>{tab.count}</em>}</span>
        </button>
      ))}
    </div>
  );
}
