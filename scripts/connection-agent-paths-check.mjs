/**
 * A connection says whether agents may call it at a path of their own.
 *
 * The connection's page has "Agents may call it at a path", unticked on a new
 * connection. Ticked and saved, it is kept, and the server answers it; a mail
 * connection, which no HTTP tool can call, does not offer it. Ticked, it offers the
 * methods agents may use - GET and HEAD to begin with - and the choice is kept.
 *
 * Makes its own connections, and removes them.
 */
import { BASE, WORKSPACE, open, record, finish } from './suite/harness.mjs';

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 1000 } });

const stamp = Date.now();
const made = async (input) =>
  (await graphql(`mutation($i: CreateWorkspaceConnectionInput!) { createWorkspaceConnection(input: $i) { id agentHttpPaths } }`, { i: input }))
    .createWorkspaceConnection;
const http = await made({ workspaceId: WORKSPACE, name: `zz paths ${stamp}`, type: 'HTTP', url: 'https://example.invalid' });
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
} finally {
  for (const one of [http, mailbox]) {
    if (one?.id) await graphql('mutation($id: ID!) { disconnectWorkspaceConnection(id: $id) }', { id: one.id }).catch(() => undefined);
  }
}

await finish(browser);
