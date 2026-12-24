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
  else { failures++; console.log(`  FAIL  ${name} ${detail ? JSON.stringify(detail).slice(0, 500) : ''}`); }
}

const RUN = Date.now().toString(36);
const password = 'Passw0rd!Strong';
const adminEmail = 'admin@xcrow.dev';

async function signup(name, email) {
  const reg = await call('POST', '/api/auth/register', { name, email, password });
  if (reg.status !== 201) throw new Error(`register ${email}: ${JSON.stringify(reg.json)}`);
  const ver = await call('POST', '/api/auth/verify-email', { email, code: reg.json.devCode });
  return ver.json.accessToken;
}

console.log('admin / arbitration integration test');

// Admin bootstrap: first registration of the configured admin email gets the role.
const adminReg = await call('POST', '/api/auth/register', { name: 'XCROW Admin', email: adminEmail, password });
let adminToken = '';
if (adminReg.status === 201) {
  const v = await call('POST', '/api/auth/verify-email', { email: adminEmail, code: adminReg.json.devCode });
  adminToken = v.json.accessToken;
} else {
  const l = await call('POST', '/api/auth/login', { email: adminEmail, password });
  adminToken = l.json.accessToken;
}
check('admin authenticated', !!adminToken);
const me = await call('GET', '/api/me', null, adminToken);
check('admin has admin role', me.json.user?.role === 'admin', me.json.user);

const buyerEmail = `arb_buyer_${RUN}@xcrow.test`;
const sellerEmail = `arb_seller_${RUN}@xcrow.test`;
const buyerToken = await signup('Arb Buyer', buyerEmail);
const sellerToken = await signup('Arb Seller', sellerEmail);
await call('POST', '/api/wallet/deposit', { currency: 'USD', amount: '1000.00', method: 'card' }, buyerToken);

// Case A: disputed escrow resolved as REFUND.
const ea = await call('POST', '/api/escrows', {
  sellerEmail, title: 'Refund case', description: 'Disputed delivery', amount: '120.00', currency: 'USD',
}, buyerToken);
await call('POST', `/api/escrows/${ea.json.id}/fund`, {}, buyerToken);
await call('POST', `/api/escrows/${ea.json.id}/dispute`, { reason: 'The delivered files are incomplete and unusable.' }, buyerToken);

// Case B: disputed escrow resolved as RELEASE.
const eb = await call('POST', '/api/escrows', {
  sellerEmail, title: 'Release case', description: 'Delivered but buyer stalled', amount: '80.00', currency: 'USD',
}, buyerToken);
await call('POST', `/api/escrows/${eb.json.id}/fund`, {}, buyerToken);
await call('POST', `/api/escrows/${eb.json.id}/dispute`, { reason: 'The buyer stopped responding after delivery.' }, sellerToken);

const queue = await call('GET', '/api/admin/disputes', null, adminToken);
check('rails dispute queue reachable through go', queue.status === 200 && Array.isArray(queue.json.disputes), queue);
const disputeIds = (queue.json.disputes || []).map((d) => d.id);
check('both disputed escrows in queue', disputeIds.includes(ea.json.id) && disputeIds.includes(eb.json.id), disputeIds);

const refundRes = await call('POST', `/api/admin/disputes/${ea.json.id}/resolve`, {
  resolution: 'refund', note: 'Arbitrator: deliverables did not match the brief. Refunded.',
}, adminToken);
check('refund resolution accepted', refundRes.status === 200 && refundRes.json.escrow?.status === 'refunded', refundRes);

const afterA = await call('GET', `/api/escrows/${ea.json.id}`, null, buyerToken);
check('escrow A is refunded', afterA.json.escrow?.status === 'refunded', afterA.json.escrow?.status);
check('dispute A resolved', afterA.json.escrow?.dispute?.status === 'resolved', afterA.json.escrow?.dispute);
const walletAfterRefund = await call('GET', '/api/wallet', null, buyerToken);
check('buyer balance restored (1000 - 80 held for B)', walletAfterRefund.json.wallet?.balances?.USD?.available === '920.00', walletAfterRefund.json.wallet?.balances?.USD);

const releaseRes = await call('POST', `/api/admin/disputes/${eb.json.id}/resolve`, {
  resolution: 'release', note: 'Arbitrator: delivery evidence confirmed. Released.',
}, adminToken);
check('release resolution accepted', releaseRes.status === 200 && releaseRes.json.escrow?.status === 'released', releaseRes);
check('platform fee booked on release', parseFloat(releaseRes.json.escrow?.platformFee || '0') > 0, releaseRes.json.escrow?.platformFee);

const sellerWallet = await call('GET', '/api/wallet', null, sellerToken);
check('seller paid net amount (80 - fee)', parseFloat(sellerWallet.json.wallet?.balances?.USD?.available || '0') > 0, sellerWallet.json.wallet?.balances?.USD);

// Double-resolve must fail.
const again = await call('POST', `/api/admin/disputes/${ea.json.id}/resolve`, { resolution: 'release' }, adminToken);
check('cannot resolve twice', again.status >= 400, again.status);

const audit = await call('GET', '/api/admin/audit', null, adminToken);
const myLogs = (audit.json.logs || []).filter((l) => [ea.json.id, eb.json.id].includes(l.escrow_id));
check('both resolutions audited', myLogs.length >= 2, audit.json.logs?.length);
check('audit records admin identity', myLogs.every((l) => l.admin_email === adminEmail), myLogs.map((l) => l.admin_email));

// Non-admins cannot reach the admin proxy.
const forbidden = await call('GET', '/api/admin/disputes', null, buyerToken);
check('non-admin blocked from admin API', forbidden.status === 403, forbidden.status);

console.log(failures === 0 ? '\nALL ADMIN TESTS PASSED' : `\n${failures} ADMIN TEST(S) FAILED`);
process.exit(failures ? 1 : 0);
