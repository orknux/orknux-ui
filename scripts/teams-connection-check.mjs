/**
 * A Microsoft Teams bot connection: offered in Add Connection with the three
 * things a bot is - its app id, its tenant and its client secret - and nothing
 * of an HTTP endpoint's; added from there with all three; and on its own page
 * showing the messaging endpoint to paste into Azure, with the id and tenant
 * it was given.
 */
import { BASE, WORKSPACE, open, record, finish, chooseOption } from './suite/harness.mjs';

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 1000 } });

const stamp = Date.now();
const NAME = `zz teams ${stamp}`;
const APP = '2c1a2b3c-1111-2222-3333-444455556666';
const TENANT = '9d2f0000-aaaa-bbbb-cccc-000000000001';
let added = null;

try {
  await page.goto(`${BASE}/workspace/${WORKSPACE}/integrations`, { waitUntil: 'domcontentloaded' });
  await page.locator('button', { hasText: /^\+ Add Connection$/ }).click();
  await page.waitForSelector('#workspace-connection-name', { timeout: 20_000 });
  const dialog = page.locator('dialog[open]');
  await dialog.locator('#workspace-connection-name').fill(NAME);
  await chooseOption(page, dialog.locator('#workspace-connection-type'), { value: 'TEAMS', label: 'Microsoft Teams bot' });

  const app = dialog.getByTestId('workspace-connection-teams-app');
  await app.waitFor({ timeout: 5_000 }).catch(() => undefined);
  record((await app.count()) === 1, 'choosing Microsoft Teams bot asks for the bot\'s app ID');
  record((await dialog.getByTestId('workspace-connection-teams-tenant').count()) === 1, 'and the tenant ID');
  record((await dialog.locator('#workspace-connection-url').count()) === 0, 'and no address, since answers go where each message came from');
  record((await dialog.getByTestId('connection-agent-http-paths').count()) === 0, 'and nothing an HTTP endpoint is asked');

  const add = dialog.locator('button', { hasText: /^Add Connection$/ });
  await app.fill(APP);
  await dialog.getByTestId('workspace-connection-teams-tenant').fill(TENANT);
  record(await add.isDisabled(), 'without its client secret it cannot be added yet');
  await dialog.locator('#workspace-connection-teams-secret').fill('the client secret');
  record(await add.isEnabled(), 'with all three it can');
  await add.click();
  await dialog.waitFor({ state: 'detached', timeout: 10_000 }).catch(() => undefined);

  const { workspaceConnections } = await graphql(
    'query($w: ID!) { workspaceConnections(workspaceId: $w) { id name type clientId tenantId secretSet } }',
    { w: WORKSPACE },
  );
  added = (workspaceConnections ?? []).find((one) => one.name === NAME) ?? null;
  record(added?.type === 'TEAMS' && added?.clientId === APP && added?.tenantId === TENANT && added?.secretSet === true,
    `the server holds a Teams bot with its app id, tenant and secret (${JSON.stringify(added)})`);

  if (added?.id) {
    await page.goto(`${BASE}/workspace/${WORKSPACE}/integrations/connections/${added.id}`, { waitUntil: 'domcontentloaded' });
    const endpoint = page.getByTestId('connection-teams-endpoint');
    await endpoint.waitFor({ timeout: 20_000 }).catch(() => undefined);
    const shown = await endpoint.inputValue().catch(() => '');
    record(shown === `${new URL(BASE).origin}/api/teams/${added.id}/messages`, `its page shows the messaging endpoint to paste into Azure (${shown})`);
    record((await page.getByTestId('connection-teams-app').inputValue().catch(() => '')) === APP, 'and the app ID it was given');
    record((await page.getByTestId('connection-teams-tenant').inputValue().catch(() => '')) === TENANT, 'and its tenant');
  }

  // Microsoft's door is open to Microsoft and to nobody without its token.
  const unsigned = await page.request.post(`${BASE}/api/teams/${added?.id ?? 0}/messages`, {
    data: { type: 'message', text: 'hi' },
    headers: { Authorization: 'Bearer not-microsofts' },
  });
  record(unsigned.status() === 401, `a message without Microsoft's token is refused (${unsigned.status()})`);
} finally {
  if (added?.id) await graphql('mutation($id: ID!) { disconnectWorkspaceConnection(id: $id) }', { id: added.id }).catch(() => undefined);
}

await finish(browser);
