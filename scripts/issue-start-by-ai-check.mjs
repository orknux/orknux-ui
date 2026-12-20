/**
 * "Start by AI" on an issue, and the link it leaves behind.
 *
 * Issue #230. What it walks is the whole of the feature as a person meets it:
 * an issue assigned to an agent offers the control, an issue assigned to
 * nobody does not, pressing it moves the issue to In progress, and what stands
 * in the button's place afterwards is a link that leads to the task - which is
 * followed, because a link that goes nowhere is the failure this exists to
 * catch.
 *
 * **No model that answers is needed, for the reason `task-check` gives.** The
 * prompt is written into the task's log before the model is asked, so the task
 * page has something to show whether or not anything ever replies. The model
 * this makes is pointed at `.invalid`, which by definition cannot resolve, so
 * nothing here touches a network.
 *
 * It builds its own agent, model and issue and takes all three away again: a
 * seeded installation has no model, and a check that borrows whichever agent
 * happens to be there says a different thing on every machine.
 */
import { BASE, WORKSPACE, open, check, shot, finish } from './suite/harness.mjs';

const stamp = Date.now();
const PROVIDER = `zzScratchAIProvider${stamp}`;
const MODEL = `zzScratchAIModel${stamp}`;
const AGENT = `zzScratchAIAgent${stamp}`;
const TITLE = `zz Scratch AI issue ${stamp}`;
const DESCRIPTION = `The replies arrive twice ${stamp}.`;

const { browser, context, page } = await open({ viewport: { width: 1440, height: 900 } });

/** The API this app talks: one endpoint, queries by name. */
async function gql(query, variables = {}) {
  const response = await context.request.post(`${BASE}/graphql`, { data: { query, variables } });
  const body = await response.json();
  if (body.errors !== undefined) throw new Error(JSON.stringify(body.errors));
  return body.data;
}

/*
 * Anything an earlier run left behind. Swept at the start rather than guarded
 * at the end, because a `finally` cannot clean up after the suite's own timeout.
 */
const before = await gql(
  `query($workspaceId: ID!) {
     workspaceIssues(workspaceId: $workspaceId, search: "zz Scratch AI issue", size: 100) {
       content { id }
     }
     workspaceTasks(workspaceId: $workspaceId, page: 0, size: 200) { content { id title status } }
     workspaceAgents(workspaceId: $workspaceId, size: 200) { content { id name } }
     modelProviders(workspaceId: $workspaceId) { id name }
   }`,
  { workspaceId: WORKSPACE },
);
for (const old of before.workspaceTasks.content.filter((row) => row.title.includes('zz Scratch AI issue'))) {
  if (!['DONE', 'FAILED', 'STOPPED'].includes(old.status)) {
    await gql(`mutation($id: ID!) { stopTask(id: $id) { id } }`, { id: old.id }).catch(() => undefined);
  }
  await gql(`mutation($id: ID!) { deleteTask(id: $id) }`, { id: old.id }).catch(() => undefined);
}
for (const old of before.workspaceIssues.content) {
  await gql(`mutation($id: ID!) { deleteIssue(id: $id) }`, { id: old.id }).catch(() => undefined);
}
for (const old of before.workspaceAgents.content.filter((row) => row.name.startsWith('zzScratchAIAgent'))) {
  await gql(`mutation($id: ID!) { deleteAgent(id: $id) }`, { id: old.id }).catch(() => undefined);
}
for (const old of before.modelProviders.filter((row) => row.name.startsWith('zzScratchAIProvider'))) {
  await gql(`mutation($id: ID!) { removeModelProvider(id: $id) }`, { id: old.id }).catch(() => undefined);
}

// --- an agent to hand the issue to -----------------------------------------

const provider = (
  await gql(`mutation($input: CreateModelProviderInput!) { createModelProvider(input: $input) { id } }`, {
    input: {
      workspaceId: WORKSPACE,
      name: PROVIDER,
      endpoint: 'http://nowhere.invalid',
      secret: 'sk-scratch',
    },
  })
).createModelProvider;
const model = (
  await gql(`mutation($input: CreateModelInput!) { createModel(input: $input) { id } }`, {
    input: { providerId: provider.id, name: MODEL, modelId: 'scratch', kind: 'CHAT' },
  })
).createModel;
const agent = (
  await gql(`mutation($input: CreateAgentInput!) { createAgent(input: $input) { id } }`, {
    input: { workspaceId: WORKSPACE, name: AGENT, type: 'LLM' },
  })
).createAgent;
await gql(`mutation($id: ID!, $input: UpdateAgentInput!) { updateAgent(id: $id, input: $input) { id } }`, {
  id: agent.id,
  input: { name: AGENT, modelId: model.id },
});
console.log(`made ${AGENT} (#${agent.id}) with a model that cannot answer`);

