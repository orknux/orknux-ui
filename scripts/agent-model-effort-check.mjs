/**
 * An agent with a thinking effort is moved to a model that takes none, and the save goes through; a save that is
 * refused says why beside Save, in view (alice #1223: "changing agent model in settings does not save").
 *
 * The effort of the old model was sent along, the server refused it, the new model's form has no field to clear it
 * in, and the refusal was written at the end of a form several windows long.
 *
 * Makes two providers with a model each and two agents, and removes them.
 */
import { BASE, WORKSPACE, open, record, finish, shot } from './suite/harness.mjs';

const stamp = Date.now().toString(36);
const { browser, page, graphql } = await open({ viewport: { width: 1280, height: 800 } });
const providers = [];
const agents = [];
const saveButton = page.getByRole('button', { name: 'Save Changes' });

async function model(name, type) {
  const provider = (await graphql('mutation ($input: CreateModelProviderInput!) { createModelProvider(input: $input) { id } }',
    { input: { workspaceId: WORKSPACE, name: `${name} ${stamp}`, type, endpoint: 'http://models.invalid', secret: 'sk-check' } })).createModelProvider.id;
  providers.push(provider);
  return (await graphql('mutation ($input: CreateModelInput!) { createModel(input: $input) { id } }',
    { input: { providerId: provider, name: `${name} ${stamp}`, modelId: name.toLowerCase(), kind: 'CHAT' } })).createModel.id;
}

try {
  const takes = await model('zz-takes', 'OPENAI');
  const none = await model('zz-none', 'ANTHROPIC');
  for (const name of [`zz-effort ${stamp}`, `zz-taken ${stamp}`]) {
    agents.push((await graphql('mutation ($input: CreateAgentInput!) { createAgent(input: $input) { id } }', { input: { workspaceId: WORKSPACE, name, type: 'LLM' } })).createAgent.id);
  }
  await graphql('mutation ($id: ID!, $input: UpdateAgentInput!) { updateAgent(id: $id, input: $input) { id } }',
    { id: agents[0], input: { name: `zz-effort ${stamp}`, modelId: takes, reasoningEffort: 'none' } });

  await page.goto(`${BASE}/workspace/${WORKSPACE}/agents/${agents[0]}/settings`, { waitUntil: 'domcontentloaded' });
  const picker = page.locator('#agent-model');
  await picker.waitFor({ timeout: 20_000 });
  await page.waitForTimeout(1000);
  await picker.click();
  await page.getByRole('option', { name: new RegExp(`zz-none ${stamp}`) }).first().click();
  await saveButton.click();
  await page.waitForTimeout(2000);
  record(await saveButton.isDisabled(), 'with another model picked and saved, there is nothing left to save');
  const held = (await graphql('query ($id: ID!) { agent(id: $id) { modelId reasoningEffort } }', { id: agents[0] })).agent;
  record(held.modelId === none && held.reasoningEffort === null, `the agent holds the new model, and not the old one's effort (${JSON.stringify(held)})`);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await picker.waitFor({ timeout: 20_000 });
  await page.waitForTimeout(1000);
  record((await picker.innerText()).includes('zz-none'), `and after a reload it is still chosen (${(await picker.innerText()).trim()})`);

  // Refused for a reason that stays one: another agent's name.
  await page.locator('#agent-name').fill(`zz-taken ${stamp}`);
  await saveButton.click();
  const refusal = page.getByRole('alert').filter({ hasText: `zz-taken ${stamp}` });
  await refusal.first().waitFor({ timeout: 5_000 }).catch(() => {});
  const box = await refusal.first().boundingBox().catch(() => null);
  const save = await saveButton.boundingBox();
  record(box !== null && box.y >= 0 && box.y + box.height <= 800, `a refused save says why where it can be seen (${box === null ? 'not drawn' : `${Math.round(box.y)} of 800`})`);
  record(box !== null && Math.abs(box.y + box.height / 2 - (save.y + save.height / 2)) < 60 && box.x + box.width <= save.x, 'beside Save');
  await page.screenshot({ path: shot('agent-save-refused.png') });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(400);
  const narrow = await refusal.first().boundingBox();
  record(narrow !== null && narrow.x >= 0 && narrow.x + narrow.width <= 390 && narrow.y + narrow.height <= 844, 'and on a phone');
  await page.screenshot({ path: shot('agent-save-refused-phone.png') });
} catch (cause) {
  record(false, `the check stopped: ${cause?.message ?? cause}`);
} finally {
  for (const id of agents) await graphql('mutation ($id: ID!) { deleteAgent(id: $id) }', { id }).catch(() => undefined);
  for (const id of providers) await graphql('mutation ($id: ID!) { deleteModelProvider(id: $id) }', { id }).catch(() => undefined);
  await finish(browser);
}
