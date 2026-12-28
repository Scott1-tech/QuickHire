/* Years of finished work, and two people at once: a browser starts with what matters now and nothing is lost. */
const { execFileSync } = require('child_process'); const { start, setup } = require('./helpers.cjs');
(async () => {
  const t = await start(Number(process.env.PORT) || 8973); const { check, url } = t;
  try {
    const a = await t.person(); await setup(a, url); await a.getByText('Settings', { exact: true }).first().waitFor();
    const post = (path, body) => a.evaluate(async ([p, b]) => { const r = await fetch(p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }); if (!r.ok) throw new Error(p + ' ' + r.status); return r.json(); }, [path, body]);
    const push = async (items) => { for (let i = 0; i < items.length; i += 100) await post('/api/workspace/push', { items: items.slice(i, i + 100).map((x) => ({ base: 0, ...x })) }); };
    const now = new Date().toISOString();
    const task = (id, title, status) => ({ c: 'tasks.items', id, data: { id, title, description: '', status, priority: 'normal', due: null, assignee: 'OO', tags: [], checklist: [], subtasks: [], comments: [], attachments: [], activity: [], related: '', relatedType: '', carrier: '', source: 'manual', createdDate: '2025-01-01' } });
    await push([{ c: 'hire.drivers', id: 'd1', data: { id: 'd1', name: 'Bo Driver', phone: '5126660001', lifecycle: 'active', activeStage: 'Active', activeSince: now, hireDate: now, appliedAt: now, ownerName: 'Olga Owner', documents: [], activities: [] } },
      task('old1', 'Ancient finished job', 'complete'), task('old2', 'Forgotten paperwork', 'complete'), task('open1', 'Still to do', 'todo'),
      { c: 'comms.messages', id: 'm1', data: { id: 'm1', contactId: 'd1', channel: 'sms', direction: 'outbound', body: 'Hello from last winter', time: '2025-01-01T10:00:00Z', read: true } },
      ...Array.from({ length: 260 }, (_, i) => ({ c: 'phone.calls', id: 'c' + i, data: { id: 'c' + i, number: '5125550' + (100 + i), direction: 'outbound', state: 'ended', startedAt: now, duration: 5, notes: '', wrapped: true } }))]);
    execFileSync(process.env.PYTHON || 'python3', ['-c', `import sqlite3,glob,sys\nf=[x for x in glob.glob(sys.argv[1]+'/*') if open(x,'rb').read(6)==b'SQLite'][0]\nc=sqlite3.connect(f,timeout=20)\nc.execute("update records set changed=changed-200*86400 where id in ('old1','old2','m1')");assert c.total_changes==3;c.commit()`, t.dir]);
    await a.reload(); const nav = (p, label) => p.locator('aside, nav').getByText(label, { exact: true }).first().click();
    await nav(a, 'Tasks'); await a.getByText('Still to do').first().waitFor(); check('finished work from long ago is not loaded', !(await a.getByText('Ancient finished job').count()));
    await a.getByLabel('Search tasks').fill('ancient'); await a.getByText('Ancient finished job').first().waitFor(); check('search finds it', !(await a.getByText('Forgotten paperwork').count()));
    await a.getByLabel('Search tasks').fill(''); await a.getByRole('button', { name: 'Load older finished tasks' }).click(); await a.getByText('Forgotten paperwork').first().waitFor(); await a.getByText('That’s all the tasks.').waitFor(); check('older ones can be loaded', true);
    // a second window of the same account works at the same time
    const b = await a.context().newPage(); b.setDefaultTimeout(8000); await b.goto(url + '/app/'); await nav(b, 'Tasks'); await b.getByText('Still to do').first().waitFor();
    await Promise.all([[a, 'From window A'], [b, 'From window B']].map(async ([p, title]) => { await p.getByRole('button', { name: 'New Task' }).first().click(); const box = p.getByPlaceholder(/task name|title|what needs/i).first(); await box.fill(title); await p.getByRole('button', { name: /^Create( task)?$/i }).last().click(); }));
    await a.bringToFront(); await a.getByText('From window B').first().waitFor({ timeout: 15000 }); await b.bringToFront(); await b.getByText('From window A').first().waitFor({ timeout: 15000 }); check('both see what the other added', true);
    // opening a driver brings their old messages
    await b.keyboard.press('Control+k'); await b.keyboard.type('Bo Driver'); await b.getByText('Bo Driver').first().waitFor(); await b.waitForTimeout(400);
    const asked = b.waitForResponse((r) => r.url().includes('/workspace/about')); await b.keyboard.press('Enter'); const got = await (await asked).json(); check('opening a driver brings their history', got.items.some((i) => i.id === 'm1'));
    await b.getByText('Hello from last winter').first().waitFor(); check('and it is on the timeline', true);
    await b.waitForTimeout(2500);
    let since = '0'; const all = new Set(); for (;;) { const r = await a.evaluate(async (s) => (await fetch('/api/workspace/changes?since=' + encodeURIComponent(s))).json(), since); r.items.forEach((i) => i.data && all.add(i.c + i.id)); since = r.rev; if (!r.more) break; }
    check('no call was lost', [...all].filter((x) => x.startsWith('phone.calls')).length === 260, String(all.size));
    const old = await post('/api/workspace/older', { c: 'tasks.items' }); check('no finished task was lost', ['old1', 'old2'].every((x) => old.items.some((i) => i.id === x)));
    await t.finish();
  } catch (e) { await t.finish(e); }
})();
