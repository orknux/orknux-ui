/**
 * Send now: a message written while the agent works waits for its next step,
 * and Send now beside it stops the turn and sends it at once as a turn of its
 * own - with nothing the stopped turn did lost, the message said once, and an
 * answer to it. Ctrl+Enter in the composer does the same for what is typed.
 *
 * Against a model the server really calls, which says something, looks
 * something up and then thinks for half a minute (stop-midturn-stub.py): long
 * enough to queue a message and press Send now in. Started by hand:
 *
 *   python scripts/suite/stop-midturn-stub.py 8198
 *
 * and ORKNUX_STOP_MIDTURN_STUB set to its address as the server sees it.
 */
import { BASE, WORKSPACE, open, record, finish, shot } from './suite/harness.mjs';

const STUB = process.env.ORKNUX_STOP_MIDTURN_STUB ?? 'http://localhost:8198';
/** What the stub's agent says before its lookup, and what it answers once it has thought; see stop-midturn-stub.py. */
const REMARK = 'Let me look at the scratchpad before I answer.';
const ANSWER = 'Too late.';
const PREFIX = 'zzSendNow';
const stamp = Date.now();
const QUEUED = `Forget that, answer this instead ${stamp}`;
const TYPED = `And now this one ${stamp}`;
const LEFT = `Answer me even if I leave ${stamp}`;

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 1000 } });

/* ----------------------------------------------------------- the fixture */

async function sweep() {
  const found = await graphql(
    `query ($w: ID!) {
       modelProviders(workspaceId: $w) { id name }
       workspaceAgents(workspaceId: $w, page: 0, size: 200) { content { id name } }
       chatSessions(workspaceId: $w) { id title }
     }`,
    { w: WORKSPACE },
  );
  for (const old of found.chatSessions.filter((one) => (one.title ?? '').startsWith(PREFIX))) {
    await graphql('mutation($id: ID!) { deleteChat(id: $id) }', { id: old.id }).catch(() => undefined);
  }
  for (const old of found.workspaceAgents.content.filter((one) => one.name.startsWith(PREFIX))) {
    await graphql('mutation($id: ID!) { deleteAgent(id: $id) }', { id: old.id }).catch(() => undefined);
  }
  for (const old of found.modelProviders.filter((one) => one.name.startsWith(PREFIX))) {
    await graphql('mutation($id: ID!) { removeModelProvider(id: $id) }', { id: old.id }).catch(() => undefined);
  }
}

await sweep();

const provider = (
  await graphql('mutation ($input: CreateModelProviderInput!) { createModelProvider(input: $input) { id } }', {
    input: { workspaceId: WORKSPACE, name: `${PREFIX}Provider${stamp}`, endpoint: STUB, secret: 'sk-scratch' },
  })
).createModelProvider;
const model = (
  await graphql('mutation ($input: CreateModelInput!) { createModel(input: $input) { id } }', {
    input: { providerId: provider.id, name: `${PREFIX}Model${stamp}`, modelId: 'stub-stop', kind: 'CHAT' },
  })
).createModel;
const agent = (await graphql('mutation ($m: ID!) { createAgentForModel(modelId: $m) { id } }', { m: model.id }))
  .createAgentForModel;
const chat = (
  await graphql('mutation($input: StartChatInput!) { startChat(input: $input) { id } }', {
    input: { workspaceId: WORKSPACE, title: `${PREFIX} ${stamp}` },
  })
).startChat.id;
await graphql('mutation($id: ID!, $a: ID!) { chooseChatAgent(id: $id, agentId: $a) { id } }', { id: chat, a: agent.id });

/* --------------------------------------------------------------- driving */

const text = () => page.evaluate(() => document.body.innerText);
const stopOffered = () =>
  page.evaluate(() => [...document.querySelectorAll('form button')].some((one) => (one.textContent ?? '').trim() === 'Stop'));
const count = (haystack, needle) => haystack.split(needle).length - 1;

async function until(what, ms) {
  const stop = Date.now() + ms;
  while (Date.now() < stop) {
    if (await what().catch(() => false)) return true;
    await page.waitForTimeout(250);
  }
  return false;
}

/** The chat as the server holds it. */
async function history() {
  const { chatMessages } = await graphql('query($id: ID!) { chatMessages(id: $id) { role content } }', { id: chat });
  return chatMessages;
}