// --- two issues: one nobody has, one the agent has ---------------------------

const unassigned = (
  await gql(`mutation($input: IssueInput!) { createIssue(input: $input) { id number } }`, {
    input: { workspaceId: WORKSPACE, title: `${TITLE} (nobody)`, description: DESCRIPTION },
  })
).createIssue;
const assigned = (
  await gql(`mutation($input: IssueInput!) { createIssue(input: $input) { id number } }`, {
    input: {
      workspaceId: WORKSPACE,
      title: TITLE,
      description: DESCRIPTION,
      assigneeKind: 'AGENT',
      assigneeId: agent.id,
    },
  })
).createIssue;
console.log(`filed #${assigned.number} to the agent and #${unassigned.number} to nobody`);

// --- it appears where it should, and only there ------------------------------

await page.goto(`${BASE}/workspace/${WORKSPACE}/issues/${unassigned.number}`, {
  waitUntil: 'domcontentloaded',
});
await page.waitForSelector('input[aria-label="Title"]', { timeout: 20_000 });
check(
  (await page.locator('[data-testid="issue-ai"]').count()) === 0,
  'an issue nobody has is not offered Start by AI',
  'Start by AI was offered on an issue with no assignee',
);

/*
 * Picking an agent is enough: the button follows the picker, and pressing it
 * saves the pick before the agent is set to work.
 */
await page.locator('button[aria-haspopup="listbox"]', { hasText: 'No one' }).first().click();
await page.getByLabel('Search for someone to assign').fill(AGENT);
await page.locator('[role="option"]', { hasText: AGENT }).first().click();
const unsavedStart = page.locator('[data-testid="issue-start-ai"]');
await unsavedStart.waitFor({ timeout: 10_000 }).catch(() => {});
check(
  (await unsavedStart.count()) === 1,
  'an agent picked and not yet saved offers Start by AI',
  'Start by AI waited for the pick to be saved',
);
await unsavedStart.click();
await page.locator('[data-testid="issue-task-link"]').first().waitFor({ timeout: 30_000 });
const savedPick = await gql(
  `query($w: ID!, $n: Int!) { workspaceIssue(workspaceId: $w, number: $n) { assignee { kind id } } }`,
  { w: WORKSPACE, n: unassigned.number },
);
check(
  savedPick.workspaceIssue.assignee?.kind === 'AGENT' && savedPick.workspaceIssue.assignee?.id === agent.id,
  'pressing it saved the pick first',
  `the issue was left assigned to ${JSON.stringify(savedPick.workspaceIssue.assignee)}`,
);

await page.goto(`${BASE}/workspace/${WORKSPACE}/issues/${assigned.number}`, {
  waitUntil: 'domcontentloaded',
});
const start = page.locator('[data-testid="issue-start-ai"]');
await start.waitFor({ timeout: 20_000 });
check(
  await start.isEnabled(),
  'an issue assigned to an agent offers Start by AI',
  'Start by AI was not offered on an agent-assigned issue',
);

// --- pressing it ------------------------------------------------------------

await start.click();
const link = page.locator('[data-testid="issue-task-link"]').first();
await link.waitFor({ timeout: 30_000 });
const said = (await link.innerText()).trim();
check(
  said.length > 0,
  `pressing it leaves a link where the button was: "${said}"`,
  'pressing it left no link to the task',
);

// The announcement is in the thread at once, without a reload: the page read the issue again.
const shownAtOnce = await page.locator('article[id^="comment-"]', { hasText: 'Started by AI' }).first()
  .waitFor({ timeout: 10_000 }).then(() => true, () => false);
check(
  shownAtOnce,
  'the "Started by AI" comment shows in the thread right after the press, with no reload',
  'the "Started by AI" comment was not in the thread until the page was reloaded',
);

