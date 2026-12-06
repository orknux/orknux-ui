/**
 * An agent's settings catch up at once with a connection changed in another
 * tab.
 *
 * The form's connection list was read once, when the page opened: a
 * connection switched from SMTP to an IMAP inbox in another tab stayed SMTP
 * there until the settings were opened again, and the mail tools stayed
 * greyed out beside it. A save of a connection is now said to every open page
 * of the browser, and the list is read again when it is.
 *
 * Here the connection is renamed on its own page in a second tab, with Save,
 * and the first tab - never touched, never focused - shows the new name.
 */
import { BASE, WORKSPACE, open, record, finish } from './suite/harness.mjs';

const stamp = Date.now();
const before = `zz refresh before ${stamp}`;
const after = `zz refresh after ${stamp}`;

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 1000 } });

const connection = (await graphql(
  `mutation ($input: CreateWorkspaceConnectionInput!) { createWorkspaceConnection(input: $input) { id } }`,
  { input: { workspaceId: WORKSPACE, name: before, type: 'HTTP', url: 'https://example.invalid' } },
)).createWorkspaceConnection;
const agent = (await graphql(
  `mutation($w: ID!, $n: String!) { createAgent(input: { workspaceId: $w, name: $n, type: LLM }) { id } }`,
  { w: WORKSPACE, n: `zz refresh agent ${stamp}` },
)).createAgent;

try {
  await page.goto(`${BASE}/workspace/${WORKSPACE}/agents/${agent.id}/settings`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector(`[data-grants="connections"] [data-grant-name="${before}"]`, { timeout: 20_000 }).catch(() => undefined);
  record((await page.locator(`[data-grants="connections"] [data-grant-name="${before}"]`).count()) === 1, 'the connection is listed under its name');

  // Changed in another tab, on the connection's own page.
  const other = await page.context().newPage();
  await other.goto(`${BASE}/workspace/${WORKSPACE}/integrations/connections/${connection.id}`, { waitUntil: 'domcontentloaded' });
  await other.waitForSelector('#connection-name', { timeout: 20_000 });
  await other.fill('#connection-name', after);
  await other.getByRole('button', { name: 'Save Changes' }).click();
  const caught = await page
    .waitForSelector(`[data-grants="connections"] [data-grant-name="${after}"]`, { timeout: 8_000 })
    .then(() => true)
    .catch(() => false);
  record(caught, 'the settings open in the first tab show the new name, without reopening them');
  record((await page.locator(`[data-grants="connections"] [data-grant-name="${before}"]`).count()) === 0, 'and the old name is gone');
} finally {
  await graphql(`mutation($id: ID!) { deleteAgent(id: $id) }`, { id: agent.id }).catch(() => undefined);
  await graphql(`mutation ($id: ID!) { disconnectWorkspaceConnection(id: $id) }`, { id: connection.id }).catch(() => undefined);
}

await finish(browser);
