/* Two companies in two browsers: own workspace, own connections, no sight of each other. */
const { start, setup, PW } = require('./helpers.cjs');
(async () => {
  const t = await start(Number(process.env.PORT) || 8971); const { check, url } = t; const shots = process.env.SHOTS;
  const shot = (p, n) => shots && p.screenshot({ path: `${shots}/${n}.png` });
  try {
    const a = await t.person(); await setup(a, url);
    const nav = (p, label) => p.locator('aside, nav').getByText(label, { exact: true }).first().click();
    await a.getByText('Settings', { exact: true }).first().waitFor();
    await nav(a, 'Settings'); await a.getByRole('button', { name: 'Companies', exact: true }).click();
    await a.getByRole('button', { name: 'Add company' }).click();
    await a.getByLabel('Company name').fill('Beta Freight'); await a.getByLabel('Owner’s name').fill('Bob Beta'); await a.getByLabel('Owner’s email').fill('bob@beta.example');
    await a.getByRole('button', { name: 'Add and invite' }).click();
    const link = await a.getByTestId('invite-link').inputValue(); check('the new owner gets a link', link.includes('/app/join/'));
    await a.getByRole('button', { name: 'Done', exact: true }).click(); await a.locator('[data-company="Beta Freight"]').waitFor(); await shot(a, 'companies');

    const b = await t.person(); await b.goto(link); await b.getByText('Join Beta Freight').waitFor();
    await b.locator('input[type=password]').first().fill(PW); await b.locator('form button, button[type=submit]').last().click();
    await b.getByText('Settings', { exact: true }).first().waitFor();
    const push = (p, c, id, data) => p.evaluate(async (x) => (await fetch('/api/workspace/push', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ items: [x] }) })).status, { c, id, data, base: 0 });
    await push(b, 'recruit.leads', 'lead1', { id: 'lead1', name: 'Bella Betaonly', phone: '5125550101', stageName: 'New lead', stageSince: new Date().toISOString(), createdAt: new Date().toISOString(), activities: [], documents: [], tasks: [], flags: [], screening: {}, consent: { status: 'not_asked' } });
    await push(a, 'recruit.leads', 'lead1', { id: 'lead1', name: 'Al Alphaonly', phone: '5125550102', stageName: 'New lead', stageSince: new Date().toISOString(), createdAt: new Date().toISOString(), activities: [], documents: [], tasks: [], flags: [], screening: {}, consent: { status: 'not_asked' } });
    for (const [p, mine, other, who] of [[a, 'Al Alphaonly', 'Bella Betaonly', 'Alpha'], [b, 'Bella Betaonly', 'Al Alphaonly', 'Beta']]) {
      await nav(p, 'Pipelines'); await p.getByText(mine).first().waitFor(); check(`${who} sees only its own lead`, !(await p.content()).includes(other));
    }
    await shot(b, 'beta-pipeline');

    await nav(b, 'Settings');
    check('only the server’s company manages companies', (await b.getByRole('button', { name: 'Companies', exact: true }).count()) === 0);
    await b.getByRole('button', { name: 'Company', exact: true }).click(); await b.getByLabel('Company name').waitFor();
    check('replies go to the new company’s owner', (await b.getByLabel('Email for drivers’ replies').inputValue()) === 'bob@beta.example');
    await shot(b, 'company');
    await b.getByLabel('Company name').fill('Beta Freight LLC'); await b.getByRole('button', { name: 'Save', exact: true }).click(); await b.getByText('Company details saved').waitFor();
    await b.getByRole('button', { name: 'Connections', exact: true }).click();
    const tw = b.locator('[data-connection=twilio]'); await tw.getByRole('button', { name: 'Connect' }).click();
    check('cannot save an unfinished form', await b.getByRole('button', { name: 'Save', exact: true }).isDisabled());
    await b.getByLabel('Account SID').fill('AC123'); await b.getByLabel('Auth Token').fill('beta-token'); await b.getByLabel('Phone number').fill('+12145550100'); await shot(b, 'connect-twilio');
    await b.getByRole('button', { name: 'Save', exact: true }).click(); await tw.getByText('Connected', { exact: true }).waitFor(); await shot(b, 'connections');
    check('the token is never sent back', !(await b.evaluate(async () => (await fetch('/api/connections')).text())).includes('beta-token'));
    await nav(a, 'Settings'); await a.getByRole('button', { name: 'Connections', exact: true }).click(); await a.locator('[data-connection=twilio]').waitFor();
    check('the other company is still not connected', await a.locator('[data-connection=twilio]').getByText('Not connected').isVisible());
    await b.getByText('Phone', { exact: true }).click(); await b.getByRole('heading', { name: 'Phone', exact: true }).waitFor(); await shot(b, 'phone');
    await b.getByRole('button', { name: 'Lead Sources', exact: true }).click(); await b.getByText('/api/in/').first().waitFor(); await shot(b, 'leadsources');

    // two teammates' changes reach each other
    await b.reload(); await nav(b, 'Pipelines'); await b.getByText('Bella Betaonly').first().waitFor();
    const b2 = await t.person(); await b2.goto(url + '/app/'); await b2.locator('input[type=email]').fill('bob@beta.example'); await b2.locator('input[type=password]').fill(PW); await b2.keyboard.press('Enter');
    await nav(b2, 'Pipelines'); await b2.getByText('Bella Betaonly').first().waitFor();
    await push(b2, 'recruit.leads', 'lead2', { id: 'lead2', name: 'Newly Added', phone: '5125550103', stageName: 'New lead', stageSince: new Date().toISOString(), createdAt: new Date().toISOString(), activities: [], documents: [], tasks: [], flags: [], screening: {}, consent: { status: 'not_asked' } });
    await b.getByText('Newly Added').first().waitFor(); check('a teammate’s new lead appears by itself', true);

    await nav(a, 'Settings'); await a.getByRole('button', { name: 'Companies', exact: true }).click();
    await a.locator('[data-company="Beta Freight LLC"]').getByRole('button', { name: 'Pause' }).click(); await a.getByRole('dialog').getByRole('button', { name: 'Pause' }).click(); await a.getByText('Paused', { exact: true }).waitFor();
    check('a paused company is locked out', (await b.evaluate(async () => (await fetch('/api/workspace/changes')).status)) === 401);
    const phone = await t.person({ width: 390, height: 800 }); await phone.goto(url + '/app/'); await phone.locator('input[type=email]').fill('bob@beta.example'); await phone.locator('input[type=password]').fill(PW); await phone.keyboard.press('Enter');
    await phone.getByText('paused', { exact: false }).waitFor(); check('and is told why', true); await shot(phone, 'paused');
    await t.finish();
  } catch (e) { await t.finish(e); }
})();
