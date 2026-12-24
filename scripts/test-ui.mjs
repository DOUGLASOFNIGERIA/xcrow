// Real-browser smoke test using Edge headless + Chrome DevTools Protocol.
// Verifies the animated UI renders and the registration -> verification -> dashboard -> wallet/settings journey works.
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const BASE = process.env.XCROW_BASE_URL || 'http://127.0.0.1:5173';
const PORT = 9333;
const profile = mkdtempSync(join(tmpdir(), 'xcrow-edge-'));

let failures = 0;
function check(name, cond, detail) {
  if (cond) console.log(`  PASS  ${name}`);
  else {
    failures++;
    const text = detail ? JSON.stringify(detail).replace(/\r?\n/g, ' / ').slice(0, 1200) : '';
    console.log(`  FAIL  ${name}${text ? ' ' + text : ''}`);
  }
}

const edge = spawn(EDGE, [
  '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
  `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, 'about:blank',
], { stdio: 'ignore' });

async function waitForDevTools() {
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${PORT}/json/list`);
      const tabs = await r.json();
      const page = tabs.find((t) => t.type === 'page');
      if (page?.webSocketDebuggerUrl) return page.webSocketDebuggerUrl;
    } catch { /* starting */ }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('Edge DevTools endpoint did not start');
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// Poll the live page instead of assuming local localhost latency.
async function waitForText(cdp, pattern, timeout = 15000) {
  const deadline = Date.now() + timeout;
  let text = '';
  while (Date.now() < deadline) {
    text = await cdp.text();
    if (pattern.test(text)) return text;
    await wait(200);
  }
  return text;
}

async function waitForPath(cdp, path, timeout = 15000) {
  const deadline = Date.now() + timeout;
  let current = '';
  while (Date.now() < deadline) {
    current = await cdp.path();
    if (current === path) return current;
    await wait(200);
  }
  return current;
}

async function clickWhenReady(cdp, label, tag = 'button', timeout = 15000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (await cdp.evaluate(clickText(label, tag))) return true;
    await wait(200);
  }
  return false;
}

async function setInputWhenReady(cdp, selector, value, timeout = 15000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (await cdp.evaluate(setInput(selector, value))) return true;
    await wait(200);
  }
  return false;
}

class CDP {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    this.consoleErrors = [];
    this.exceptions = [];
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
      } else if (msg.method === 'Runtime.exceptionThrown') {
        const d = msg.params.exceptionDetails || {};
        this.exceptions.push([d.text, d.exception?.description, d.url, d.lineNumber].filter(Boolean).join(' | '));
      } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
        this.consoleErrors.push(msg.params.args.map((a) => a.value || a.description || '').join(' '));
      } else if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error') {
        this.consoleErrors.push(msg.params.entry.text || '');
      }
    });
  }
  send(method, params = {}) {
    const id = ++this.id;
    this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
  }
  async evaluate(expression) {
    const r = await this.send('Runtime.evaluate', {
      expression, returnByValue: true, awaitPromise: true,
    });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.text + ' ' + (r.exceptionDetails.exception?.description || ''));
    return r.result?.value;
  }
  async goto(path, settle = 900) {
    await this.send('Page.navigate', { url: BASE + path });
    await wait(settle);
  }
  text() {
    return this.evaluate('document.body ? document.body.innerText : ""');
  }
  path() {
    return this.evaluate('location.pathname');
  }
}

function setInput(selector, value) {
  return `(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) return false;
    const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, ${JSON.stringify(value)});
    el.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  })()`;
}

function clickText(label, tag = 'button') {
  return `(() => {
    const el = [...document.querySelectorAll(${JSON.stringify(tag)})].find(e => e.innerText.trim().toLowerCase().includes(${JSON.stringify(label.toLowerCase())}));
    if (!el) return false;
    el.click();
    return true;
  })()`;
}

