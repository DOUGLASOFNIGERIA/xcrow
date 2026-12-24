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
  else { failures++; console.log(`  FAIL  ${name}${detail ? ' ' + JSON.stringify(detail).slice(0, 400) : ''}`); }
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
        this.exceptions.push(msg.params.exceptionDetails?.text || 'exception');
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
  const landing = await cdp.text();
  check('landing renders', landing.includes('XCROW') && landing.toLowerCase().includes('escrow'));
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

  const submitOk = await cdp.evaluate(clickText('Create account'));
  check('create account button clicked', submitOk);
  await wait(1100);
  const verifyText = await cdp.text();
  check('animated transition to verification step', /verify your email/i.test(verifyText), verifyText.slice(0, 200));
  check('demo code autofill offered', /autofill/i.test(verifyText));

  await cdp.evaluate(clickText('Autofill'));
  await wait(150);
  const verifyBtn = await cdp.evaluate(clickText('Verify & continue'));
  check('verify button clicked', verifyBtn);
  await wait(1200);
  const successText = await cdp.text();
  check('animated success state reached', /welcome to xcrow/i.test(successText), successText.slice(0, 200));

  await cdp.evaluate(clickText('Enter the dashboard'));
  await wait(1400);
  check('authenticated dashboard reached', (await cdp.path()) === '/app', await cdp.path());
  const dashText = await cdp.text();
  check('dashboard content rendered', /overview|escrows|wallet/i.test(dashText), dashText.slice(0, 200));

  for (const [path, needle] of [
    ['/app/settings', /settings|profile/i],
  ]) {
    await cdp.goto(path, 1000);
    check(`${path} renders`, needle.test(await cdp.text()), (await cdp.text()).slice(0, 120));
  }

  // Deposit through the animated modal.
  await cdp.goto('/app/wallet', 1000);
  check('deposit button present', await cdp.evaluate(clickText('Deposit', 'button')));
  await wait(500);
  check('deposit modal opened', /add funds|funding source/i.test(await cdp.text()));
  await cdp.evaluate(clickText('1000', 'button'));
  await wait(150);
  check('deposit amount submitted', await cdp.evaluate(clickText('Deposit USD')));
  await wait(1600);
  check('deposit success animation shown', /wallet topped up/i.test(await cdp.text()), (await cdp.text()).slice(-260));
  await cdp.evaluate(clickText('Done'));
  await wait(500);
  check('wallet shows deposit transaction', /1,000|1000/i.test(await cdp.text()));

  // Four-step animated escrow wizard + funding + escrow detail chat.
  await cdp.goto('/app/escrows/new', 900);
  await cdp.evaluate(setInput('input[placeholder^="e.g. Logo design"]', 'UI animated deliverable'));
  await cdp.evaluate(setInput('textarea', 'Design and hand over the final assets.'));
  await wait(150);
  check('wizard step 1 continues', await cdp.evaluate(clickText('Continue')));
  await wait(600);
  await cdp.evaluate(setInput('input[type="email"]', `ui_seller_${Date.now().toString(36)}@xcrow.test`));
  await wait(150);
  check('wizard step 2 continues', await cdp.evaluate(clickText('Continue')));
  await wait(600);
  await cdp.evaluate(setInput('input[aria-label="Escrow amount"]', '250'));
  await wait(150);
  check('wizard step 3 continues', await cdp.evaluate(clickText('Continue')));
  await wait(600);
  check('review step renders', /review & create/i.test(await cdp.text()));
  check('escrow created via UI', await cdp.evaluate(clickText('Create escrow')));
  await wait(1000);
  check('escrow creation success shown', /escrow created/i.test(await cdp.text()));
  check('funding via UI triggered', await cdp.evaluate(clickText('Fund ')));
  await wait(1200);
  check('escrow funded success shown', /funds secured/i.test(await cdp.text()), (await cdp.text()).slice(0, 260));
  check('open escrow detail', await cdp.evaluate(clickText('Open escrow')));
  await wait(1000);
  check('escrow detail renders', /timeline|activity|messages|chat/i.test(await cdp.text()), (await cdp.text()).slice(0, 300));
  const chatInput = await cdp.evaluate(setInput('input[placeholder*="message" i], textarea[placeholder*="message" i]', 'Hello from the browser test'));
  check('chat input available', chatInput);
  if (chatInput) {
    await cdp.evaluate(clickText('Send'));
    await wait(800);
    check('chat message sent in UI', /Hello from the browser test/i.test(await cdp.text()));
  }

  // Admin console in the same browser after signing in as the configured admin.
  await cdp.evaluate(`(() => { localStorage.clear(); return true; })()`);
  await cdp.goto('/login', 700);
  await cdp.evaluate(setInput('input[type="email"]', 'admin@xcrow.dev'));
  await cdp.evaluate(setInput('input[type="password"]', 'Passw0rd!Strong'));
  await wait(150);
  check('admin sign-in clicked', await cdp.evaluate(clickText('Continue')));
  await wait(1300);
  check('admin reached dashboard', (await cdp.path()) === '/app', await cdp.path());
  await cdp.goto('/app/admin', 1400);
  const adminText = await cdp.text();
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
