/**
 * Project automation: rules of the form "when this happens to an issue in the
 * project (and it matches), do that", on the project's Automation tab.
 *
 *   rule     - + Add rule opens an editor; a rule is named, given its trigger,
 *              its conditions and a Send HTTP request action that goes through
 *              a workspace connection, and saved
 *   builder  - the condition builder holds All/Any groups; "Write as a query
 *              instead" shows the same conditions as the board's query text,
 *              and the builder is back with the same row
 *   text     - a query the builder has no rows for opens as text with a note
 *   fires    - a comment on an issue of the project sends the request (a stub
 *              server stands in for the webhook): the connection's credential
 *              and the templated body arrive, and the firing is in the rule's
 *              history with its HTTP status
 *   filters  - an issue the conditions do not match fires nothing
 *   test     - the dry run says what would be sent and sends nothing
 *   switch   - a disabled rule does not fire; deleting the rule takes it away
 *
 * A project, a connection, issues and a rule are made for the check and removed
 * at the end (the project, which holds issues, is archived).
 */
import http from 'node:http';
import { BASE, USER, WORKSPACE, open, record, finish } from './suite/harness.mjs';

const { browser, page, graphql } = await open({ viewport: { width: 1600, height: 1200 } });
const marker = `Zz${Date.now().toString(36).replace(/[0-9]/g, (d) => 'abcdefghij'[Number(d)]).toUpperCase().slice(-5)}`;
const KEY = `Q${marker.slice(2, 5)}`;
const made = { project: null, connection: null, issues: [], rule: null };

/**
 * The webhook: remembers what reaches it, and answers 200 unless told otherwise.
 * The connection's own health probe (HEAD /) comes here too and is not a call of the rule.
 */
const received = [];
let answer = 200;
const stub = http.createServer((request, response) => {
  const chunks = [];
  request.on('data', (chunk) => chunks.push(chunk));
  request.on('end', () => {
    if (request.method !== 'HEAD' && request.url !== '/') received.push({ method: request.method, url: request.url, authorization: request.headers.authorization ?? null, body: Buffer.concat(chunks).toString('utf8') });
    response.writeHead(answer, { 'content-type': 'application/json' });
    response.end('{"ok":true}');
  });
});
// The server calls the stub. Where the server runs in a container of its own, 127.0.0.1 is the
// container and not this machine: ORKNUX_STUB_HOST names an address the server can reach this one at.
const STUB_HOST = process.env.ORKNUX_STUB_HOST ?? '127.0.0.1';
await new Promise((resolve) => stub.listen(0, STUB_HOST === '127.0.0.1' ? '127.0.0.1' : '0.0.0.0', resolve));
const stubUrl = `http://${STUB_HOST}:${stub.address().port}`;

async function issue(title) {
  const { createIssue } = await graphql(
    'mutation($w: ID!, $t: String!, $p: ID) { createIssue(input: { workspaceId: $w, title: $t, projectId: $p }) { id number } }',
    { w: WORKSPACE, t: title, p: made.project },
  );
  made.issues.push(createIssue.id);
  return createIssue;
}
const comment = (id, text) => graphql('mutation($id: ID!, $c: String!) { commentOnIssue(id: $id, content: $c) { id } }', { id, c: text });
const history = async (id) => (await graphql('query($id: ID!) { issueAutomationHistory(id: $id) { outcome httpStatus issueNumber detail } }', { id })).issueAutomationHistory;
async function waitFor(what, test, within = 15_000) {
  for (let waited = 0; waited < within; waited += 500) {
    const got = await test();
    if (got) return got;
    await page.waitForTimeout(500);
  }
  return null;
}