const side = await page.locator('[data-testid="issue-ai"]').locator('xpath=..').innerText();
check(
  side.includes('In progress'),
  'the issue reads as In progress once the agent has been set on it',
  `the issue still read: ${side.replace(/\s+/g, ' ').slice(0, 120)}`,
);

/*
 * The button is gone while something is going: two people looking at the same
 * stalled issue must not put two agents on it.
 *
 * Asked only while the task really is going. The agent here is given a model
 * that cannot answer, so the task fails - and on a machine quick enough it has
 * already failed by the time this line runs, which is when the button is
 * *supposed* to be back: a task that ended leaves the issue where it is, and
 * starting another is the reader's to do. So the link says which of the two
 * happened and the assertion follows it, rather than reading a correct page as
 * a failure because the run was fast.
 *
 * Both read in one pass, which is the whole point of doing it that way. Asking
 * the link and then asking the button is two moments, and the task can end in
 * between: the link says "Working on it", the task fails, the button correctly
 * comes back, and the assertion chosen at the first moment is applied to the
 * second. That is a check failing on a page that was right both times, and it
 * is what the v0.9.5 run hit.
 */
const going = await page.evaluate(() => ({
  said: document.querySelector('[data-testid="issue-task-link"]')?.textContent?.trim() ?? '',
  buttons: document.querySelectorAll('[data-testid="issue-start-ai"]').length,
}));

if (going.said.startsWith('Working on it')) {
  check(
    going.buttons === 0,
    'the button is not offered a second time while a task is going',
    'Start by AI was still offered while a task was already working on the issue',
  );
} else {
  check(
    going.buttons === 1,
    `the task ended before this line, and the button is back for another go ("${going.said}")`,
    `the task ended ("${going.said}") and Start by AI did not come back`,
  );
}

await page.screenshot({ path: shot('issue-start-by-ai-check.png'), fullPage: true });

// --- the agent's announcement in the thread ----------------------------------

/*
 * What the agent says in the thread when it is set to work. Three things the
 * screen once got wrong: the agent was drawn as two letters of its name rather
 * than as the provider it is on; who pressed the button was plain text where
 * an `@name` is drawn as a mention everywhere else; and "follow it" has to be
 * a link to the task, the same task the side panel offers. Read off a reload,
 * so it is what the server wrote and not what the press left in memory.
 */
await page.reload({ waitUntil: 'domcontentloaded' });
const announcement = page.locator('article[id^="comment-"]', { hasText: 'Started by AI' }).first();
await announcement.waitFor({ timeout: 20_000 });
// The mention marks and the faces arrive with the workspace's people, a moment after the thread.
await announcement.locator('[data-mention]').first().waitFor({ timeout: 10_000 }).catch(() => {});
await page.locator('[data-testid="issue-task-link"]').first().waitFor({ timeout: 20_000 });
const told = await announcement.evaluate((article) => {
  const face = article.querySelector('[data-testid="issue-comment-face"]');
  const follow = [...article.querySelectorAll('a')].find((one) => one.textContent?.trim() === 'follow it');
  return {
    face: face?.getAttribute('data-agent-avatar') ?? null,
    faceText: face?.textContent?.trim() ?? '',
    mentions: [...article.querySelectorAll('[data-mention]')].map((one) => one.textContent?.trim() ?? ''),
    href: follow?.getAttribute('href') ?? null,
  };
});
check(
  // A provider with no drawn mark (llama.cpp) shows its initials badge - still the provider's face, not a person's.
  told.face === 'provider',
  "the agent's comment is drawn with its provider's mark, not initials",
  `the agent's comment face was ${told.face === null ? `initials "${told.faceText}"` : told.face}`,
);
check(
  told.mentions.length > 0 && told.mentions.every((one) => one.startsWith('@')),
  `who pressed the button is drawn as a mention: ${told.mentions.join(', ')}`,
  'the announcement named who pressed the button as plain text, with no mention drawn',
);
const sidePanelTask = await page.locator('[data-testid="issue-task-link"]').first().getAttribute('href');
check(
  told.href !== null && /^https?:\/\/[^/]+\/workspace\/\d+\/tasks\/\d+$/.test(told.href),
  `"follow it" is an absolute link to the task: ${told.href}`,
  `"follow it" linked to ${told.href ?? 'nothing'}`,
);
check(
  told.href !== null && sidePanelTask !== null && told.href.endsWith(sidePanelTask),
  'the comment and the side panel link the same task',
  `the comment linked ${told.href} and the side panel ${sidePanelTask}`,
);

