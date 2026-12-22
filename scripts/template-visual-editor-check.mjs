/**
 * A template edited in fields: the visual editor beside the JSON one, over the same template (alice #1219: "user
 * needs to have option to chose either this or ui editor").
 *
 * The template is made for the check: a workflow of a trigger, an agent and an action, a function with a type in its
 * code, and fields no editor draws. Edited in the visual editor and read back from the server: each edit is there, a
 * renamed agent is renamed where the workflow points at it, edited code is stored with the JavaScript it compiles
 * to, and everything not edited is as it was. Then the two editors show each other's changes.
 */
import { BASE, open, record, finish, shot } from './suite/harness.mjs';

const stamp = Date.now().toString(36);
const { browser, page, graphql } = await open({ viewport: { width: 1600, height: 1000 } });
const node = (key, kind, name, x, extra) => ({ key, kind, name, x, y: 100, enabled: true, retryJitter: true, mappings: [], ...extra });
const envelope = {
  formatVersion: 1, producedBy: 'Orknux 1.7.1', depth: 'DEEP', root: { kind: 'WORKFLOW', name: 'Order flow' },
  components: [
    { kind: 'FUNCTION', name: 'total', description: 'Adds up', language: 'TYPESCRIPT', returnType: 'NUMBER', params: [{ name: 'n', type: 'NUMBER', objectRef: null }],
      typescript: 'export default function total(n: number) {\n  return n;\n}\n', source: 'export default function total(n) {\n    return n;\n}\n', variableRefs: [], imports: [], libraries: [] },
    { kind: 'ACTION', name: 'Count it', type: 'FUNCTION', subtype: 'CALL_FUNCTION', functionRef: 'total', mappings: [{ argument: 'n', expression: 'trigger.n' }], icon: 'zap' },
    { kind: 'TRIGGER', name: 'Every morning', type: 'SCHEDULE', cron: '0 7 * * *', timezone: 'Europe/Warsaw', authType: 'NONE', payload: null, showWorking: false },
    { kind: 'AGENT', name: 'Clerk', type: 'LLM', description: 'Reads orders', systemPrompt: 'You read orders.', enabled: true, orknuxAccess: true, toolRefs: ['current_time'], agentRefs: ['Helper'], maxRounds: 12, chattiness: 'MEDIUM', initiative: 'DEFAULT' },
    { kind: 'AGENT', name: 'Helper', type: 'LLM', description: null, systemPrompt: 'You help.', enabled: true, agentRefs: ['Clerk'], chattiness: 'MEDIUM', initiative: 'DEFAULT' },
    { kind: 'WORKFLOW', name: 'Order flow', description: 'Takes an order in', nodes: [
      node('start', 'TRIGGER', 'Morning', 100, { triggerRef: 'Every morning' }),
      node('read', 'AGENT', 'Read it', 350, { agentRef: 'Clerk', mappings: [{ name: 'prompt', expression: 'trigger.text', mode: 'REFERENCE' }] }),
      node('count', 'ACTION', 'Count', 600, { actionRef: 'Count it' }),
    ], edges: [{ source: 'start', target: 'read', branch: null, option: null }, { source: 'read', target: 'count', branch: null, option: null }] },
  ],
  requires: { variables: [] },
};
let made = null;
const stored = async () => JSON.parse((await graphql('query($id: ID!) { componentTemplateEnvelope(id: $id) }', { id: made.id })).componentTemplateEnvelope);
const part = (held, kind, name) => held.components.find((one) => one.kind === kind && one.name === name);
const save = async () => {
  await page.getByRole('button', { name: 'Save Changes' }).click();
  await page.waitForFunction(() => [...document.querySelectorAll('[data-testid="save-bar"] button')].at(-1)?.disabled === true
    || document.querySelector('[data-testid="save-bar-refusal"]') !== null, null, { timeout: 30_000 }).catch(() => {});
  await page.waitForTimeout(300);
};
const pick = (name) => page.locator('[data-template-part]').filter({ has: page.getByText(name, { exact: true }) }).first().click();
const fits = async (what) => {
  const wide = await page.evaluate(() => {
    const editor = document.querySelector('[data-testid="template-editor"]').getBoundingClientRect();
    return { page: document.documentElement.scrollWidth - window.innerWidth,
      out: [...document.querySelectorAll('[data-testid="template-editor"] input, [data-testid="template-editor"] textarea, [data-testid="template-editor"] svg')]
        .filter((one) => { const box = one.getBoundingClientRect(); return box.width > 0 && (box.right > editor.right + 1 || box.left < editor.left - 1); }).length };
  });
  record(wide.page <= 0 && wide.out === 0, `${what}: nothing runs out of the editor (${JSON.stringify(wide)})`);
};

