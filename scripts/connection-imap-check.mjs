/**
 * An email inbox (IMAP) connection is added from the Add Connection dialog and
 * its Test signs in to the mailbox and counts it.
 *
 * Asked for as "I just want to read my email inbox": a generic IMAP connection
 * an agent reads through the mail_* tools, with Gmail's settings said on the
 * form, behind the (?) on its host. What is measured is the dialog as drawn - IMAP offered as a
 * kind, the (?) on the host naming imap.gmail.com and an app password, port 993
 * filled in on choosing it, no From Address (that is sending) - and then a real
 * Test against a real IMAP server: the dialog's answer has to be "Connected"
 * with the count the server gave, the connection is added, and its page says
 * Connected once it is checked. Last, the agent form: the mail_* rows on an
 * agent's Tools list are out of reach until an IMAP connection is ticked under
 * its Connections, and in reach the moment one is - they come with the grant.
 *
 * `ci: false`: it needs an IMAP server the Orknux server can reach, which CI
 * does not run. Start GreenMail with one user and give its address:
 *
 *   docker run -d --name imap-stub -p 3143:3143 \
 *     -e GREENMAIL_OPTS='-Dgreenmail.setup.test.imap -Dgreenmail.hostname=0.0.0.0 -Dgreenmail.users=reader:app-password -Dgreenmail.verbose' \
 *     greenmail/standalone:2.1.8
 *   ORKNUX_IMAP_STUB=192.168.0.190:3143 node scripts/connection-imap-check.mjs
 *
 * It removes the connection it made, and any a previous run left behind.
 */
import { BASE, WORKSPACE, open, record, finish, chooseOption, optionsOffered } from './suite/harness.mjs';

const [HOST, PORT] = (process.env.ORKNUX_IMAP_STUB ?? '127.0.0.1:3143').split(':');
const USER = process.env.ORKNUX_IMAP_USER ?? 'reader';
const PASSWORD = process.env.ORKNUX_IMAP_PASSWORD ?? 'app-password';
const PREFIX = 'zzImapInbox';

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 1000 } });

const listed = async () =>
  (await graphql(`query ($w: ID!) { workspaceConnections(workspaceId: $w) { id name } }`, { w: WORKSPACE })).workspaceConnections;
async function sweep() {
  for (const old of (await listed()).filter((one) => one.name.startsWith(PREFIX))) {
    await graphql(`mutation ($id: ID!) { disconnectWorkspaceConnection(id: $id) }`, { id: old.id }).catch(() => undefined);
  }
}
await sweep();

await page.goto(`${BASE}/workspace/${WORKSPACE}/integrations`, { waitUntil: 'domcontentloaded' });
await page.locator('button', { hasText: /^\+ Add Connection$/ }).click();
await page.waitForSelector('#workspace-connection-name', { timeout: 20_000 });
const dialog = page.locator('dialog[open]');

const kinds = await optionsOffered(page, dialog.locator('#workspace-connection-type'));
const offered = JSON.stringify(kinds).includes('IMAP');
record(offered, `the dialog offers an email inbox (IMAP) as a kind (${JSON.stringify(kinds)})`);
if (!offered) {
  await finish(browser);
}

const name = `${PREFIX} ${Date.now()}`;
await dialog.locator('#workspace-connection-name').fill(name);
await chooseOption(page, dialog.locator('#workspace-connection-type'), 'IMAP');
await page.waitForTimeout(300);