// --- a mention while it is typed --------------------------------------------

/*
 * The comment box offers people and agents after an @, and tints a name it
 * knows while it is being written, as a channel's composer does. The tint is
 * a layer under the textarea, so what is asserted is where it is drawn: on
 * the box, on the line the name is on, as wide as a name - a layer whose
 * metrics drifted from the box's would put it somewhere else.
 */
const composer = page.getByLabel('Add a comment');
await composer.click();
await composer.pressSequentially(`@${AGENT.slice(0, 12)}`);
const offered = page.locator('[role="listbox"][aria-label="Mention someone"] [role="option"]', { hasText: AGENT });
await offered.first().waitFor({ timeout: 10_000 }).catch(() => {});
check(
  (await offered.count()) > 0,
  'typing @ in the comment box offers the agent by name',
  'the comment box offered no agent after @',
);
await composer.fill(`@${AGENT} hi`);
const tint = page.locator('[data-testid="markdown-editor-marks"] [data-editor-mention]').first();
await tint.waitFor({ state: 'attached', timeout: 10_000 }).catch(() => {});
const drawn = await page.evaluate(() => {
  const box = document.querySelector('textarea[aria-label="Add a comment"]');
  const mark = box?.parentElement?.querySelector('[data-editor-mention]');
  if (!box || !mark) return null;
  const outer = box.getBoundingClientRect();
  const at = mark.getBoundingClientRect();
  return {
    text: mark.textContent,
    width: at.width,
    height: at.height,
    inside: at.left >= outer.left - 1 && at.right <= outer.right + 1 && at.top >= outer.top - 1 && at.bottom <= outer.bottom + 1,
    firstLine: at.top - outer.top < 40,
  };
});
check(
  drawn !== null && drawn.text === `@${AGENT}` && drawn.width > 20 && drawn.height > 8 && drawn.inside && drawn.firstLine,
  `the mention is tinted where the box draws it, while typing (${JSON.stringify(drawn)})`,
  `the typed mention was not tinted on the box: ${JSON.stringify(drawn)}`,
);
await composer.fill('');

// --- and the link goes where it says ----------------------------------------

await link.click();
await page.waitForURL(/\/tasks\/\d+$/, { timeout: 20_000 });
const taskId = page.url().split('/').pop();
await page.waitForSelector('[data-testid="task-log"]', { timeout: 20_000 });

const heading = await page.locator('h1').innerText();
check(
  heading.includes(TITLE),
  'the task is named after the issue it came from',
  `the task page was called "${heading}"`,
);

// What the agent was handed is the issue, and the page shows it.
const prompt = await page.locator('body').innerText();
check(
  prompt.includes(`Issue #${assigned.number}: ${TITLE}`) && prompt.includes(DESCRIPTION),
  'the prompt is the issue: its number, its title and what it says',
  'the task prompt did not carry the issue',
);

const carried = await gql(`query($id: ID!) { task(id: $id) { issueId agentId } }`, { id: taskId });
check(
  carried.task.issueId === assigned.id && carried.task.agentId === agent.id,
  'the task carries the issue and the agent it was assigned to',
  `the task carried issue ${carried.task.issueId} and agent ${carried.task.agentId}`,
);

// --- put it back the way it was ---------------------------------------------

await gql(`mutation($id: ID!) { stopTask(id: $id) { id } }`, { id: taskId }).catch(() => undefined);
await gql(`mutation($id: ID!) { deleteTask(id: $id) }`, { id: taskId }).catch(() => undefined);
await gql(`mutation($id: ID!) { deleteIssue(id: $id) }`, { id: assigned.id }).catch(() => undefined);
await gql(`mutation($id: ID!) { deleteIssue(id: $id) }`, { id: unassigned.id }).catch(() => undefined);
await gql(`mutation($id: ID!) { deleteAgent(id: $id) }`, { id: agent.id }).catch(() => undefined);
await gql(`mutation($id: ID!) { removeModelProvider(id: $id) }`, { id: provider.id }).catch(() => undefined);

await finish(browser);
