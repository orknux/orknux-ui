/**
 * Test Connection on a connection's settings page tests what the form holds.
 *
 * It tested what was saved, so a changed address - reported on a Kafka
 * connection - was only tried once somebody had already saved it. With unsaved
 * changes it now sends the form to `testEditedWorkspaceConnection` and says the
 * answer is about unsaved changes; with none it tests the saved connection as
 * before; and the answer goes once the form no longer holds what was tried.
 *
 * Canned: both tests are answered here, so nothing is checked over the network.
 * It makes an HTTP connection of its own and disconnects it after: a workspace
 * need not have one, and CI's had none with an address to change.
 */
import { BASE, WORKSPACE, open, record, finish } from './suite/harness.mjs';

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 1000 } });

const asked = [];
await page.route('**/graphql', async (route) => {
  const body = route.request().postDataJSON() ?? {};
  const query = body.query ?? '';
  if (query.includes('testEditedWorkspaceConnection')) {
    asked.push({ edited: true, input: body.variables?.input });
    return route.fulfill({ json: { data: { testEditedWorkspaceConnection: { status: 'FAILED', message: 'canned: nothing answers there' } } } });
  }
  if (query.includes('testWorkspaceConnection(')) asked.push({ edited: false });
  return route.continue();
});

const own = (await graphql(
  `mutation ($w: ID!, $n: String!) { createWorkspaceConnection(input: { workspaceId: $w, name: $n, type: HTTP, url: "http://unsaved-check.invalid" }) { id } }`,
  { w: WORKSPACE, n: `zz unsaved test ${Date.now()}` },
)).createWorkspaceConnection;
try {
  await page.goto(`${BASE}/workspace/${WORKSPACE}/integrations/connections/${own.id}`, { waitUntil: 'domcontentloaded' });
  const test = page.getByRole('button', { name: 'Test Connection' });
  await test.waitFor({ timeout: 20_000 });
  const address = page.locator('#connection-url');
  const was = await address.inputValue();

  await test.click();
  await page.waitForTimeout(1500);
  record(asked.at(-1)?.edited === false, 'with nothing changed, Test checks the saved connection');

  const moved = 'http://moved.invalid:9999';
  await address.fill(moved);
  await test.click();
  const said = page.locator('[data-tested-unsaved]');
  await said.waitFor({ timeout: 10_000 }).catch(() => undefined);
  const sent = asked.at(-1);
  record(sent?.edited === true && sent.input?.url === moved, `with the address changed, Test tries the form's address (${JSON.stringify(sent?.input?.url)})`);
  record(await said.isVisible() && /unsaved/.test(await said.innerText()), `and says the answer is about unsaved changes ("${await said.innerText().catch(() => '')}")`);
  record(await page.getByText('canned: nothing answers there').isVisible(), "and shows what the check said");

  const stored = (await graphql('query($id: ID!) { workspaceConnection(id: $id) { url } }', { id: own.id })).workspaceConnection;
  record(stored.url === was, `nothing was saved (${stored.url})`);

  await address.fill(`${moved}/other`);
  await page.waitForTimeout(300);
  record(await said.count() === 0, 'typed over, the answer goes: it no longer describes the form');
  await address.fill(was);
} finally {
  await graphql('mutation ($id: ID!) { disconnectWorkspaceConnection(id: $id) }', { id: own.id }).catch(() => undefined);
}

await finish(browser);
