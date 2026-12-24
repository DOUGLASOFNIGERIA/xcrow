const BASE = process.env.XCROW_BASE_URL || 'http://127.0.0.1:8081';
let failures = 0;

async function call(method, path, body, token) {
  const res = await fetch(BASE + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json };
}

function check(name, cond, detail) {
  if (cond) console.log(`  PASS  ${name}`);
  else { failures++; console.log(`  FAIL  ${name} ${detail ? JSON.stringify(detail).slice(0, 400) : ''}`); }
}

const RUN = Date.now().toString(36);
const password = 'Passw0rd!Strong';

async function signup(name, email) {
  const reg = await call('POST', '/api/auth/register', { name, email, password });
  const ver = await call('POST', '/api/auth/verify-email', { email, code: reg.json.devCode });
  return ver.json.accessToken;
}

console.log('server-sent events integration test');
const buyerToken = await signup('SSE Buyer', `sse_buyer_${RUN}@xcrow.test`);
const sellerToken = await signup('SSE Seller', `sse_seller_${RUN}@xcrow.test`);
const sellerEmail = `sse_seller_${RUN}@xcrow.test`;

const controller = new AbortController();
const res = await fetch(`${BASE}/api/events?token=${encodeURIComponent(sellerToken)}`, { signal: controller.signal });
check('event stream opens', res.status === 200 && (res.headers.get('content-type') || '').includes('text/event-stream'), res.status);

const reader = res.body.getReader();
const decoder = new TextDecoder();
let buffer = '';
(async () => {
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
    }
  } catch { /* aborted */ }
})();

async function waitFor(needle, timeout = 8000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    if (buffer.includes(needle)) return true;
    await new Promise((r) => setTimeout(r, 100));
  }
  return false;
}

// Buyer creates an escrow naming the seller: seller should get a live notification.
const escrow = await call('POST', '/api/escrows', {
  sellerEmail, title: 'SSE live test', description: 'Realtime delivery', amount: '10.00', currency: 'USDC',
}, buyerToken);
check('escrow created', escrow.status === 201, escrow);
check('seller received live notification', await waitFor('"type":"notification"'), buffer.slice(0, 300));

// Chat message should stream as chat.message.
await call('POST', `/api/escrows/${escrow.json.id}/messages`, { body: 'Hello over SSE' }, buyerToken);
const chatOk = await waitFor('"type":"chat.message"');
check('seller received live chat event', chatOk, buffer.slice(-400));
check('chat event carries message body', buffer.includes('Hello over SSE'), null);

controller.abort();
console.log(failures === 0 ? '\nALL SSE TESTS PASSED' : `\n${failures} SSE TEST(S) FAILED`);
process.exit(failures ? 1 : 0);
