/**
 * The model provider's, connection's, MCP server's and box's editors have their
 * Test Connection in the save strip, immediately before Discard, and nowhere else on
 * the page - see [beside Discard] below. The MCP server's says Test Connection
 * too, where it said Check.
 *
 * And on Add Provider, Test leaves what was typed where it was. It saves the
 * provider to have something to check, and then filled the form from the
 * server's answer: an answer never carries a secret, so the API key just typed
 * was emptied, and with the form now "unchanged" Create went off - the
 * provider could not be finished.
 *
 * Every Test press except Add Provider's is captured and answered here, so
 * nothing is saved or checked for real. Add Provider's is real, because the
 * bug is in what the save answers; its row is removed again by Discard, and
 * anything a killed run left is swept by name.
 */
import { BASE, WORKSPACE, open, record, finish } from './suite/harness.mjs';

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 900 } });
const PREFIX = 'zz strip test';

const sweep = async () => {
  const { modelProviders } = await graphql(
    `query($w: ID!) { modelProviders(workspaceId: $w) { id name } }`,
    { w: WORKSPACE },
  ).catch(() => ({ modelProviders: [] }));
  for (const one of modelProviders.filter((provider) => provider.name.startsWith(PREFIX))) {
    await graphql(`mutation($id: ID!) { removeModelProvider(id: $id) }`, { id: one.id }).catch(() => undefined);
  }
};

/** Mutations a Test sends, answered with a refusal so nothing is stored; the names seen are kept. */
const captured = [];
const CAPTURE = /\b(checkModelProviderDraft|testModelProvider|updateModelProvider|testWorkspaceConnection|checkMcpServer|testBoxConnection)\b/;
let capturing = true;
await page.route('**/graphql', async (route) => {
  const query = route.request().postDataJSON()?.query ?? '';
  const hit = capturing ? query.match(CAPTURE) : null;
  if (hit === null || !/^\s*mutation/.test(query)) return route.continue();
  captured.push(hit[1]);
  return route.fulfill({ json: { data: null, errors: [{ message: 'captured by the check' }] } });
});

const TEST = /^(Test Connection|Test connection|Check|Checking…|Testing…)$/;

/** The provider editor's Test: one, in the save strip, right before Discard; none in the page above it. */
const besideDiscard = async (what) => {
  const strip = page.getByTestId('save-bar');
  const inStrip = strip.getByRole('button', { name: TEST });
  await inStrip.first().waitFor({ timeout: 20_000 }).catch(() => undefined);
  const all = await page.getByRole('button', { name: TEST }).count();
  const order = await strip.getByRole('button').evaluateAll((buttons) => buttons.map((one) => (one.textContent ?? '').trim()));
  const at = order.findIndex((label) => /^(Test connection|Stop testing)$/i.test(label));
  record(
    (await inStrip.count()) === 1 && all === 1 && at >= 0 && /Discard/.test(order[at + 1] ?? ''),
    `${what}: Test is in the save strip, right before Discard, and only there (${order.join(' | ')}; ${all} on the page)`,
  );
  // And what the last test found is beside it: the status line, in the strip, ending just left of the button and centred with it.
  const beside = await strip.evaluate((bar) => {
    const status = bar.querySelector('[data-test-status]');
    const button = [...bar.querySelectorAll('button')].find((one) => /^(Test connection|Stop testing)$/i.test((one.textContent ?? '').trim()));
    if (status === null || button === undefined) return null;
    const left = status.getBoundingClientRect();
    const right = button.getBoundingClientRect();
    const text = (status.textContent ?? '').trim();
    return { text: text.slice(0, 40), gap: Math.round(right.left - left.right), level: Math.abs(left.top + left.height / 2 - (right.top + right.height / 2)) < 6, shown: left.width > 20 };
  });
  record(
    beside !== null && beside.text !== '' && beside.shown && beside.level && beside.gap >= 0 && beside.gap <= 40,
    `${what}: what the last test found is right beside Test (${JSON.stringify(beside)})`,
  );
  const below = await page.locator('[data-test-status]').count();
  record(below === 1, `${what}: and only there, not left behind in the form (${below})`);
  return inStrip.first();
};

