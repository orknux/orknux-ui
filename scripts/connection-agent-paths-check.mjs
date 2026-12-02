/**
 * A connection says whether agents may call it at a path of their own.
 *
 * The connection's page has "Agents may call it at a path", unticked on a new
 * connection. Ticked and saved, it is kept, and the server answers it; a mail
 * connection, which no HTTP tool can call, does not offer it. Ticked, it offers the
 * methods agents may use - GET and HEAD to begin with - and the choice is kept.
 * The Add Connection dialog offers both as well, and what it adds holds them.
 *
 * Makes its own connections, and removes them.
 */
import { BASE, WORKSPACE, open, record, finish, chooseOption } from './suite/harness.mjs';

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 1000 } });

const stamp = Date.now();
const made = async (input) =>
  (await graphql(`mutation($i: CreateWorkspaceConnectionInput!) { createWorkspaceConnection(input: $i) { id agentHttpPaths } }`, { i: input }))
    .createWorkspaceConnection;
const http = await made({ workspaceId: WORKSPACE, name: `zz paths ${stamp}`, type: 'HTTP', url: 'https://example.invalid' });
let added = null;
const mailbox = await made({ workspaceId: WORKSPACE, name: `zz paths mail ${stamp}`, type: 'SMTP', url: 'smtp.example.invalid', smtpPort: 587 });
try {
  record(http?.agentHttpPaths === false, 'a connection starts closed to calls at a path');

  await page.goto(`${BASE}/workspace/${WORKSPACE}/integrations/connections/${http.id}`, { waitUntil: 'domcontentloaded' });
  const box = page.getByTestId('connection-agent-http-paths');
  await box.waitFor({ timeout: 20_000 }).catch(() => undefined);
  record((await box.count()) === 1 && !(await box.isChecked()), 'its page offers Agents may call it at a path, unticked');
  const save = page.getByRole('button', { name: 'Save Changes' });
  const methods = page.getByTestId('connection-agent-http-methods');
  record((await methods.count()) === 0, 'the methods are not offered while it is unticked');
  await box.check();
  record(await save.isEnabled(), 'ticking it is an unsaved change');
  await methods.waitFor({ timeout: 5_000 }).catch(() => undefined);
  const ticked = async () => methods.locator('input[type=checkbox]').evaluateAll((all) => all.filter((one) => one.checked).map((one) => one.dataset.method));
  record(JSON.stringify(await ticked()) === '["GET","HEAD"]', `ticked, it offers the methods with only GET and HEAD on (${JSON.stringify(await ticked())})`);
  await methods.locator('[data-method="POST"]').check();
  await methods.locator('[data-method="HEAD"]').uncheck();
  // The ticks sit on one row under the tick that allows them, inside the form.
  const row = await methods.locator('input[type=checkbox]').evaluateAll((all) => all.map((one) => Math.round(one.getBoundingClientRect().top)));
  record(row.every((top) => Math.abs(top - row[0]) <= 2), `the six methods sit on one row (${row.join(', ')})`);
  await save.click();
  await page.waitForTimeout(800);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await box.waitFor({ timeout: 20_000 }).catch(() => undefined);
  record(await box.isChecked().catch(() => false), 'ticked and saved, it is kept');
  const { workspaceConnection } = await graphql('query($id: ID!) { workspaceConnection(id: $id) { agentHttpPaths agentHttpMethods } }', { id: http.id });
  record(workspaceConnection?.agentHttpPaths === true, 'and the server holds it');
  record(JSON.stringify(workspaceConnection?.agentHttpMethods) === '["GET","POST"]', `with the methods chosen (${JSON.stringify(workspaceConnection?.agentHttpMethods)})`);
  record(JSON.stringify(await ticked()) === '["GET","POST"]', 'and the page shows them after a reload');

  if (mailbox?.id) {
    await page.goto(`${BASE}/workspace/${WORKSPACE}/integrations/connections/${mailbox.id}`, { waitUntil: 'domcontentloaded' });
    await page.getByTestId('connection-grant-new-agents').waitFor({ timeout: 20_000 }).catch(() => undefined);
    record((await page.getByTestId('connection-agent-http-paths').count()) === 0, 'a mail connection does not offer it');
  } else {
    record(false, 'a mail connection could be made to look at');
  }
  /* ---- the same, in the Add Connection dialog ---- */

  await page.goto(`${BASE}/workspace/${WORKSPACE}/integrations`, { waitUntil: 'domcontentloaded' });
  await page.locator('button', { hasText: /^\+ Add Connection$/ }).click();
  await page.waitForSelector('#workspace-connection-name', { timeout: 20_000 });
  const dialog = page.locator('dialog[open]');
  const DIALOG_NAME = `zz paths dialog ${stamp}`;
  await dialog.locator('#workspace-connection-name').fill(DIALOG_NAME);
  await chooseOption(page, dialog.locator('#workspace-connection-type'), 'HTTP');
  await dialog.locator('#workspace-connection-url').fill('https://example.invalid/api');
  const offered = dialog.getByTestId('connection-agent-http-paths');
  await offered.waitFor({ timeout: 5_000 }).catch(() => undefined);
  record((await offered.count()) === 1 && !(await offered.isChecked()), 'the Add Connection dialog offers it too, unticked');
  record((await dialog.getByTestId('connection-agent-http-methods').count()) === 0, 'with no methods until it is ticked');
  await offered.check();
  const dialogMethods = dialog.getByTestId('connection-agent-http-methods');
  await dialogMethods.locator('[data-method="PUT"]').check().catch(() => undefined);
  const inDialog = await dialogMethods.locator('input[type=checkbox]').evaluateAll((all) => all.filter((one) => one.checked).map((one) => one.dataset.method));
  record(JSON.stringify(inDialog) === '["GET","HEAD","PUT"]', `ticked, the dialog offers the methods, GET and HEAD to start (${JSON.stringify(inDialog)})`);
  // Inside the dialog's column, every tick in view.
  const fits = await dialog.evaluate((box) => {
    const edge = box.getBoundingClientRect();
    return [...box.querySelectorAll('[data-testid="connection-agent-http-methods"] input')].every((one) => one.getBoundingClientRect().right <= edge.right);
  });
  record(fits, 'and every method fits inside the dialog');
  await dialog.getByRole('button', { name: 'Add Connection' }).click();
  await page.waitForTimeout(1500);
  const { workspaceConnections } = await graphql('query($w: ID!) { workspaceConnections(workspaceId: $w) { id name agentHttpPaths agentHttpMethods } }', { w: WORKSPACE });
  added = (workspaceConnections ?? []).find((one) => one.name === DIALOG_NAME) ?? null;
  record(added?.agentHttpPaths === true && JSON.stringify(added?.agentHttpMethods) === '["GET","HEAD","PUT"]',
    `added from the dialog, the server holds both (${JSON.stringify(added)})`);
} finally {
  for (const one of [http, mailbox, added]) {
    if (one?.id) await graphql('mutation($id: ID!) { disconnectWorkspaceConnection(id: $id) }', { id: one.id }).catch(() => undefined);
  }
}

await finish(browser);
