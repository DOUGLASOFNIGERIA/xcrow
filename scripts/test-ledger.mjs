const BASE = process.env.XCROW_BASE_URL || 'http://127.0.0.1:8082';
const KEY = 'xcrow-dev-internal-key';
let failures = 0;

async function call(method, path, body, idem) {
  const res = await fetch(BASE + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      'X-Internal-Key': KEY,
      ...(idem ? { 'Idempotency-Key': idem } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json };
}

function check(name, cond, detail) {
  if (cond) console.log(`  PASS  ${name}`);
  else { failures++; console.log(`  FAIL  ${name} ${detail ? JSON.stringify(detail) : ''}`); }
}

const RUN = Date.now().toString(36);
const buyer = `usr_test_buyer_${RUN}`;
const seller = `usr_test_seller_${RUN}`;
const E1 = `esc_1_${RUN}`;
const E2 = `esc_2_${RUN}`;
const E3 = `esc_3_${RUN}`;

console.log('ledger integration test');
const health = await call('GET', '/internal/health');
check('health ok', health.status === 200 && health.json.status === 'ok', health);

await call('POST', '/internal/wallets', { userId: buyer });
await call('POST', '/internal/wallets', { userId: seller });

const dep = await call('POST', '/internal/deposits', { userId: buyer, currency: 'USD', amount: '1000.00', method: 'card' });
check('deposit credits 1000.00', dep.json.balances?.USD?.available === '1000.00', dep);

const hold1 = await call('POST', '/internal/holds', { escrowId: E1, userId: buyer, currency: 'USD', amount: '250.00' }, `hold:${E1}`);
check('hold created', hold1.status === 201 && hold1.json.status === 'held', hold1);

const hold1replay = await call('POST', '/internal/holds', { escrowId: E1, userId: buyer, currency: 'USD', amount: '250.00' }, `hold:${E1}`);
check('idempotent hold replay returns same hold', hold1replay.json.holdId === hold1.json.holdId, hold1replay);

const wallet1 = await call('GET', `/internal/wallets/${buyer}`);
check('wallet after hold: available 750, held 250',
  wallet1.json.balances.USD.available === '750.00' && wallet1.json.balances.USD.held === '250.00', wallet1);

const hold2 = await call('POST', '/internal/holds', { escrowId: E2, userId: buyer, currency: 'USD', amount: '300.00' }, `hold:${E2}`);
check('second hold created', hold2.status === 201, hold2);

const rel = await call('POST', `/internal/holds/${hold1.json.holdId}/release`, { beneficiaryId: seller, feeBps: 150 }, `release:${E1}`);
check('release fee 3.75, net 246.25', rel.json.fee === '3.75' && rel.json.net === '246.25', rel);

const sellerWallet = await call('GET', `/internal/wallets/${seller}`);
check('seller received 246.25', sellerWallet.json.balances.USD.available === '246.25', sellerWallet);

const feesWallet = await call('GET', '/internal/wallets/__fees__');
check('platform fee account accrued at least 3.75', parseFloat(feesWallet.json.balances.USD?.available || '0') >= 3.75, feesWallet);

const refund = await call('POST', `/internal/holds/${hold2.json.holdId}/refund`, {}, `refund:${E2}`);
check('refund returns amount', refund.json.status === 'refunded' && refund.json.net === '300.00', refund);

const wallet2 = await call('GET', `/internal/wallets/${buyer}`);
// 1000 deposited - 250 released to seller = 750 available; the 300 hold was refunded.
check('wallet after refund: available 750, held 0',
  wallet2.json.balances.USD.available === '750.00' && wallet2.json.balances.USD.held === '0.00', wallet2);

const overdraw = await call('POST', '/internal/holds', { escrowId: E3, userId: buyer, currency: 'USD', amount: '99999.00' }, `hold:${E3}`);
check('overdraft hold rejected 402', overdraw.status === 402 && overdraw.json.code === 'insufficient_funds', overdraw);

const tx = await call('GET', `/internal/transactions/${buyer}`);
check('buyer has ledger entries', Array.isArray(tx.json.transactions) && tx.json.transactions.length >= 5, tx);

const stats = await call('GET', '/internal/stats');
check('stats report fees', parseFloat(stats.json.currencies?.USD?.fees || '0') >= 3.75, stats);

const unauthorized = await fetch(BASE + '/internal/stats');
check('missing service key is rejected', unauthorized.status === 401);

console.log(failures === 0 ? '\nALL LEDGER TESTS PASSED' : `\n${failures} LEDGER TEST(S) FAILED`);
process.exit(failures ? 1 : 0);
