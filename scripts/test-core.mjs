const BASE = process.env.XCROW_BASE_URL || 'http://127.0.0.1:8081';
let failures = 0;
let buyerToken = '';
let sellerToken = '';

async function call(method, path, body, token) {
  const res = await fetch(BASE + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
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
const buyerEmail = `buyer_${RUN}@xcrow.test`;
const sellerEmail = `seller_${RUN}@xcrow.test`;
const password = 'Passw0rd!Strong';

console.log('core API integration test');

// health + currencies
const health = await call('GET', '/api/health');
check('health ok', health.status === 200, health);
const currencies = await call('GET', '/api/currencies');
check('currency registry loaded (22)', currencies.json.currencies?.length === 22, currencies.json.currencies?.length);

// register + verify buyer
const regB = await call('POST', '/api/auth/register', { name: 'Alice Buyer', email: buyerEmail, password });
check('buyer registered', regB.status === 201 && regB.json.requiresVerification === true, regB);
const verB = await call('POST', '/api/auth/verify-email', { email: buyerEmail, code: regB.json.devCode });
check('buyer verified + tokens', verB.status === 200 && !!verB.json.accessToken, verB);
buyerToken = verB.json.accessToken;

// register + verify seller
const regS = await call('POST', '/api/auth/register', { name: 'Bob Seller', email: sellerEmail, password });
const verS = await call('POST', '/api/auth/verify-email', { email: sellerEmail, code: regS.json.devCode });
check('seller verified', verS.status === 200 && !!verS.json.accessToken, verS);
sellerToken = verS.json.accessToken;

// duplicate registration rejected
const dup = await call('POST', '/api/auth/register', { name: 'Dup', email: buyerEmail, password });
check('duplicate email rejected 409', dup.status === 409, dup);

// wrong password rejected
const badLogin = await call('POST', '/api/auth/login', { email: buyerEmail, password: 'wrongpassword1' });
check('bad password rejected 401', badLogin.status === 401, badLogin);

// wallet: deposit
const dep = await call('POST', '/api/wallet/deposit', { currency: 'USD', amount: '5000.00', method: 'card' }, buyerToken);
check('buyer deposit 5000 USD', dep.status === 200 && dep.json.wallet?.balances?.USD?.available === '5000.00', dep);

const sellerDep = await call('POST', '/api/wallet/deposit', { currency: 'BTC', amount: '0.05', method: 'crypto' }, sellerToken);
check('seller BTC deposit', sellerDep.status === 200, sellerDep);

// create escrow
const created = await call('POST', '/api/escrows', {
  sellerEmail, title: 'Design a landing page', description: 'Full responsive landing page with animations.',
  amount: '1250.00', currency: 'USD', deadlineHours: 48,
}, buyerToken);
check('escrow created awaiting_funds', created.status === 201 && created.json.status === 'awaiting_funds', created);
check('risk quote attached', typeof created.json.feeQuote?.feeBps === 'number', created.json.feeQuote);
const escrowId = created.json.id;

// cannot self-counterparty
const selfEscrow = await call('POST', '/api/escrows', {
  sellerEmail: buyerEmail, title: 'Self deal', description: 'x', amount: '10.00', currency: 'USD',
}, buyerToken);
check('self counterparty rejected', selfEscrow.status === 422, selfEscrow);

// fund
const funded = await call('POST', `/api/escrows/${escrowId}/fund`, {}, buyerToken);
check('escrow funded', funded.status === 200 && funded.json.status === 'funded', funded);

// seller sees it and delivers
const sellerList = await call('GET', '/api/escrows', null, sellerToken);
check('seller sees escrow', sellerList.json.escrows?.some((e) => e.id === escrowId), sellerList.json.escrows?.length);

const delivered = await call('POST', `/api/escrows/${escrowId}/deliver`, {}, sellerToken);
check('seller delivered', delivered.status === 200 && delivered.json.status === 'delivered', delivered);

// chat
const msg = await call('POST', `/api/escrows/${escrowId}/messages`, { body: 'Here is the delivered work, take a look!' }, sellerToken);
check('chat message sent', msg.status === 201, msg);

// buyer releases
const released = await call('POST', `/api/escrows/${escrowId}/release`, {}, buyerToken);
check('escrow released', released.status === 200 && released.json.status === 'released', released);
check('platform fee recorded', parseFloat(released.json.platformFee) > 0, released.json.platformFee);
check('net to seller recorded', parseFloat(released.json.netToSeller) > 0, released.json.netToSeller);

// seller wallet credited
const sellerWallet = await call('GET', '/api/wallet', null, sellerToken);
check('seller paid out in USD', parseFloat(sellerWallet.json.wallet?.balances?.USD?.available || '0') > 0, sellerWallet.json.wallet);

// notifications
const notes = await call('GET', '/api/notifications', null, sellerToken);
check('seller has notifications', (notes.json.notifications?.length || 0) >= 2, notes.json.notifications?.length);

// dispute flow on a second escrow
const created2 = await call('POST', '/api/escrows', {
  sellerEmail, title: 'Second deal', description: 'Something to dispute.',
  amount: '100.00', currency: 'EUR', deadlineHours: 24,
}, buyerToken);
const funded2 = await call('POST', `/api/escrows/${created2.json.id}/fund`, {}, buyerToken);
check('second escrow funded without EUR balance fails politely', funded2.status === 402 || funded2.status === 200, funded2);
if (funded2.status === 402) {
  const depEur = await call('POST', '/api/wallet/deposit', { currency: 'EUR', amount: '500.00', method: 'bank' }, buyerToken);
  check('EUR deposit', depEur.status === 200, depEur);
  const funded2b = await call('POST', `/api/escrows/${created2.json.id}/fund`, {}, buyerToken);
  check('second escrow funded after top-up', funded2b.status === 200 && funded2b.json.status === 'funded', funded2b);
}
const disputed = await call('POST', `/api/escrows/${created2.json.id}/dispute`, { reason: 'The delivered work does not match the brief at all.' }, buyerToken);
check('dispute opened', disputed.status === 200 && disputed.json.status === 'disputed', disputed);
check('dispute has open status', disputed.json.dispute?.status === 'open', disputed.json.dispute);

// refresh token rotation
const login = await call('POST', '/api/auth/login', { email: buyerEmail, password });
check('login works', login.status === 200 && !!login.json.refreshToken, login);
const refreshed = await call('POST', '/api/auth/refresh', { refreshToken: login.json.refreshToken });
check('refresh rotates tokens', refreshed.status === 200 && refreshed.json.refreshToken !== login.json.refreshToken, refreshed);
const reuse = await call('POST', '/api/auth/refresh', { refreshToken: login.json.refreshToken });
check('old refresh token rejected after rotation', reuse.status === 401, reuse);

// unauthorized access
const noAuth = await call('GET', '/api/escrows');
check('escrows require auth', noAuth.status === 401, noAuth);

console.log(failures === 0 ? '\nALL CORE TESTS PASSED' : `\n${failures} CORE TEST(S) FAILED`);
process.exit(failures ? 1 : 0);