const pressed = async (what, button, mutation) => {
  const before = captured.length;
  await button.click();
  await page.waitForTimeout(800);
  record(captured.slice(before).includes(mutation), `${what}: pressing it still asks (${captured.slice(before).join(', ') || 'nothing sent'})`);
};

try {
  await sweep();

  // Add Provider: Test in the strip, and the typed key survives it.
  capturing = false;
  await page.goto(`${BASE}/workspace/${WORKSPACE}/models/providers/new`, { waitUntil: 'domcontentloaded' });
  await page.locator('#provider-name').waitFor({ timeout: 20_000 });
  const addTest = await besideDiscard('Add Provider');
  await page.locator('#provider-name').fill(`${PREFIX} ${Date.now()}`);
  await page.locator('#provider-endpoint').fill('http://strip-test.invalid/v1');
  await page.locator('#provider-secret').fill('sk-strip-check-key');
  await addTest.click();
  await page.waitForFunction(() => {
    const button = [...document.querySelectorAll('button')].find((one) => /^(Test Connection|Checking…)$/.test((one.textContent ?? '').trim()));
    return button !== null && !/…/.test(button.textContent ?? '');
  }, null, { timeout: 30_000 }).catch(() => undefined);
  const kept = await page.locator('#provider-secret').inputValue();
  record(kept === 'sk-strip-check-key', `after Test, the API key typed is still in its box (${JSON.stringify(kept)})`);
  const create = page.getByTestId('save-bar').getByRole('button', { name: 'Create' });
  record(await create.isEnabled(), 'and Create is still on, so the provider can be finished');
  // Test saved nothing: there is no row to discard.
  await page.getByTestId('save-bar-discard').click();
  await page.waitForURL(/\/models(\b|$|#|\?)/, { timeout: 15_000 }).catch(() => undefined);
  capturing = true;

  // An existing provider.
  const { modelProviders } = await graphql(`query($w: ID!) { modelProviders(workspaceId: $w) { id name } }`, { w: WORKSPACE });
  const provider = modelProviders.find((one) => !one.name.startsWith(PREFIX));
  if (provider !== undefined) {
    await page.goto(`${BASE}/workspace/${WORKSPACE}/models/providers/${provider.id}`, { waitUntil: 'domcontentloaded' });
    await pressed('a provider', await besideDiscard('a provider'), 'checkModelProviderDraft');
  }

  // A connection.
  const { workspaceConnections } = await graphql(`query($w: ID!) { workspaceConnections(workspaceId: $w) { id } }`, { w: WORKSPACE });
  if (workspaceConnections.length > 0) {
    await page.goto(`${BASE}/workspace/${WORKSPACE}/integrations/connections/${workspaceConnections[0].id}`, { waitUntil: 'domcontentloaded' });
    await pressed('a connection', await besideDiscard('a connection'), 'testWorkspaceConnection');
  }

  // An MCP server.
  const { mcpServers } = await graphql(`query($w: ID!) { mcpServers(workspaceId: $w) { id } }`, { w: WORKSPACE });
  if (mcpServers.length > 0) {
    await page.goto(`${BASE}/workspace/${WORKSPACE}/integrations/servers/${mcpServers[0].id}`, { waitUntil: 'domcontentloaded' });
    await pressed('an MCP server', await besideDiscard('an MCP server'), 'checkMcpServer');
  }

  // A remote box.
  const { boxes } = await graphql(`query { boxes { id kind } }`);
  const remote = boxes.find((one) => one.kind === 'REMOTE');
  if (remote !== undefined) {
    await page.goto(`${BASE}/admin/boxes/${remote.id}`, { waitUntil: 'domcontentloaded' });
    await pressed('a box', await besideDiscard('a box'), 'testBoxConnection');
    // One row at a laptop's width: the status once kept room it did not use, and pushed Discard and Save under Test.
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.waitForTimeout(400);
    const middles = await page.getByTestId('save-bar').getByRole('button').evaluateAll((all) => all.map((one) => {
      const box = one.getBoundingClientRect();
      return Math.round(box.top + box.height / 2);
    }));
    record(middles.length === 3 && Math.max(...middles) - Math.min(...middles) < 4, `a box: at 1280 Test, Discard and Save are in one row (${middles.join(', ')})`);
  }
  record(provider !== undefined && workspaceConnections.length > 0, 'the workspace had a provider and a connection to open');
} finally {
  await sweep();
}

await finish(browser);
