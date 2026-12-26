/**
 * Ctrl+Z takes back what was picked from a composer's menu, and what was typed before it (issue #157).
 *
 * A pick used to be written by setting the box's value from code, which empties the browser's undo
 * history. Asserted for a mention and a group mention in a channel, a command in a channel,
 * and a mention in an issue's description; and that redo puts a mention back. A thread's
 * own box is in group-chat-thread-mention-check.
 *
 * Makes its own channel and issue and deletes both. No model: nobody is asked.
 */
import { BASE, WORKSPACE, open, record, finish } from './suite/harness.mjs';

const stamp = Date.now();
const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 900 } });
const CHANNEL = '[data-testid="group-chat-input"]';

const value = (selector) => page.locator(selector).first().inputValue();
async function until(what, ms = 5_000) {
  const stop = Date.now() + ms;
  while (Date.now() < stop) {
    if (await what().catch(() => false)) return true;
    await page.waitForTimeout(100);
  }
  return false;
}
/** Presses undo until the box says `wanted`: typed one key at a time, a browser may keep each as a step. */
async function undoTo(selector, wanted, most = 40) {
  for (let step = 1; step <= most; step += 1) {
    await page.keyboard.press('Control+z');
    await page.waitForTimeout(80);
    if ((await value(selector)) === wanted) return step;
  }
  return 0;
}

let groupId;
let issueId;
try {
  groupId = (
    await graphql('mutation ($input: CreateGroupChatInput!) { createGroupChat(input: $input) { id } }', {
      input: { workspaceId: WORKSPACE, title: `zzUndo ${stamp}` },
    })
  ).createGroupChat.id;
  // Somebody to name: an agent of the workspace, in the channel and never asked, since nothing is sent.
  const agent = (await graphql('query ($w: ID!) { workspaceAgents(workspaceId: $w, page: 0, size: 1) { content { id name } } }', { w: WORKSPACE })).workspaceAgents.content[0];
  const held = (
    await graphql('mutation ($g: ID!, $a: ID!) { addGroupChatAgent(id: $g, agentId: $a, replies: MENTIONED) { members { agentId mention } } }', { g: groupId, a: agent.id })
  ).addGroupChatAgent;
  const mention = held.members.find((one) => one.agentId === agent.id).mention;

  await page.goto(`${BASE}/chat/group/${groupId}`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector(CHANNEL, { state: 'visible', timeout: 25_000 });
  await page.waitForTimeout(800);

  const typed = `hello @${mention.slice(0, 3)}`;
  await page.click(CHANNEL);
  await page.keyboard.type(typed);
  await page.waitForSelector('[data-testid="group-chat-mentions"]');
  await page.keyboard.press('Enter');
  record(await until(async () => (await value(CHANNEL)) === `hello @${mention} `), `a mention is picked ("${await value(CHANNEL)}")`);
  await page.keyboard.press('Control+z');
  record(await until(async () => (await value(CHANNEL)) === typed), `Ctrl+Z takes it back to what was typed ("${await value(CHANNEL)}")`);
  await page.keyboard.press('Control+Shift+z');
  record(await until(async () => (await value(CHANNEL)) === `hello @${mention} `), `redo puts it back ("${await value(CHANNEL)}")`);
  await page.keyboard.type('you there');
  record((await value(CHANNEL)) === `hello @${mention} you there`, `and typing goes on after it ("${await value(CHANNEL)}")`);
  record((await undoTo(CHANNEL, typed)) > 0, 'undone again past what was typed after it');
  record((await undoTo(CHANNEL, '')) > 0, 'and what was typed before it goes too');

  await page.keyboard.type('@al');
  await page.waitForSelector('[data-testid="group-chat-mentions"]');
  const everybody = page.locator('[data-testid="group-chat-mention"]', { hasText: '@all' }).first();
  await everybody.dispatchEvent('mousedown');
  await everybody.click().catch(() => undefined);
  record(await until(async () => (await value(CHANNEL)) === '@all '), `@all is picked with the mouse ("${await value(CHANNEL)}")`);
  await page.keyboard.press('Control+z');
  record(await until(async () => (await value(CHANNEL)) === '@al'), `and undone ("${await value(CHANNEL)}")`);
  await undoTo(CHANNEL, '');

  await page.keyboard.type('/sch');
  await page.waitForTimeout(300);
  await page.keyboard.press('Tab');
  const command = await value(CHANNEL);
  if (command.startsWith('/') && command.length > 4) {
    await page.keyboard.press('Control+z');
    record(await until(async () => (await value(CHANNEL)) === '/sch'), `a command picked is undone ("${command}" to "${await value(CHANNEL)}")`);
  } else {
    record(false, `no command was offered for /sch ("${command}")`);
  }

  issueId = (await graphql('mutation ($input: IssueInput!) { createIssue(input: $input) { id number } }', { input: { workspaceId: WORKSPACE, title: `zzUndo ${stamp}` } })).createIssue;
  await page.goto(`${BASE}/workspace/${WORKSPACE}/issues/${issueId.number}`, { waitUntil: 'domcontentloaded' });
  const box = 'textarea[aria-label="Add a comment"]';
  await page.waitForSelector(box, { state: 'visible', timeout: 25_000 });
  await page.waitForTimeout(800);
  await page.locator(box).first().click();
  // Somebody the server offers here: who is signed in may not be, where people come from a directory.
  const offered = (await graphql('query ($w: ID!) { issueAssignees(workspaceId: $w) { name } }', { w: WORKSPACE })).issueAssignees;
  const asked = `ask @${offered[0].name.split(/\s/)[0].slice(0, 3)}`;
  await page.keyboard.type(asked);
  // The list comes from the server, and Enter before it is there is a new line.
  await page.waitForSelector('[role="option"]', { timeout: 15_000 });
  await page.keyboard.press('Enter');
  const named = await value(box);
  await page.keyboard.press('Control+z');
  record(
    named !== asked && !named.includes('\n') && (await until(async () => (await value(box)) === asked)),
    `a mention in an issue is undone ("${named}" to "${await value(box)}")`,
  );
} catch (cause) {
  record(false, `check failed: ${cause?.message ?? cause}`);
} finally {
  if (groupId) await graphql('mutation ($id: ID!) { deleteGroupChat(id: $id) }', { id: groupId }).catch((e) => record(false, `cleanup: ${e.message}`));
  if (issueId) await graphql('mutation ($id: ID!) { deleteIssue(id: $id) }', { id: issueId.id }).catch((e) => record(false, `cleanup: ${e.message}`));
  await finish(browser);
}