try {
  const project = (await graphql(
    'mutation($w: ID!, $i: IssueProjectInput!) { createIssueProject(workspaceId: $w, input: $i) { id key } }',
    { w: WORKSPACE, i: { name: `${marker} automation`, key: KEY } },
  )).createIssueProject;
  made.project = project.id;
  made.connection = (await graphql(
    'mutation($i: CreateWorkspaceConnectionInput!) { createWorkspaceConnection(input: $i) { id } }',
    { i: { workspaceId: WORKSPACE, name: `Hook ${marker}`, type: 'HTTP', url: stubUrl, authType: 'BEARER_TOKEN', secret: `secret-${marker}` } },
  )).createWorkspaceConnection.id;
  const matching = await issue(`Release ${marker} blocks`);
  // Its title must not hold the marker the rule's condition looks for.
  const other = await issue('Nothing to do with it');

  // ---- the tab -----------------------------------------------------------
  await page.goto(`${BASE}/workspace/${WORKSPACE}/issues/projects/${project.id}?tab=automation`, { waitUntil: 'domcontentloaded' });
  await page.getByTestId('automation-add').waitFor({ timeout: 20_000 });
  record((await page.getByTestId('automation-rules').innerText()).includes('No automation rules'), 'tab: a project with no rules says so');

  // ---- make a rule: comment -> HTTP ---------------------------------------
  await page.getByTestId('automation-add').click();
  await page.getByTestId('automation-editor').waitFor({ timeout: 10_000 });

  // ---- then: one list to choose a step from, and every step can be taken out (alice, rc.19) -------------
  const steps = () => page.locator('[data-automation-action]').count();
  const startedWith = await steps();
  const remove = page.getByTestId('automation-action-remove').first();
  record(startedWith === 1 && (await remove.isEnabled()), `then: the only step can be taken out (${startedWith} step, remove enabled: ${await remove.isEnabled()})`);
  await remove.click();
  record((await steps()) === 0, 'then: and it goes');
  const then = page.getByTestId('automation-then');
  await then.click();
  const offered = await page.getByRole('option').allInnerTexts();
  record(offered.some((one) => /Run workflow/.test(one)) && offered.some((one) => /Send HTTP request/.test(one)), `then: a "Then…" list offers what a rule can do (${JSON.stringify(offered)})`);
  await page.getByRole('option', { name: 'Send HTTP request' }).click();
  record((await steps()) === 1 && (await page.locator('[data-automation-action][data-kind="send_http"]').count()) === 1, 'then: choosing one adds that step');

  // ---- then: the workspace's own actions are in the list, with a field for what each takes (alice #977) ------
  const own = (await graphql('mutation ($i: CreateActionInput!) { createAction(input: $i) { id } }', { i: { workspaceId: WORKSPACE, name: `Own ${marker}`, type: 'EXECUTE', subtype: 'HTTP_REQUEST', method: 'POST', url: `${stubUrl}/own/action` } })).createAction.id;
  const ruled = (await graphql('mutation ($p: ID!, $i: IssueAutomationInput!) { createIssueAutomation(projectId: $p, input: $i) { id } }', { p: project.id, i: { name: `Runs own ${marker}`, enabled: true, trigger: { kind: 'issue_created' }, actions: [{ kind: 'run_action', action: own }] } })).createIssueAutomation.id;
  await page.goto(`${BASE}/workspace/${WORKSPACE}/issues/projects/${project.id}?tab=automation&rule=${ruled}`, { waitUntil: 'domcontentloaded' });
  const ownStep = page.locator('[data-automation-action][data-kind="run_action"]');
  await ownStep.first().waitFor({ timeout: 15_000 });
  record((await ownStep.innerText()).includes(`Own ${marker}`), "action: a step that runs a workspace action is called by the action's name");
  await page.getByTestId('automation-then').click();
  const named = await page.getByRole('option').allInnerTexts();
  record(named.some((one) => one.includes(`Own ${marker}`)), `action: the workspace's actions are in the "Then…" list (${named.length} choices)`);
  await page.keyboard.press('Escape');
  const params = await ownStep.locator('[data-automation-param]').evaluateAll((all) => all.map((one) => one.getAttribute('data-automation-param')));
  record(params.includes('url') && params.includes('body'), `action: it has a field for each thing the action takes (${params.join(', ')})`);
  const field = ownStep.locator('[data-automation-param="body"]').locator('textarea, input').first();
  await field.fill('Own says {{issue.title}}');
  await page.getByTestId('automation-save').click();
  await page.getByTestId('automation-saved').waitFor({ timeout: 10_000 }).catch(() => undefined);
  const heard = received.length;
  await issue(`Seen by own ${marker}`);
  for (let tries = 0; tries < 20 && received.length === heard; tries += 1) await new Promise((resolve) => setTimeout(resolve, 250));
  const got = received.slice(heard).find((one) => one.url === '/own/action');
  record(got?.body === `Own says Seen by own ${marker}`, `action: saved, a new issue runs it with the words typed (${got?.body})`);
  // Only this step's own call: the steps below read the stub's list from its start.
  received.splice(heard);
  await page.screenshot({ path: 'scripts/suite/shots/automation-run-action.png' });
  await graphql('mutation ($id: ID!) { deleteIssueAutomation(id: $id) }', { id: ruled }).catch(() => undefined);
  await graphql('mutation ($id: ID!) { deleteAction(id: $id) }', { id: own }).catch(() => undefined);
  await page.goto(`${BASE}/workspace/${WORKSPACE}/issues/projects/${project.id}?tab=automation`, { waitUntil: 'domcontentloaded' });
  await page.getByTestId('automation-add').click();
  await page.getByTestId('automation-editor').waitFor({ timeout: 10_000 });
  await page.getByTestId('automation-name').fill(`Notify ${marker}`);
  record((await page.getByTestId('automation-trigger').innerText()).includes('A comment is added'), 'rule: a new rule starts on "a comment is added"');
  await page.getByTestId('automation-by').waitFor({ timeout: 5_000 });

  // The builder: one row, title contains the marker.
  await page.getByTestId('condition-add').first().click();
  await page.getByTestId('condition-field').first().click();
  await page.getByRole('option', { name: 'Title', exact: true }).click();
  await page.getByTestId('condition-op').first().click();
  await page.getByRole('option', { name: 'contains', exact: true }).click();
  await page.getByTestId('condition-value').first().fill(marker);
  await page.waitForTimeout(800);

  // The action: POST through the connection.
  await page.getByTestId('automation-connection').click();
  await page.getByRole('option', { name: `Hook ${marker}` }).click();
  await page.getByTestId('automation-path').fill('/hooks/release');
  await page.locator('#body-0').fill('{"text": "{{issue.title}} was commented by {{event.by}}"}');
  await page.getByTestId('automation-save').click();
  await page.getByTestId('automation-saved').waitFor({ timeout: 15_000 });
  const rules = (await graphql('query($p: ID!) { issueAutomations(projectId: $p) { id name enabled conditions trigger { kind by } actions { kind connectionName path method body } } }', { p: project.id })).issueAutomations;
  const rule = rules.find((one) => one.name === `Notify ${marker}`);
  made.rule = rule?.id ?? null;
  record(rule !== undefined, 'rule: saving made it, and the server has it');
  record(rule?.conditions === `title ~ ${marker}`, `rule: the builder's row is stored as the board's query (${rule?.conditions})`);
  record(rule?.trigger.kind === 'comment_added' && rule?.actions[0]?.kind === 'send_http' && rule?.actions[0]?.connectionName === `Hook ${marker}` && rule?.actions[0]?.path === '/hooks/release',
    'rule: trigger, connection and path are as chosen');
  record(rule?.actions[0]?.body.includes('{{issue.title}}'), 'rule: the body template is kept with its placeholders');
  await page.waitForFunction((id) => document.querySelector(`[data-automation-rule="${id}"]`) !== null, rule?.id, { timeout: 10_000 });
  record(page.url().includes(`rule=${rule?.id}`), 'rule: the saved rule is open, in the address');
  const listed = (await page.locator(`[data-automation-rule="${rule?.id}"]`).innerText()).replace(/\s+/g, ' ');
  record(listed.includes('when someone comments') && listed.includes('never fired'), `list: the rule is drawn with its trigger and "never fired" (${listed})`);

  // ---- builder and text stay in step --------------------------------------
  await page.getByTestId('automation-as-text').click();
  await page.getByTestId('board-query').waitFor({ timeout: 10_000 });
  const asText = await page.locator('[data-testid="board-query"] .view-lines').innerText();
  record(asText.replace(/\s+/g, ' ').includes(`title ~ ${marker}`), `text: "Write as a query instead" shows the same conditions (${asText.trim()})`);
  await page.getByTestId('automation-as-builder').click();
  await page.getByTestId('condition-builder').waitFor({ timeout: 10_000 });
  record((await page.getByTestId('condition-value').first().inputValue()) === marker, 'text: and the builder is back with the same row');

  // ---- a comment fires it -------------------------------------------------
  await comment(matching.id, 'Looks fine to me');
  const fired = await waitFor('the firing', async () => (await history(rule.id)).length > 0);
  record(fired, 'fires: a comment on an issue the conditions match fired the rule');
  const hook = await waitFor('the request', async () => received.length > 0 && received[0]);
  record(hook !== null && hook.method === 'POST' && hook.url === '/hooks/release', `fires: the stub got POST /hooks/release (${hook?.method} ${hook?.url})`);
  record(hook?.authorization === `Bearer secret-${marker}`, "fires: the connection's credential went with it - and was never in the rule");
  record(hook !== null && JSON.parse(hook.body).text === `Release ${marker} blocks was commented by ${USER}`, `fires: the body is the template filled in (${hook?.body})`);

  // ---- the history on the rule --------------------------------------------
  await page.getByTestId('automation-history-refresh').click();
  const row = page.locator('[data-firing]').first();
  await row.waitFor({ timeout: 10_000 });
  const rowText = (await row.innerText()).replace(/\s+/g, ' ');
  record(rowText.includes(`#${matching.number}`) && rowText.includes('HTTP 200') && /ok/i.test(rowText), `history: the firing is on the rule with its issue and HTTP status (${rowText})`);
  const last = (await page.locator(`[data-automation-rule="${rule.id}"]`).innerText()).replace(/\s+/g, ' ');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.getByTestId('automation-last').first().waitFor({ timeout: 15_000 });
  const lastAfter = (await page.getByTestId('automation-last').first().innerText()).replace(/\s+/g, ' ');
  record(/last: .*ok.*HTTP 200/.test(lastAfter), `list: the rule shows its last firing (${lastAfter}; before: ${last})`);

  // ---- conditions filter --------------------------------------------------
  const before = received.length;
  await comment(other.id, 'Nothing to do with the release');
  await page.waitForTimeout(2500);
  record(received.length === before && (await history(rule.id)).length === 1, 'filters: an issue the conditions do not match fires nothing');

  // ---- the dry run ---------------------------------------------------------
  await page.getByTestId('automation-test-number').fill(String(matching.number));
  await page.getByTestId('automation-test').click();
  await page.getByTestId('automation-test-result').waitFor({ timeout: 10_000 });
  const tested = (await page.getByTestId('automation-test-result').innerText()).replace(/\s+/g, ' ');
  record(tested.includes('/hooks/release') && tested.includes(`Release ${marker} blocks`), `test: the dry run says what would be sent (${tested.slice(0, 120)})`);
  record(received.length === before, 'test: and sends nothing');

  // ---- a query the builder cannot show ------------------------------------
  const fancy = (await graphql(
    'mutation($p: ID!, $i: IssueAutomationInput!) { createIssueAutomation(projectId: $p, input: $i) { id } }',
    { p: project.id, i: { name: `Fancy ${marker}`, trigger: { kind: 'issue_created' }, conditions: 'NOT type = bug', actions: [{ kind: 'send_http', method: 'POST', connection: `Hook ${marker}`, path: '/fancy' }] } },
  )).createIssueAutomation.id;
  await page.goto(`${BASE}/workspace/${WORKSPACE}/issues/projects/${project.id}?tab=automation&rule=${fancy}`, { waitUntil: 'domcontentloaded' });
  await page.getByTestId('automation-conditions-note').waitFor({ timeout: 15_000 });
  record((await page.getByTestId('condition-builder').count()) === 0, 'text: a query the builder cannot show opens as text');
  record((await page.getByTestId('automation-conditions-note').innerText()).length > 10, 'text: with a note saying why');

  // ---- groups nest: text -> builder -> text, one query stored ----------------
  await page.getByTestId('board-query').click();
  await page.keyboard.press('Control+A');
  await page.keyboard.type('type in (feature, bug) AND labels = release AND (assignee = currentUser() OR labels = p1)');
  await page.waitForTimeout(1000);
  await page.getByTestId('automation-as-builder').click();
  await page.getByTestId('condition-builder').waitFor({ timeout: 10_000 });
  record((await page.locator('[data-condition-group]').count()) === 2 && (await page.locator('[data-condition-row]').count()) === 4,
    'groups: type in (...) AND labels = ... AND (assignee ... OR labels ...) reads as an All group holding an Any group');
  record((await page.locator('[data-condition-group="1"]').getAttribute('data-mode')) === 'any', 'groups: the inner group is matched on Any (OR)');
  await page.getByTestId('automation-save').click();
  await page.getByTestId('automation-saved').waitFor({ timeout: 15_000 });
  const nested = (await graphql('query($id: ID!) { issueAutomation(id: $id) { conditions conditionGroups { mode groups { mode } } } }', { id: fancy })).issueAutomation;
  record(nested.conditions === 'type in (feature, bug) AND labels = release AND (assignee = currentUser() OR labels = p1)' && nested.conditionGroups.groups[0]?.mode === 'any',
    `groups: the one stored query comes back as the same groups (${nested.conditions})`);

  // ---- a failing receiver is visible --------------------------------------
  answer = 502;
  await comment(matching.id, 'Again');
  const failed = await waitFor('the failure', async () => (await history(rule.id)).find((one) => one.outcome === 'failed'));
  record(failed !== null && failed.httpStatus === 502, `history: a 502 is recorded as a failure (${JSON.stringify(failed)})`);
  await page.goto(`${BASE}/workspace/${WORKSPACE}/issues/projects/${project.id}?tab=automation&rule=${rule.id}`, { waitUntil: 'domcontentloaded' });
  await page.locator('[data-firing][data-outcome="failed"]').first().waitFor({ timeout: 15_000 }).then(
    () => record(true, 'history: the failed firing is drawn on the rule'),
    () => record(false, 'history: the failed firing is drawn on the rule'),
  );
  answer = 200;

  // ---- narrow phone screen (390 px): rule stacks under list with nothing past the edge (#162) ----
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(200);
  const mobile = await page.evaluate(() => {
    const rulesEl = document.querySelector('[data-testid="automation-rules"]');
    const editorEl = document.querySelector('[data-testid="automation-editor"]');
    const r = rulesEl?.getBoundingClientRect();
    const e = editorEl?.getBoundingClientRect();
    return {
      vw: window.innerWidth,
      scrollWidth: document.documentElement.scrollWidth,
      rules: r ? { left: r.left, right: r.right, bottom: r.bottom, width: r.width } : null,
      editor: e ? { left: e.left, right: e.right, top: e.top, width: e.width } : null,
    };
  });
  record(
    mobile.rules !== null &&
      mobile.editor !== null &&
      mobile.editor.top >= mobile.rules.bottom - 1 &&
      mobile.editor.width >= 300,
    `mobile: on 390 px the rule editor stacks under the list with full width (${JSON.stringify(mobile)})`,
  );
  record(
    mobile.scrollWidth <= mobile.vw + 1 &&
      (mobile.rules?.right ?? 0) <= mobile.vw + 1 &&
      (mobile.editor?.right ?? 0) <= mobile.vw + 1,
    `mobile: nothing overflows past the 390 px edge (scrollWidth=${mobile.scrollWidth}, vw=${mobile.vw}, editorRight=${mobile.editor?.right})`,
  );
  await page.setViewportSize({ width: 1600, height: 1200 });

  // ---- disable, delete ------------------------------------------------------
  await page.locator(`[data-automation-rule="${rule.id}"] [data-testid="automation-toggle"]`).click();
  await waitFor('disabled', async () => (await graphql('query($id: ID!) { issueAutomation(id: $id) { enabled } }', { id: rule.id })).issueAutomation.enabled === false);
  const held = received.length;
  await comment(matching.id, 'While it is off');
  await page.waitForTimeout(2500);
  record(received.length === held, 'switch: a disabled rule does not fire');
  page.once('dialog', (dialog) => void dialog.accept());
  await page.getByTestId('automation-delete').click();
  await waitFor('deleted', async () => (await graphql('query($id: ID!) { issueAutomation(id: $id) { id } }', { id: rule.id })).issueAutomation === null);
  record((await graphql('query($id: ID!) { issueAutomation(id: $id) { id } }', { id: rule.id })).issueAutomation === null, 'delete: the rule is gone');
  made.rule = null;
  await graphql('mutation($id: ID!) { deleteIssueAutomation(id: $id) }', { id: fancy }).catch(() => undefined);
} finally {
  stub.close();
  if (made.rule !== null) await graphql('mutation($id: ID!) { deleteIssueAutomation(id: $id) }', { id: made.rule }).catch(() => undefined);
  for (const id of made.issues) await graphql('mutation($id: ID!) { deleteIssue(id: $id) }', { id }).catch(() => undefined);
  if (made.connection !== null) await graphql('mutation($id: ID!) { deleteConnection(id: $id) }', { id: made.connection }).catch(() => undefined);
  if (made.project !== null) {
    const gone = await graphql('mutation($id: ID!) { deleteIssueProject(id: $id) }', { id: made.project }).catch(() => null);
    if (gone === null) await graphql('mutation($id: ID!) { archiveIssueProject(id: $id, archived: true) { id } }', { id: made.project }).catch(() => undefined);
  }
}

await finish(browser);
