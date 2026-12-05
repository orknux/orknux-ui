/**
 * A picture pasted while the agent works reaches it.
 *
 * The composer queued it and the server refused it - "There is nothing to
 * send" - because a message written mid-turn carried its text and nothing
 * else, and a picture alone has no text. The bubble stayed empty and the agent
 * never had the picture.
 *
 * So this attaches a picture while the stand-in model is still thinking and
 * sends it: no refusal, the request carries the file, and once the turn is
 * stopped the picture is drawn under the person's message.
 *
 * Needs the stub, as chat-stop-keeps-check does:
 *
 *   python scripts/suite/stop-midturn-stub.py 8198
 *
 * with ORKNUX_STOP_MIDTURN_STUB set to it as the server reaches it.
 */
import { BASE, WORKSPACE, open, record, finish, shot } from './suite/harness.mjs';

const STUB = process.env.ORKNUX_STOP_MIDTURN_STUB ?? 'http://localhost:8198';
const PREFIX = 'zzMidTurnPicture';
const stamp = Date.now();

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

const stopOffered = () =>
  page.evaluate(() => [...document.querySelectorAll('form button')].some((one) => (one.textContent ?? '').trim() === 'Stop'));

async function until(what, ms) {
  const stop = Date.now() + ms;
  while (Date.now() < stop) {
    if (await what().catch(() => false)) return true;
    await page.waitForTimeout(200);
  }
  return false;
}

const posted = [];
page.on('request', (request) => {
  if (request.url().endsWith('/graphql') && (request.postData() ?? '').includes('postChatMessageDuringTurn')) posted.push(request.postData());
});

await page.goto(`${BASE}/chat/${chat}`, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('#chat-composer', { state: 'visible', timeout: 25_000 });
await page.waitForTimeout(500);
await page.fill('#chat-composer', 'Look it up and think hard about it');
await page.keyboard.press('Enter');
record(await until(stopOffered, 20_000), 'the agent is working');
await page.waitForTimeout(3_000);

// A small PNG, as a screenshot pasted from the clipboard arrives.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
await page.locator('input[type="file"]').first().setInputFiles({ name: 'image.png', mimeType: 'image/png', buffer: PNG });
await until(() => page.evaluate(() => document.body.innerText.includes('image.png')), 10_000);
await page.locator('#chat-composer').focus();
await page.keyboard.press('Enter');
await page.waitForTimeout(2_000);

const refused = await page.evaluate(() => document.body.innerText.includes('There is nothing to send'));
record(!refused, 'a picture sent while the agent works is not refused as nothing');
record(posted.some((body) => body.includes('attachmentIds')), `and the message carries the picture (${posted.length} sent)`);
const bubble = await page.evaluate(() => document.body.innerText.includes('image.png'));
record(bubble, 'and what was sent is named where it was said, not an empty bubble');
await page.screenshot({ path: shot('chat-midturn-picture.png') });

await page.click('form button:text-is("Stop")');
await until(async () => !(await stopOffered()), 15_000);
await page.reload({ waitUntil: 'domcontentloaded' });
await page.waitForSelector('#chat-composer', { state: 'visible', timeout: 25_000 });
await page.waitForTimeout(1_500);
const held = await graphql('query($id: ID!) { chatMessages(id: $id) { role attachments { filename } } }', { id: chat });
record(held.chatMessages.some((one) => one.role === 'user' && (one.attachments ?? []).some((file) => file.filename === 'image.png')),
  `the picture is kept under the person's message (${JSON.stringify(held.chatMessages.map((one) => [one.role, (one.attachments ?? []).length]))})`);

await sweep();
await finish(browser);