try {
  made = (await graphql('mutation ($i: ComponentTemplateInput!) { createComponentTemplate(input: $i) { id } }',
    { i: { name: `zz-visual-${stamp}`, description: null, envelope: JSON.stringify(envelope) } })).createComponentTemplate;
  const before = await stored();
  await page.goto(`${BASE}/admin/templates/${made.id}`, { waitUntil: 'domcontentloaded' });
  await page.getByTestId('template-edit').click();
  await page.getByTestId('template-visual').waitFor({ timeout: 15_000 });
  record((await page.locator('[data-template-mode]').allInnerTexts()).join('|') === 'Visual|JSON', 'two editors are offered, Visual and JSON');
  record(await page.getByRole('button', { name: 'Save Changes' }).isDisabled(), 'opening it changes nothing to save');
  const listed = await page.locator('[data-template-part]').allInnerTexts();
  record(listed.length === 6 && listed[0].includes('Order flow'), `every part is listed, the workflow first (${listed.map((one) => one.replace(/\s+/g, ' ')).join(', ')})`);
  record(await page.locator('[data-template-step]').count() === 3, 'and the workflow is drawn with its three steps');
  await fits('1600');
  await page.screenshot({ path: shot('template-visual-workflow.png') });

  // A step, pressed on the drawing.
  await page.locator('[data-template-step="read"]').click();
  await page.locator('#template-step-field-name').fill('Read the order');
  await page.locator('#template-step-mapping-0').fill('trigger.body');

  // An agent: its prompt, and its name through another agent's name on the way.
  await pick('Clerk');
  await page.locator('[data-template-field="systemPrompt"]').fill('You read orders carefully.');
  await page.screenshot({ path: shot('template-visual-agent.png') });
  const name = page.getByTestId('template-part-name');
  await name.fill('Helper');
  record(await page.locator('[data-testid="template-part"] [role="alert"]').isVisible() && await page.getByRole('button', { name: 'Save Changes' }).isDisabled(), 'a name another agent has is refused, and nothing can be saved on it');
  await name.pressSequentially(' two');
  await page.waitForTimeout(200);
  record(await page.locator('[data-testid="template-part"] [role="alert"]').count() === 0, 'and typed on into a free one it is taken');

  // A field emptied stays there to be filled in again.
  await page.locator('[data-template-field="maxRounds"]').fill('');
  record(await page.locator('[data-template-field="maxRounds"]').count() === 1, 'a field emptied stays');
  await page.locator('[data-template-field="maxRounds"]').fill('20');

  // The function's code, with a type only TypeScript has.
  await pick('total');
  const code = page.getByTestId('template-part-code');
  await code.locator('.view-lines').click();
  // One line of it, as a person would: brackets typed into the editor close themselves.
  await page.keyboard.press('Control+Home');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Home');
  await page.keyboard.press('Shift+End');
  await page.keyboard.insertText('const twice: number = n * 2; return twice;');
  await page.waitForTimeout(400);
  await page.screenshot({ path: shot('template-visual-code.png') });
  await save();
  record(await page.getByTestId('save-bar-refusal').count() === 0, `the edits are saved (${await page.getByTestId('save-bar-refusal').innerText({ timeout: 500 }).catch(() => 'not refused')})`);
  const held = await stored();
  const flow = part(held, 'WORKFLOW', 'Order flow');
  const step = flow.nodes.find((one) => one.key === 'read');
  record(step.name === 'Read the order' && step.mappings[0].expression === 'trigger.body', `the step's edits are stored (${step.name}, ${step.mappings[0].expression})`);
  const clerk = part(held, 'AGENT', 'Helper two');
  record(clerk?.systemPrompt === 'You read orders carefully.' && clerk?.maxRounds === 20, 'so are the agent\'s');
  record(step.agentRef === 'Helper two' && part(held, 'AGENT', 'Helper').agentRefs[0] === 'Helper two' && clerk?.agentRefs[0] === 'Helper',
    `the renamed agent is renamed where it is pointed at, and the other keeps its own (${step.agentRef}, ${part(held, 'AGENT', 'Helper')?.agentRefs}, ${clerk?.agentRefs})`);
  const total = part(held, 'FUNCTION', 'total');
  record(total.typescript.includes('twice: number') && total.source.includes('twice = n * 2') && !total.source.includes(': number'), `edited code is stored with what it compiles to (${JSON.stringify(total.source)})`);

  // What was not edited: the same, once the edits are taken back out.
  const undone = structuredClone(held);
  part(undone, 'WORKFLOW', 'Order flow').nodes.find((one) => one.key === 'read').agentRef = 'Clerk';
  Object.assign(part(undone, 'WORKFLOW', 'Order flow').nodes.find((one) => one.key === 'read'), { name: 'Read it', mappings: before.components.at(-1).nodes[1].mappings });
  part(undone, 'AGENT', 'Helper').agentRefs = ['Clerk'];
  Object.assign(part(undone, 'AGENT', 'Helper two'), { name: 'Clerk', systemPrompt: 'You read orders.', maxRounds: 12 });
  Object.assign(part(undone, 'FUNCTION', 'total'), { typescript: before.components[0].typescript, source: before.components[0].source });
  record(JSON.stringify(undone) === JSON.stringify(before), 'and everything else is exactly as it was');

  // Code that does not compile is refused, in the bar, in view.
  await page.locator('[data-testid="template-part-code"] .view-lines').click();
  await page.keyboard.press('Control+End');
  await page.keyboard.insertText('\nconst = ;');
  await page.waitForTimeout(300);
  await save();
  const refusal = page.getByTestId('save-bar-refusal');
  record(await refusal.isVisible().catch(() => false) && (await refusal.innerText()).includes('total'), `code that does not compile is refused by name beside Save (${await refusal.innerText().catch(() => 'nothing')})`);
  record(!JSON.stringify(await stored()).includes('const = ;'), 'and nothing is stored');

  // Each editor shows what the other did.
  await page.getByTestId('save-bar-discard').click();
  await page.getByTestId('template-edit').click();
  await page.getByTestId('template-visual').waitFor({ timeout: 15_000 });
  await page.locator('[data-template-field="description"]').first().fill('Said in the fields');
  await page.locator('[data-template-mode="json"]').click();
  await page.locator('[data-testid="template-editor"] .view-lines').click();
  await page.keyboard.press('Control+a');
  const next = structuredClone(await stored());
  part(next, 'WORKFLOW', 'Order flow').description = 'Said in the JSON';
  const text = await page.evaluate(() => document.querySelector('[data-testid="template-editor"]').innerText);
  record(text.includes('{'), 'the JSON editor opens on the file');
  await page.keyboard.press('Delete');
  await page.keyboard.insertText(JSON.stringify(next));
  await page.waitForTimeout(500);
  await page.locator('[data-template-mode="visual"]').click();
  await page.getByTestId('template-visual').waitFor({ timeout: 10_000 });
  const said = await page.locator('[data-template-field="description"]').first().inputValue();
  record(said === 'Said in the JSON', `what is written as JSON is in the fields (${said})`);
  await page.locator('[data-template-field="description"]').first().fill('Said in the fields');
  await page.locator('[data-template-mode="json"]').click();
  await page.waitForTimeout(500);
  await save();
  record(part(await stored(), 'WORKFLOW', 'Order flow').description === 'Said in the fields', 'and what is written in the fields is saved from the JSON editor');

  await page.locator('[data-template-mode="visual"]').click();
  for (const [width, height] of [[1280, 800], [390, 844]]) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(500);
    await fits(String(width));
    await page.getByTestId('template-visual').scrollIntoViewIfNeeded();
    await page.screenshot({ path: shot(`template-visual-${width}.png`), fullPage: true });
  }
} catch (cause) {
  record(false, `the check stopped: ${cause?.message ?? cause}`);
} finally {
  if (made !== null) await graphql('mutation($id: ID!) { deleteComponentTemplate(id: $id) }', { id: made.id }).catch(() => undefined);
  await finish(browser);
}