await page.goto(`${BASE}/chat/${chat}`, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('#chat-composer', { state: 'visible', timeout: 25_000 });
await page.waitForTimeout(500);
await page.fill('#chat-composer', 'Look it up and think hard about it');
await page.keyboard.press('Enter');

record(await until(async () => (await text()).includes(REMARK), 20_000), "the agent's remark before its lookup is drawn while it works");
// Into the thinking after the lookup.
await page.waitForTimeout(3_000);

// Enter while it works: the message waits for the agent's next step, as it always has.
await page.fill('#chat-composer', QUEUED);
await page.keyboard.press('Enter');
const waits = await until(
  () => page.evaluate((said) => [...document.querySelectorAll('[data-person-in-turn]')].some((line) => line.textContent.includes(said) && line.querySelector('[data-person-read="false"]') !== null), QUEUED),
  8_000,
);
record(waits, 'a message written while the agent works waits for its next step, as before');

const button = page.locator('[data-person-in-turn]', { hasText: QUEUED }).locator('[data-send-now]');
const offered = (await button.count()) === 1;
record(offered, 'the waiting message offers Send now beside it');
await page.screenshot({ path: shot('chat-send-now-offered.png') });

if (offered) {
  await button.click();
  // The turn stops, then the message's own turn begins: Stop goes and comes back.
  await until(async () => !(await stopOffered()), 15_000);
  /*
   * While the message's own turn runs, what the stopped turn did and the
   * message itself stay on screen: a read-back of the stopped turn landed over
   * the new turn and wiped both until a reload.
   */
  await until(stopOffered, 15_000);
  let kept = 0;
  let missing = '';
  for (let look = 0; look < 16; look++) {
    const now = await text();
    if (now.includes(REMARK) && now.includes(QUEUED)) kept += 1;
    else missing = now.includes(REMARK) ? 'the message' : 'the remark';
    await page.waitForTimeout(250);
  }
  record(kept === 16, `while the message's turn runs, the stopped turn's remark and the message stay drawn (${kept} of 16 looks${missing === '' ? '' : `, missing ${missing}`})`);
  const answered = await until(async () => count(await text(), ANSWER) >= 1, 75_000);
  await page.waitForTimeout(1_500);
  await page.screenshot({ path: shot('chat-send-now-answered.png') });
  const drawn = await text();
  record(answered, answered ? 'the message sent now is answered' : 'no answer came to the message sent now');
  record(drawn.includes(REMARK) && drawn.includes('scratchpad_list'), 'what the stopped turn did - its remark and its lookup - is still drawn');
  record(count(drawn, QUEUED) === 1, `the message is drawn once (${count(drawn, QUEUED)})`);
  record(drawn.indexOf(QUEUED) < drawn.lastIndexOf(ANSWER), 'and the answer is under it');
  record(!drawn.includes('Queued - the agent reads it'), 'and nothing is left marked as waiting');

  const held = await history();
  const asked = held.filter((one) => one.role === 'user' && one.content.includes(QUEUED)).length;
  const last = held[held.length - 1];
  record(asked === 1, `the server holds the message once (${asked}), not twice from a woken turn as well`);
  record(held.some((one) => one.role === 'assistant' && one.content.includes(REMARK)), "the server kept the stopped turn's remark");
  record(last?.role === 'assistant' && last.content.includes(ANSWER), `the chat ends with the answer to it (${last?.role}: ${String(last?.content).slice(0, 40)})`);

  // Ctrl+Enter, typed while a turn works, is the same thing from the keyboard.
  await page.fill('#chat-composer', 'Look again and think hard');
  await page.keyboard.press('Enter');
  await until(stopOffered, 15_000);
  await page.waitForTimeout(3_000);
  const before = count(await text(), ANSWER);
  await page.fill('#chat-composer', TYPED);
  await page.keyboard.press('Control+Enter');
  const keyAnswered = await until(async () => count(await text(), ANSWER) > before && (await text()).includes(TYPED), 75_000);
  await page.waitForTimeout(1_500);
  const after = await text();
  record(keyAnswered, 'Ctrl+Enter while it works sends what is typed now, and it is answered');
  record(count(after, TYPED) === 1 && !after.includes('Queued - the agent reads it'), 'drawn once, and not as waiting');
  const again = await history();
  record(again.filter((one) => one.role === 'user' && one.content.includes(TYPED)).length === 1, 'the server holds it once');
}

await page.reload({ waitUntil: 'domcontentloaded' });
await page.waitForSelector('#chat-composer', { state: 'visible', timeout: 25_000 });
await page.waitForTimeout(1_500);
const reloaded = await text();
record(reloaded.includes(REMARK) && count(reloaded, QUEUED) === 1, 'a reload draws the same: the stopped turn and the message, once');

// Send now, and the page gone at once: the message is answered all the same, by the server.
await page.fill('#chat-composer', 'Look once more and think hard');
await page.keyboard.press('Enter');
await until(stopOffered, 15_000);
await page.waitForTimeout(3_000);
await page.fill('#chat-composer', LEFT);
await page.keyboard.press('Enter');
const leaving = page.locator('[data-person-in-turn]', { hasText: LEFT }).locator('[data-send-now]');
await leaving.waitFor({ timeout: 10_000 }).catch(() => undefined);
await leaving.click().catch(() => undefined);
await page.goto('about:blank');
const kept = await (async () => {
  const stop = Date.now() + 75_000;
  while (Date.now() < stop) {
    const held = await history();
    const at = held.findIndex((one) => one.role === 'user' && one.content.includes(LEFT));
    if (at >= 0 && held.slice(at + 1).some((one) => one.role === 'assistant' && one.content.includes(ANSWER))) return true;
    await new Promise((done) => setTimeout(done, 1_000));
  }
  return false;
})();
record(kept, 'with the page gone the moment Send now was pressed, the server still holds the message and answers it');

await sweep();
await finish(browser);
