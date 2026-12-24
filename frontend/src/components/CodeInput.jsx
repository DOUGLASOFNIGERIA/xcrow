import React, { useRef } from 'react';

export default function CodeInput({ length = 6, value = '', onChange, error, autoFocus }) {
  const refs = useRef([]);
  const chars = value.padEnd(length, ' ').slice(0, length).split('');

  const setAt = (index, ch) => {
    const next = value.padEnd(length, ' ').split('');
    next[index] = ch || ' ';
    onChange(next.join('').replace(/\s+$/, ''));
  };

  const handleChange = (index, e) => {
    const raw = e.target.value.replace(/\D/g, '');
    if (!raw) {
      setAt(index, '');
      return;
    }
    if (raw.length > 1) {
      const base = value.padEnd(length, ' ').split('');
      raw.slice(0, length - index).split('').forEach((c, k) => { base[index + k] = c; });
      onChange(base.join('').replace(/\s+$/, ''));
      refs.current[Math.min(index + raw.length, length - 1)]?.focus();
      return;
    }
    setAt(index, raw);
    if (index < length - 1) refs.current[index + 1]?.focus();
  };

  const handleKey = (index, e) => {
    if (e.key === 'Backspace') {
      e.preventDefault();
      if (chars[index]?.trim()) setAt(index, '');
      else if (index > 0) {
        refs.current[index - 1]?.focus();
        setAt(index - 1, '');
      }
    } else if (e.key === 'ArrowLeft' && index > 0) refs.current[index - 1]?.focus();
    else if (e.key === 'ArrowRight' && index < length - 1) refs.current[index + 1]?.focus();
  };

  const handlePaste = (e) => {
    const text = (e.clipboardData.getData('text') || '').replace(/\D/g, '').slice(0, length);
    if (!text) return;
    e.preventDefault();
    onChange(text);
    refs.current[Math.min(text.length, length - 1)]?.focus();
  };

  return (
    <div className={`code-input ${error ? 'is-error' : ''}`}>
      {Array.from({ length }).map((_, i) => (
        <input
          // eslint-disable-next-line react/no-array-index-key
          key={i}
          ref={(el) => { refs.current[i] = el; }}
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={1}
          value={chars[i]?.trim() || ''}
          onChange={(e) => handleChange(i, e)}
          onKeyDown={(e) => handleKey(i, e)}
          onPaste={handlePaste}
          autoFocus={autoFocus && i === 0}
          aria-label={`Digit ${i + 1}`}
        />
      ))}
    </div>
  );
}