// The providers' settings are behind the (?) on the host, as every field's explanation is.
const about = dialog.getByRole('button', { name: 'About IMAP Host' });
record((await about.count()) === 1, 'choosing it puts a (?) on the host, about Gmail and the other providers');
if ((await about.count()) === 1) await about.click();
const providers = page.getByRole('note');
await providers.first().waitFor({ timeout: 5_000 }).catch(() => undefined);
const said = (await providers.count()) > 0 ? await providers.first().innerText() : '';
record(/imap\.gmail\.com/.test(said) && /993/.test(said) && /app password/i.test(said), `it names imap.gmail.com, port 993 and an app password: "${said}"`);
// Put away by its own close, so it covers nothing the rest presses.
await page.getByRole('button', { name: 'Close the note about IMAP Host' }).click().catch(() => undefined);
record((await dialog.locator('#workspace-connection-port').inputValue()) === '993', 'the port starts at 993');
record((await dialog.locator('#workspace-connection-from').count()) === 0, 'there is no From Address: reading sends nothing');
record((await dialog.locator('#workspace-connection-folder').count()) === 1, 'there is a Folder, for somebody whose mail is not in INBOX');
record((await dialog.locator('#workspace-connection-auth').count()) === 0, 'and no Auth Type: a mailbox logs in with a user name and password');

await dialog.locator('#workspace-connection-url').fill(HOST);
await chooseOption(page, dialog.locator('#workspace-connection-security'), 'NONE');
await dialog.locator('#workspace-connection-port').fill(PORT);
await dialog.locator('#workspace-connection-username').fill(USER);
await dialog.locator('#workspace-connection-password').fill(PASSWORD);

await dialog.getByRole('button', { name: 'Test Connection' }).click();
const answer = dialog.getByTestId('connection-draft-check');
await answer.waitFor({ timeout: 30_000 }).catch(() => undefined);
const answered = (await answer.count()) > 0 ? await answer.innerText() : '(no answer)';
record(/^Connected: Signed in to /.test(answered) && /holds \d+ message/.test(answered), `Test signs in and counts the mailbox: "${answered}"`);

await dialog.getByRole('button', { name: 'Add Connection' }).click();
await page.waitForTimeout(1500);
const made = (await listed()).find((one) => one.name === name);
record(made !== undefined, 'the connection is added');

if (made !== undefined) {
  const checked = (await graphql(`mutation ($id: ID!) { testWorkspaceConnection(id: $id) { status } }`, { id: made.id })).testWorkspaceConnection;
  await page.goto(`${BASE}/workspace/${WORKSPACE}/integrations/connections/${made.id}`, { waitUntil: 'domcontentloaded' });
  await page.locator('#connection-mail-folder').waitFor({ timeout: 20_000 }).catch(() => undefined);
  record(checked.status === 'CONNECTED', `checked, it is Connected (${checked.status})`);
  record((await page.locator('#connection-mail-folder').count()) === 1, 'its page draws the Folder');
  record((await page.locator('#connection-smtp-from').count()) === 0, 'and no From Address');

  // The agent form: the mail tools come with the connection's tick, before anything is saved.
  const agent = (await graphql(
    `mutation($w: ID!, $n: String!) { createAgent(input: { workspaceId: $w, name: $n, type: LLM }) { id } }`,
    { w: WORKSPACE, n: `${PREFIX} agent ${Date.now()}` },
  ).catch(() => ({ createAgent: null }))).createAgent;
  record(agent !== null, 'a scratch agent to open');
  if (agent !== null) {
    await page.goto(`${BASE}/workspace/${WORKSPACE}/agents/${agent.id}/settings`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-grants="connections"] [data-grant-rows]', { timeout: 20_000 });
    await page.waitForTimeout(800);
    const tool = page.locator('[data-grants="tools"] [data-grant-name="mail_list"]');
    record((await tool.count()) === 1, 'the Tools list has a mail_list row');
    record((await tool.getAttribute('data-grant-out')) !== null, 'out of reach while no mailbox is granted');
    await page.locator(`[data-grants="connections"] [data-grant-name="${name}"] input[type=checkbox]`).check();
    await page.waitForTimeout(400);
    record((await tool.getAttribute('data-grant-out')) === null, 'and in reach the moment the IMAP connection is ticked');
    await graphql(`mutation($id: ID!) { deleteAgent(id: $id) }`, { id: agent.id }).catch(() => undefined);
  }
}

await sweep();
await finish(browser);