try {
  const wsUrl = await waitForDevTools();
  const ws = new WebSocket(wsUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  const cdp = new CDP(ws);
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Log.enable');

  console.log('browser UI smoke test');
  await cdp.goto('/', 2000);
  const landing = await waitForText(cdp, /xcrow/i);
  check('landing renders', landing.includes('XCROW') && landing.toLowerCase().includes('escrow'), landing.slice(0, 200));
  check('no errors on landing', cdp.exceptions.length === 0 && cdp.consoleErrors.length === 0, [...cdp.exceptions, ...cdp.consoleErrors]);

  await cdp.goto('/register');
  check('register renders', /create your account/i.test(await cdp.text()));

  await cdp.goto('/login');
  check('login renders', /welcome back|sign in/i.test(await cdp.text()));

  await cdp.goto('/app', 500);
  check('unauthenticated /app redirects to login', (await cdp.path()) === '/login');

  // Full animated registration journey.
  const email = `ui_${Date.now().toString(36)}@xcrow.test`;
  const pw = 'Passw0rd!Strong';
  await cdp.goto('/register', 600);
  const nameOk = await cdp.evaluate(setInput('input[autocomplete="name"]', 'UI Tester'));
  const emailOk = await cdp.evaluate(setInput('input[autocomplete="email"]', email));
  const pwOk = await cdp.evaluate(setInput('input[autocomplete="new-password"]', pw));
  check('register fields accept input', nameOk && emailOk && pwOk);
  await wait(200);

  const submitOk = await clickWhenReady(cdp, 'Create account');
  check('create account button clicked', submitOk);
  const verifyText = await waitForText(cdp, /verify your email/i);
  check('animated transition to verification step', /verify your email/i.test(verifyText), verifyText.slice(0, 200));
  const autofillText = await waitForText(cdp, /autofill/i);
  check('demo code autofill offered', /autofill/i.test(autofillText));

  await clickWhenReady(cdp, 'Autofill');
  await wait(150);
  const verifyBtn = await clickWhenReady(cdp, 'Verify & continue');
  check('verify button clicked', verifyBtn);
  const successText = await waitForText(cdp, /welcome to xcrow/i);
  check('animated success state reached', /welcome to xcrow/i.test(successText), successText.slice(0, 200));

  await cdp.evaluate(clickText('Enter the dashboard'));
  const dashPath = await waitForPath(cdp, '/app');
  check('authenticated dashboard reached', dashPath === '/app', dashPath);
  const dashText = await waitForText(cdp, /overview|escrows|wallet/i);
  check('dashboard content rendered', /overview|escrows|wallet/i.test(dashText), dashText.slice(0, 200));

  for (const [path, needle] of [
    ['/app/settings', /settings|profile/i],
  ]) {
    await cdp.goto(path, 1000);
    check(`${path} renders`, needle.test(await cdp.text()), (await cdp.text()).slice(0, 120));
  }

  // Deposit through the animated modal.
  await cdp.goto('/app/wallet', 1000);
  await waitForText(cdp, /deposit/i);
  check('deposit button present', await clickWhenReady(cdp, 'Deposit', 'button'));
  const modalText = await waitForText(cdp, /add funds|funding source/i);
  check('deposit modal opened', /add funds|funding source/i.test(modalText));
  await clickWhenReady(cdp, '1000', 'button');
  await wait(150);
  check('deposit amount submitted', await clickWhenReady(cdp, 'Deposit USD'));
  const depositText = await waitForText(cdp, /wallet topped up/i);
  check('deposit success animation shown', /wallet topped up/i.test(depositText), depositText.slice(-260));
  await clickWhenReady(cdp, 'Done');
  await wait(300);
  const walletText = await waitForText(cdp, /1,000|1000/i);
  check('wallet shows deposit transaction', /1,000|1000/i.test(walletText));

  // Four-step animated escrow wizard + funding + escrow detail chat.
  await cdp.goto('/app/escrows/new', 900);
  await setInputWhenReady(cdp, 'input[placeholder^="e.g. Logo design"]', 'UI animated deliverable');
  await setInputWhenReady(cdp, 'textarea', 'Design and hand over the final assets.');
  await wait(150);
  check('wizard step 1 continues', await clickWhenReady(cdp, 'Continue'));
  await wait(600);
  await setInputWhenReady(cdp, 'input[type="email"]', `ui_seller_${Date.now().toString(36)}@xcrow.test`);
  await wait(150);
  check('wizard step 2 continues', await clickWhenReady(cdp, 'Continue'));
  await wait(600);
  await setInputWhenReady(cdp, 'input[aria-label="Escrow amount"]', '250');
  await wait(150);
  check('wizard step 3 continues', await clickWhenReady(cdp, 'Continue'));
  const reviewText = await waitForText(cdp, /review & create/i);
  check('review step renders', /review & create/i.test(reviewText));
  check('escrow created via UI', await clickWhenReady(cdp, 'Create escrow'));
  const createdText = await waitForText(cdp, /escrow created/i);
  check('escrow creation success shown', /escrow created/i.test(createdText));
  check('funding via UI triggered', await clickWhenReady(cdp, 'Fund '));
  const fundedText = await waitForText(cdp, /funds secured/i);
  check('escrow funded success shown', /funds secured/i.test(fundedText), fundedText.slice(0, 260));
  check('open escrow detail', await clickWhenReady(cdp, 'Open escrow'));
  const detailText = await waitForText(cdp, /timeline|activity|messages|chat/i);
  check('escrow detail renders', /timeline|activity|messages|chat/i.test(detailText), detailText.slice(0, 300));
  const chatInput = await cdp.evaluate(setInput('input[placeholder*="message" i], textarea[placeholder*="message" i]', 'Hello from the browser test'));
  check('chat input available', chatInput);
  if (chatInput) {
    await cdp.evaluate(clickText('Send'));
    const chatText = await waitForText(cdp, /Hello from the browser test/i);
    check('chat message sent in UI', /Hello from the browser test/i.test(chatText));
  }

  // Admin console in the same browser after signing in as the configured admin.
  await cdp.evaluate(`(() => { localStorage.clear(); return true; })()`);
  await cdp.goto('/login', 700);
  await cdp.evaluate(setInput('input[type="email"]', 'admin@xcrow.dev'));
  await cdp.evaluate(setInput('input[type="password"]', 'Passw0rd!Strong'));
  await wait(150);
  check('admin sign-in clicked', await clickWhenReady(cdp, 'Continue'));
  const adminPath = await waitForPath(cdp, '/app');
  check('admin reached dashboard', adminPath === '/app', adminPath);
  await cdp.goto('/app/admin', 1400);
  const adminText = await waitForText(cdp, /admin console|dispute queue|audit log|users|escrows|holds held/i);
  check('admin console renders', /admin console|dispute queue|audit log/i.test(adminText), adminText.slice(0, 240));
  check('admin metrics loaded', /users|escrows|holds held/i.test(adminText));

  check('no JS exceptions during flow', cdp.exceptions.length === 0, cdp.exceptions);
  check('no console errors during flow', cdp.consoleErrors.length === 0, cdp.consoleErrors);

  ws.close();
} finally {
  edge.kill();
  try { rmSync(profile, { recursive: true, force: true }); } catch { /* locked */ }
}

console.log(failures === 0 ? '\nALL UI TESTS PASSED' : `\n${failures} UI TEST(S) FAILED`);
process.exit(failures ? 1 : 0);
