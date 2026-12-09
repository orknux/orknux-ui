/**
 * A plugin's workflow template, where people meet it.
 *
 *   picker  - Workflows -> Use template lists it, saying which plugin it came from
 *   list    - Admin -> Templates names the plugin where the author would be
 *   page    - its own page says it follows the plugin, and offers no Save,
 *             no file to replace and no Delete
 *
 * A plugin is loaded for it, holding one template made from a workflow
 * exported here, and unloaded again at the end.
 */
import { BASE, WORKSPACE, drawn, open, record, finish } from './suite/harness.mjs';

const { browser, context, page, graphql } = await open({ viewport: { width: 1440, height: 1000 } });
const stamp = Date.now();
const NAME = `zz plugin template ${stamp}`;

let pluginId = null;
let workflowId = null;
try {
  /* ---- a plugin holding one template ---- */
  const made = await graphql(
    'mutation ($i: CreateWorkflowInput!) { createWorkflow(input: $i) { workflowId } }',
    { i: { workspaceId: WORKSPACE, name: `zz template source ${stamp}`, description: 'Made into a plugin template.' } },
  );
  workflowId = made.createWorkflow.workflowId;
  const { exportComponent } = await graphql(
    'query ($w: ID!, $id: ID!) { exportComponent(workspaceId: $w, kind: WORKFLOW, id: $id, depth: DEEP) { json } }',
    { w: WORKSPACE, id: workflowId },
  );
  const source = `export default class ZzTemplates extends OrknuxPlugin {
  id() { return 'zztemplates'; }
  apiVersion() { return 1; }
  templates() { return [{ name: ${JSON.stringify(NAME)}, description: 'Brought by a plugin.', envelope: ${exportComponent.json} }]; }
}`;
  const loaded = await context.request.post(`${BASE}/api/plugins`, {
    multipart: { file: { name: 'zztemplates.js', mimeType: 'text/javascript', buffer: Buffer.from(source) } },
  });
  const answer = await loaded.json().catch(() => ({}));
  pluginId = answer.plugin?.id ?? null;
  if (!record(loaded.ok() && pluginId !== null, `the plugin loads (${loaded.status()})`)) throw new Error('not loaded');

  /* ---- the picker ---- */
  await page.goto(`${BASE}/workspace/${WORKSPACE}`, { waitUntil: 'domcontentloaded' });
  await drawn(page, 'Workflows');
  await page.getByRole('button', { name: 'Use template' }).first().click();
  const picker = page.locator('dialog[open]');
  const choice = picker.getByTestId('template-choice').filter({ hasText: NAME });
  const listed = record(await choice.waitFor({ timeout: 10_000 }).then(() => true, () => false), 'picker: Use template on Workflows lists it');
  if (listed) {
    const said = await choice.innerText();
    record(said.includes('from the zztemplates plugin'), `picker: it says which plugin brought it (${said.replace(/\s+/g, ' ')})`);
  }
  await page.keyboard.press('Escape');

  /* ---- the admin list and the template's own page ---- */
  const { componentTemplates } = await graphql('{ componentTemplates { id name fromPlugin } }');
  const held = componentTemplates.find((one) => one.name === NAME);
  record(held?.fromPlugin === 'zztemplates', `list: the server says it is the plugin's (${held?.fromPlugin})`);

  await page.goto(`${BASE}/admin/templates`, { waitUntil: 'domcontentloaded' });
  const row = page.locator('a', { hasText: NAME }).first();
  await row.waitFor({ timeout: 10_000 }).catch(() => {});
  const marked = await page.getByTestId('template-from-plugin').filter({ hasText: 'Plugin zztemplates' }).count();
  record(marked >= 1, `list: the row names the plugin (${marked})`);

  if (held !== undefined) {
    await page.goto(`${BASE}/admin/templates/${held.id}`, { waitUntil: 'domcontentloaded' });
    const note = page.getByTestId('template-plugin-note');
    record(await note.waitFor({ timeout: 10_000 }).then(() => true, () => false), 'page: it says the template follows the plugin');
    await page.waitForTimeout(500);
    record(await page.locator('#template-name').evaluate((input) => input.readOnly), 'page: the name cannot be edited');
    record((await page.getByRole('button', { name: 'Save Changes' }).count()) === 0, 'page: no Save');
    record((await page.locator('#template-file').count()) === 0, 'page: no file to replace it with');
    record((await page.getByRole('button', { name: 'Delete Template' }).count()) === 0, 'page: no Delete');
  }
} finally {
  if (pluginId !== null) await graphql(`mutation { unloadPlugin(id: ${pluginId}) }`).catch(() => {});
  if (workflowId !== null) {
    await graphql('mutation ($id: ID!) { removeWorkflow(id: $id) }', { id: workflowId }).catch(() => {});
  }
}

await finish(browser);
