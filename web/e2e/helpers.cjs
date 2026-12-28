/* Starts a throwaway QuickHire server and a browser for it.
     node e2e/companies.cjs
   needs Playwright, a built app (npm run build) and the Python packages; set
   PYTHON to the interpreter that has them. Nothing here touches real data. */
const { spawn } = require('child_process');
const fs = require('fs'), os = require('os'), path = require('path');
const { chromium } = require('playwright');

const PW = 'correct horse battery';
async function start(port, env = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qh-e2e-'));
  const url = `http://127.0.0.1:${port}`;
  const server = spawn(process.env.PYTHON || 'python3', ['-m', 'uvicorn', 'app.main:app', '--port', String(port), '--log-level', 'warning'], {
    cwd: path.join(__dirname, '../../backend'), stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, DATA_DIR: dir, DATABASE_URL: process.env.E2E_DATABASE_URL || '', ADMIN_PASSWORD: '', PUBLIC_URL: url, SECRET_KEY: 'only-for-this-browser-test', ...env },
  });
  let log = ''; server.stdout.on('data', (d) => (log += d)); server.stderr.on('data', (d) => (log += d));
  for (let i = 0; ; i++) {
    try { if ((await fetch(url + '/healthz')).ok) break; } catch { /* not up yet */ }
    if (i > 100) throw new Error('The server did not start:\n' + log);
    await new Promise((r) => setTimeout(r, 200));
  }
  await new Promise((r) => setTimeout(r, 500));
  const browser = await chromium.launch();
  const errors = [];
  async function person(size = { width: 1360, height: 860 }) {
    const ctx = await browser.newContext({ viewport: size }); const page = await ctx.newPage(); page.setDefaultTimeout(8000);
    page.on('pageerror', (e) => errors.push(e.message)); page.on('response', (r) => { if (r.status() >= 500) errors.push(`${r.status()} ${r.url()}`); });
    return page;
  }
  let failed = 0;
  const check = (name, ok, extra = '') => { if (!ok) failed++; console.log(ok ? 'ok  ' : 'FAIL', name, ok ? '' : extra); };
  const finish = async (crash) => {
    if (crash) { failed++; console.log('CRASH', crash.message.slice(0, 600)); }
    check('no errors in the browser or on the server', !errors.length, errors.slice(0, 5).join('\n'));
    if (failed && log) console.log(log.slice(-1500));
    await browser.close(); server.kill(); console.log(failed ? `${failed} FAILED` : 'ALL OK'); process.exit(failed ? 1 : 0);
  };
  return { url, dir, person, check, finish, errors };
}
/** Create the first account through the API, in this page's browser. */
async function setup(page, url, who = { name: 'Olga Owner', email: 'olga@alpha.example', company: 'Alpha Trucking' }) {
  await page.goto(url + '/app/');
  const r = await page.evaluate(async (b) => (await fetch('/api/auth/setup', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) })).status, { ...who, password: PW });
  if (r !== 200) throw new Error('setup failed ' + r);
  await page.goto(url + '/app/');
}
module.exports = { start, setup, PW };
