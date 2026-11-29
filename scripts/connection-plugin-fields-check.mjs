/**
 * A plugin's kind of connection asks for values of its own, beside the address
 * and the credential - GitHub's Organization and Default agent model.
 *
 * The Add Connection dialog draws a box per field the chosen kind declares and
 * sends what was typed as `pluginFields`; the connection's settings page shows
 * the stored values in the same boxes and sends them back on Save. A kind that
 * declares none draws none.
 *
 * Canned: the kind is answered here, and so are the create and the update,
 * so what the page sends can be read exactly. Nothing reaches the database.
 */
import { BASE, WORKSPACE, open, record, finish, chooseOption } from './suite/harness.mjs';

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 900 } });

const KIND = {
  id: 'hub/hub', name: 'hub', label: 'Code hub', description: null,
  urlPlaceholder: 'https://api.hub.example', defaultUrl: 'https://api.hub.example', guide: null, checks: false,
  fields: [
    { name: 'organization', label: 'Organization', description: 'The owner to fall back to.', placeholder: 'acme' },
    { name: 'defaultModel', label: 'Default agent model', description: null, placeholder: 'claude-sonnet-4.6' },
  ],
  pluginKey: 'hub', pluginName: 'Hub',
};
const PLAIN = { ...KIND, id: 'hub/plain', name: 'plain', label: 'Plain hub', fields: [] };

const created = [];
const updated = [];
let stored = null;

await page.route('**/graphql', async (route) => {
  const body = route.request().postDataJSON() ?? {};
  const query = body.query ?? '';
  if (query.includes('pluginConnectionTypes')) {
    const answered = await route.fetch();
    const json = await answered.json();
    if (json.data) json.data.pluginConnectionTypes = [KIND, PLAIN];
    return route.fulfill({ response: answered, json });
  }
  if (query.includes('createWorkspaceConnection')) {
    created.push(body.variables?.input);
    return route.fulfill({ json: { errors: [{ message: 'canned: not created' }] } });
  }
  if (stored !== null && query.includes('updateWorkspaceConnection')) {
    updated.push(body.variables?.input);
    return route.fulfill({ json: { data: { updateWorkspaceConnection: { ...stored, pluginFields: body.variables?.input?.pluginFields ?? stored.pluginFields } } } });
  }
  if (stored !== null && query.includes('workspaceConnection(')) {
    return route.fulfill({ json: { data: { workspaceConnection: stored } } });
  }
  return route.continue();
});

await page.goto(`${BASE}/workspace/${WORKSPACE}/integrations`, { waitUntil: 'domcontentloaded' });
await page.locator('button', { hasText: /^\+ Add Connection$/ }).click();
await page.waitForSelector('#workspace-connection-name', { timeout: 20_000 });
const dialog = page.locator('dialog[open]');

await chooseOption(page, dialog.locator('#workspace-connection-type'), 'hub/plain');
await page.waitForTimeout(300);
record(await dialog.locator('[data-plugin-field]').count() === 0, 'a kind that declares no fields draws none');

await chooseOption(page, dialog.locator('#workspace-connection-type'), 'hub/hub');
await page.waitForTimeout(300);
const drawn = await dialog.locator('[data-plugin-field]').evaluateAll((rows) => rows.map((row) => row.getAttribute('data-plugin-field')));
record(JSON.stringify(drawn) === JSON.stringify(['organization', 'defaultModel']), `the dialog draws a box per declared field, in order (${JSON.stringify(drawn)})`);
const box = dialog.locator('#workspace-connection-field-organization');
record(await box.getAttribute('placeholder') === 'acme', 'with the placeholder the plugin gave');
/** Between the label's text and its (?), as every other hinted label on the form has. */
const hintGap = (root, field) => root.locator(`[data-plugin-field="${field}"]`).evaluate((row) => {
  const label = row.querySelector('label');
  const hint = label?.nextElementSibling ?? label?.querySelector('button');
  if (!label || !hint) return null;
  const range = document.createRange();
  range.selectNodeContents(label);
  return Math.round(hint.getBoundingClientRect().left - range.getBoundingClientRect().right);
});
const dialogGap = await hintGap(dialog, 'organization');
record(dialogGap !== null && dialogGap >= 4, `the (?) stands apart from its label in the dialog (${dialogGap}px)`);
const widths = await dialog.evaluate((element) => {
  const name = element.querySelector('#workspace-connection-name').getBoundingClientRect();
  const field = element.querySelector('#workspace-connection-field-organization').getBoundingClientRect();
  return { name: Math.round(name.width), field: Math.round(field.width), left: Math.round(Math.abs(name.left - field.left)) };
});
record(widths.name === widths.field && widths.left <= 1, `the boxes line up with the form's other boxes (${JSON.stringify(widths)})`);

await dialog.locator('#workspace-connection-name').fill('Hub fields check');
await box.fill(' acme ');
await dialog.locator('button[type=submit]').click();
await page.waitForTimeout(800);
const sent = created.at(-1)?.pluginFields ?? null;
record(JSON.stringify(sent) === JSON.stringify([{ name: 'organization', value: 'acme' }, { name: 'defaultModel', value: '' }]),
  `Add sends every declared field, trimmed (${JSON.stringify(sent)})`);
await page.keyboard.press('Escape');

// The settings page of a connection of that kind: a real row, worn as the canned kind.
const { workspaceConnections } = await graphql('query($w: ID!) { workspaceConnections(workspaceId: $w) { id } }', { w: WORKSPACE });
const real = workspaceConnections[0];
if (real === undefined) {
  record(false, 'the workspace has a connection to open the settings page of');
} else {
  const full = await page.evaluate(async (id) => {
    const answer = await fetch('/graphql', {
      method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ query: 'query($id: ID!) { workspaceConnection(id: $id) { id workspaceId name type pluginType url description urlOverride grantNewAgents effectiveUrl authType headers { name value } inherited secretSet secretVariableId secretVariableName secretVariableCatalog secretVariableMissing appTokenSet appTokenVariableId appTokenVariableName appTokenVariableCatalog appTokenVariableMissing userTokenSet userTokenVariableId userTokenVariableName userTokenVariableCatalog userTokenVariableMissing smtpPort smtpUsername smtpFrom smtpSecurity status lastCheckMessage lastCheckedAt } }', variables: { id } }),
    });
    return (await answer.json()).data?.workspaceConnection ?? null;
  }, real.id);
  stored = { ...full, type: 'HTTP', pluginType: 'hub/hub', pluginFields: [{ name: 'organization', value: 'acme' }] };
  await page.goto(`${BASE}/workspace/${WORKSPACE}/integrations/connections/${real.id}`, { waitUntil: 'domcontentloaded' });
  const org = page.locator('#connection-field-organization');
  await org.waitFor({ timeout: 20_000 }).catch(() => undefined);
  record(await org.inputValue().catch(() => '') === 'acme', 'the settings page shows the stored value in its box');
  const pageGap = await hintGap(page, 'organization');
  record(pageGap !== null && pageGap >= 4, `and on the settings page (${pageGap}px)`);
  await page.locator('#connection-field-defaultModel').fill('gpt-5.4');
  const save = page.getByRole('button', { name: /^Save/ }).first();
  await save.click().catch(() => undefined);
  await page.waitForTimeout(900);
  const back = updated.at(-1)?.pluginFields ?? null;
  record(JSON.stringify(back) === JSON.stringify([{ name: 'organization', value: 'acme' }, { name: 'defaultModel', value: 'gpt-5.4' }]),
    `Save sends the fields back (${JSON.stringify(back)})`);
}

await finish(browser);
