/* A company too large to load at once (the limit is lowered to 20 people here). */
const { start, setup } = require('./helpers.cjs');
(async () => {
  const t = await start(Number(process.env.PORT) || 8972, { WHOLE_COMPANY: '20' }); const { check, url } = t; const shots = process.env.SHOTS; const shot = (p, n) => shots && p.screenshot({ path: `${shots}/${n}.png` });
  try {
    const a = await t.person(); await setup(a, url); await a.getByText('Settings', { exact: true }).first().waitFor();
    const iso = (d) => new Date(Date.now() + d * 864e5).toISOString();
    const push = (items) => a.evaluate(async (x) => { for (let i = 0; i < x.length; i += 100) { const r = await fetch('/api/workspace/push', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ items: x.slice(i, i + 100) }) }); if (!r.ok) throw new Error(await r.text()); } }, items);
    const lead = (i) => ({ id: 'l' + i, name: `Lead ${String(i).padStart(3, '0')}`, phone: `512555${String(1000 + i)}`, source: 'indeed', ownerId: i % 10 ? '' : 'OO', stageName: i < 80 ? 'New lead' : 'Contacted', stageSince: iso(-2 - i / 50), createdAt: iso(-2 - i / 50), activities: [], documents: [], tasks: [], flags: [], screening: {}, consent: { status: 'not_asked' }, nextAction: i === 10 ? { title: 'Call back today', due: iso(-1), status: 'open' } : null });
    const driver = (i) => ({ id: 'd' + i, name: `Driver ${String(i).padStart(3, '0')}`, phone: `512666${1000 + i}`, lifecycle: 'active', activeStage: 'Active', activeSince: iso(-40), hireDate: iso(-3), appliedAt: iso(-20), ownerName: 'Olga Owner', activities: [], documents: [{ key: 'cdl', name: 'CDL Front', required: true, status: i % 2 ? 'collected' : 'missing' }] });
    await push([...Array.from({ length: 120 }, (_, i) => ({ c: 'recruit.leads', id: 'l' + i, data: lead(i), base: 0 })), ...Array.from({ length: 70 }, (_, i) => ({ c: 'hire.drivers', id: 'd' + i, data: driver(i), base: 0 }))]);
    await a.reload(); const nav = (label) => a.locator('aside, nav').getByText(label, { exact: true }).first().click();
    await nav('Pipelines'); const col = a.locator('[data-testid=board] [data-stage="New lead"]'); await col.getByText('(80)').waitFor(); check('the column counts everyone', true);
    check('but only the first cards are loaded', (await col.locator('[data-card]').count().catch(() => 0)) <= 40); await shot(a, 'large-board');
    check('the tab counts everyone', (await a.locator('[data-pipe=leads]').innerText()).includes('120'));
    await col.getByRole('button', { name: /Show 25 more/ }).click(); await col.getByRole('button', { name: /Show 25 more|Show 5 more/ }).waitFor();
    // search finds someone who is not loaded, and opening them works
    await a.keyboard.press('Control+k'); await a.keyboard.type('Driver 033'); await a.getByText('Driver 033').first().waitFor(); check('search finds anyone', true); await a.waitForTimeout(400); await a.keyboard.press('Enter'); await a.getByRole('heading', { name: 'Driver 033' }).first().waitFor(); check('and opens them', true); await shot(a, 'large-profile');
    // quick add: refused for a phone number that belongs to someone not loaded
    await nav('Pipelines'); await a.getByRole('button', { name: 'New lead' }).first().click(); const dlg = a.getByRole('dialog'); const box = dlg.locator('input'); await box.nth(0).fill('Copy Cat'); await box.nth(1).fill('5125551007'); await dlg.getByRole('button', { name: 'Create lead' }).click();
    await a.getByText('Possible duplicate').waitFor(); check('duplicates are found among everyone', true); await box.nth(1).fill('5125559999'); await dlg.getByRole('button', { name: 'Create lead' }).click(); await col.getByText('(81)').waitFor(); check('a new lead is saved and counted', true);
    await a.keyboard.press('Escape'); await nav('Drivers'); await a.getByText('70 drivers').waitFor(); await a.getByLabel('Search drivers').fill('driver 050'); await a.getByText('1 driver', { exact: true }).waitFor(); check('drivers page searches everyone', true); await shot(a, 'large-drivers');
    await nav('Compliance'); await a.locator('[data-show=missing]', { hasText: '35' }).waitFor(); check('compliance counts every document', true); await shot(a, 'large-compliance');
    await nav('Reports'); await a.locator('[data-step=hires]', { hasText: '70' }).waitFor(); check('reports count everyone', true); await a.locator('[data-step=hires]').click(); await a.locator('[data-person]').first().waitFor(); await shot(a, 'large-reports');
    await nav('Dashboard'); await shot(a, 'large-home'); const sw = a.getByRole('button', { name: /My day/ }); if (await sw.count()) await sw.first().click(); await a.getByText('Call back today').first().waitFor(); check('my day shows my follow-ups', true);
    await nav('Insights'); await a.getByText('Not available for a company this size yet').waitFor();
    // a change made elsewhere to a card on screen
    await nav('Pipelines'); await a.getByText('Lead 079').first().waitFor();
    await a.evaluate(async () => { const g = await (await fetch('/api/people/recruit.leads/l79')).json(); await fetch('/api/workspace/push', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ items: [{ c: g.c, id: g.id, base: g.rev, data: { ...g.data, name: 'Renamed Elsewhere' } }] }) }); });
    await a.getByText('Renamed Elsewhere').first().waitFor(); check('a teammate’s change to a visible card arrives', true);
    const n = await a.evaluate(async () => (await (await fetch('/api/people/pipes')).json())); check('nobody was deleted along the way', Object.values(n.leads).reduce((x, y) => x + y, 0) === 121 && n.active.Active === 70, JSON.stringify(n));
    check('no driver data is left on the computer', !(await a.evaluate(() => JSON.stringify(localStorage))).includes('Lead 0'));
    await t.finish();
  } catch (e) { await t.finish(e); }
})();
