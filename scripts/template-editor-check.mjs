/**
 * A template's contents open in an editor on its page, editable, and Save Changes writes them back into the
 * template (alice #934: "it should open editor", "editable", "update template").
 *
 * A template is published for the check from one of the workspace's models, its name changed inside the file
 * through the editor and saved, read back from the server, and deleted at the end. JSON that does not read is
 * said so and not taken.
 */
import { BASE, WORKSPACE, open, record, finish, shot } from './suite/harness.mjs';

const marker = `zz-template-edit-${Date.now()}`;
const { browser, page, graphql } = await open({ viewport: { width: 1600, height: 1000 } });
let made = null;

try {
  const models = (await graphql('query($w: ID!) { models(workspaceId: $w) { id } }', { w: WORKSPACE })).models;
  made = (await graphql('mutation($w: ID!, $m: [ID!]!, $n: String!) { publishModelTemplate(workspaceId: $w, modelIds: $m, name: $n) { id } }', { w: WORKSPACE, m: [models[0].id], n: marker })).publishModelTemplate;
  const before = (await graphql('query($id: ID!) { componentTemplateEnvelope(id: $id) }', { id: made.id }).catch(() => null))?.componentTemplateEnvelope ?? null;

  await page.goto(`${BASE}/admin/templates/${made.id}`, { waitUntil: 'domcontentloaded' });
  const open = page.getByTestId('template-edit');
  await open.waitFor({ timeout: 20_000 });
  record((await open.innerText()).trim() === 'Open in editor', 'the template page offers Open in editor');
  await open.click();
  const editor = page.getByTestId('template-editor');
  await editor.waitFor({ timeout: 10_000 });
  // It opens on the fields; the file itself is the other of the two editors (template-visual-editor-check has the first).
  record(await page.locator('[data-template-mode="visual"][aria-selected="true"]').count() === 1, 'it opens on the visual editor');
  await page.locator('[data-template-mode="json"]').click();
  await editor.locator('.view-lines').waitFor({ timeout: 10_000 });
  await page.waitForTimeout(500);
  const shown = await editor.locator('.view-lines').innerText().catch(() => '');
  record(shown.includes('{') && shown.length > 20, `it opens on what the template holds (${shown.length} characters)`);
  await page.screenshot({ path: shot('template-editor.png') });

  // Broken JSON is said so, and Save is not given it.
  await editor.locator('.view-lines').click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type(' broken');
  const refused = await page.getByTestId('template-editor-error').waitFor({ timeout: 3_000 }).then(() => true, () => false);
  record(refused, 'JSON that does not read is said so');
  record(await page.getByRole('button', { name: 'Save Changes' }).isDisabled(), 'and cannot be saved');
  // Going to the fields and back must not lose it.
  await page.locator('[data-template-mode="visual"]').click();
  record(await page.getByTestId('template-visual').count() === 0 && await page.getByTestId('template-editor-error').isVisible(), 'the visual editor waits for it to read');
  await page.locator('[data-template-mode="json"]').click();
  await page.waitForTimeout(800);
  await editor.locator('.view-lines').click();
  await page.keyboard.press('Control+End');
  await page.waitForTimeout(300);
  record((await editor.locator('.view-lines').innerText()).includes('broken'), 'and what was typed is still there');
  for (let i = 0; i < ' broken'.length; i += 1) await page.keyboard.press('Backspace');
  await page.waitForTimeout(300);

  // A real edit: a marker added as a top-level field, then Save Changes.
  const stamp = `edited-${Date.now()}`;
  await page.keyboard.press('Control+Home');
  await page.keyboard.press('End');
  await page.keyboard.type(`\n  "zzEditedBy": "${stamp}",`);
  await page.waitForTimeout(300);
  record((await page.getByTestId('template-editor-error').count()) === 0, 'the edited text reads as JSON');
  await page.getByRole('button', { name: 'Save Changes' }).click();
  await page.waitForTimeout(2500);
  const after = (await graphql('query($id: ID!) { componentTemplateEnvelope(id: $id) }', { id: made.id }).catch(() => null))?.componentTemplateEnvelope ?? '';
  record(after.includes(stamp) && after !== before, `Save Changes writes the edit into the template (${after.includes(stamp) ? 'held' : 'not held'})`);
} catch (cause) {
  record(false, `the check stopped: ${cause?.message ?? cause}`);
} finally {
  if (made !== null) await graphql('mutation($id: ID!) { deleteComponentTemplate(id: $id) }', { id: made.id }).catch(() => undefined);
  await finish(browser);
}
