export function cls(...parts) {
  return parts.filter(Boolean).join(' ');
}

export function formatAmount(value, currency) {
  const decimals = currency?.decimals ?? 2;
  let raw = typeof value === 'number' ? value.toFixed(Math.min(decimals, 8)) : String(value ?? '0');
  if (/e/i.test(raw)) raw = Number(raw).toFixed(Math.min(decimals, 8));
  const neg = raw.startsWith('-');
  if (neg) raw = raw.slice(1);
  const [wholeRaw, fracRaw = ''] = raw.split('.');
  const whole = (wholeRaw || '0').replace(/^0+(?=\d)/, '');
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const maxFrac = currency?.kind === 'fiat' ? decimals : Math.min(decimals, 8);
  const frac = fracRaw.slice(0, maxFrac).replace(/0+$/, '');
  return `${neg ? '-' : ''}${grouped}${frac ? `.${frac}` : ''}`;
}

export function money(value, currency) {
  return `${currency?.symbol || ''}${formatAmount(value, currency)}`;
}

export function usdEstimate(value, currency) {
  const n = parseFloat(value) * (currency?.usdPerUnit || 0);
  return Number.isFinite(n) ? n : null;
}

export function formatUSD(n) {
  if (n == null || !Number.isFinite(n)) return '—';
  const abs = Math.abs(n);
  if (abs >= 1_000_000) return `$${(n / 1_000_000).toFixed(2)}M`;
  if (abs >= 10_000) return `$${(n / 1000).toFixed(1)}K`;
  if (abs >= 1) return `$${n.toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
  if (abs === 0) return '$0.00';
  return `$${n.toPrecision(3)}`;
}

export function initials(name = '') {
  return name.trim().split(/\s+/).slice(0, 2).map((p) => p[0]?.toUpperCase() || '').join('') || '?';
}

export function timeAgo(iso) {
  if (!iso) return '';
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return '';
  const diff = Math.round((then - Date.now()) / 1000);
  const abs = Math.abs(diff);
  const rtf = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
  if (abs < 60) return rtf.format(Math.round(diff), 'second');
  if (abs < 3600) return rtf.format(Math.round(diff / 60), 'minute');
  if (abs < 86400) return rtf.format(Math.round(diff / 3600), 'hour');
  if (abs < 86400 * 30) return rtf.format(Math.round(diff / 86400), 'day');
  if (abs < 86400 * 365) return rtf.format(Math.round(diff / (86400 * 30)), 'month');
  return rtf.format(Math.round(diff / (86400 * 365)), 'year');
}

export function formatDate(iso, opts = {}) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-US', {
    month: 'short', day: 'numeric', year: 'numeric',
    ...opts,
  });
}

export const STATUS_META = {
  awaiting_funds: { label: 'Awaiting funding', tone: 'amber', step: 1 },
  funded: { label: 'Funds secured', tone: 'cyan', step: 2 },
  delivered: { label: 'Delivered', tone: 'violet', step: 3 },
  released: { label: 'Completed', tone: 'green', step: 4 },
  disputed: { label: 'In dispute', tone: 'rose', step: 3 },
  refunded: { label: 'Refunded', tone: 'neutral', step: 4 },
  cancelled: { label: 'Cancelled', tone: 'neutral', step: 0 },
};

export function statusMeta(status) {
  return STATUS_META[status] || { label: status, tone: 'neutral', step: 0 };
}

export function riskTone(band) {
  switch (band) {
    case 'low': return { color: '#34d399', label: 'Low risk' };
    case 'moderate': return { color: '#22d3ee', label: 'Moderate risk' };
    case 'elevated': return { color: '#fbbf24', label: 'Elevated risk' };
    case 'high': return { color: '#fb7185', label: 'High risk' };
    default: return { color: '#8d94b5', label: 'Unrated' };
  }
}

export function shortId(id = '') {
  return id.length > 12 ? `${id.slice(0, 8)}…` : id;
}

export function deadlineInfo(iso) {
  if (!iso) return null;
  const ms = new Date(iso).getTime() - Date.now();
  if (Number.isNaN(ms)) return null;
  const overdue = ms < 0;
  const abs = Math.abs(ms);
  const days = Math.floor(abs / 86400000);
  const hours = Math.floor((abs % 86400000) / 3600000);
  const minutes = Math.floor((abs % 3600000) / 60000);
  let label;
  if (days > 0) label = `${days}d ${hours}h`;
  else if (hours > 0) label = `${hours}h ${minutes}m`;
  else label = `${minutes}m`;
  return { overdue, label, ms };
}

export const TONE_CLASS = {
  violet: 'badge-violet',
  cyan: 'badge-cyan',
  green: 'badge-green',
  amber: 'badge-amber',
  rose: 'badge-rose',
  red: 'badge-red',
  neutral: 'badge-neutral',
};
