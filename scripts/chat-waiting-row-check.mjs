/**
 * A chat waiting for its answer draws one message, not two.
 *
 * The empty answer already drew a row of its own - the icon and the agent's
 * name - and "Waiting for …" was a second row under it, with the same icon,
 * so the page showed two messages from the agent before it had said anything.
 * The wait is now said inside the answer's row, under the name.
 *
 * The chat and the send are answered in the browser; the send is held open so
 * the wait can be read.
 *
 * And the answer's icon is who answers: a chat whose model is on Anthropic
 * draws Anthropic's badge in its avatar rather than the chip every agent had.
 * The chat's provider is answered in the browser too, and every agent is
 * given the robot node icon most agents carry: the provider's mark wins over
 * it, since that icon is what a workflow node starts with, not who answers.
 */
import { BASE, WORKSPACE, open, record, drawn, finish } from './suite/harness.mjs';

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 900 } });

const { chatSessions } = await graphql(`query ($w: ID!) { chatSessions(workspaceId: $w) { id title } }`, { w: WORKSPACE });
const chat = chatSessions[0];
if (chat === undefined) {
  record(false, 'the workspace has a chat to open; the seed builds one');
  await finish(browser);
}

const line = (role, content) => ({ role, content, actor: null, takes: [], thinking: null, thinkingMillis: null, at: new Date().toISOString(), attachments: [] });
let releaseSend = null;

await page.route('**/graphql', async (route) => {
  const body = route.request().postData() ?? '';
  if (body.includes('query ChatMessages(')) {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ data: { chatMessages: [line('user', 'When does the deploy run?'), line('assistant', 'Every weekday at nine.')] } }),
    });
    return;
  }
  // Who answers, said to be on Anthropic, with the robot node icon set - which used to be drawn instead.
  if (body.includes('query ChatSessions(') || body.includes('query ChatSession(') || body.includes('query WorkspaceAgents(')) {
    const response = await route.fetch();
    const json = await response.json();
    for (const one of json.data?.chatSessions ?? []) if (one.id === chat.id) Object.assign(one, { providerType: 'ANTHROPIC', answeredBy: null });
    if (json.data?.chatSession?.id === chat.id) Object.assign(json.data.chatSession, { providerType: 'ANTHROPIC', answeredBy: null });
    for (const one of json.data?.workspaceAgents?.content ?? []) one.icon = 'bot';
    await route.fulfill({ response, json });
    return;
  }
  await route.continue();
});
await page.route('**/api/chats/*/stream', async (route) => {
  await new Promise((resolve) => {
    releaseSend = resolve;
  });
  const frames = ['event: chunk', 'data: {"text":"Done."}', '', 'event: done', 'data: {"millis":1}', '', ''].join(String.fromCharCode(10));
  await route.fulfill({ status: 200, contentType: 'text/event-stream', body: frames }).catch(() => {});
});

await page.goto(`${BASE}/chat/${chat.id}`, { waitUntil: 'domcontentloaded' });
if (await drawn(page, 'the chat log')) {
  const box = page.locator('#chat-composer');
  await box.click();
  await box.fill('And on Fridays?');
  await box.press('Enter');
  const waiting = page.locator('[data-waiting]');
  await waiting.waitFor({ timeout: 5_000 }).catch(() => undefined);
  const seen = await page.evaluate(() => {
    const rows = [...document.querySelectorAll('[class*="assistantRow"]')];
    const after = rows.slice(rows.findIndex((row) => (row.textContent ?? '').includes('Every weekday at nine.')) + 1);
    return {
      waits: document.querySelectorAll('[data-waiting]').length,
      rowsAfter: after.length,
      icons: after.filter((row) => row.querySelector('[class*="assistantAvatar"] img, [class*="assistantAvatar"] [data-provider-logo]') !== null).length,
      named: after.some((row) => row.querySelector('[data-turn-header]') !== null && row.querySelector('[data-waiting]') !== null),
    };
  });
  record(seen.waits === 1, `the wait is said once (${seen.waits})`);
  record(seen.rowsAfter === 1 && seen.icons === 1, `one message waits for the answer, with one icon (${seen.rowsAfter} rows, ${seen.icons} icons)`);
  record(seen.named, 'the wait is under the answer’s own name');
  // The wait moves: a band sweeps across its words, so it reads as something happening.
  const moving = await waiting.first().evaluate((line) => {
    const style = getComputedStyle(line);
    return { animation: style.animationName, running: line.getAnimations().length };
  }).catch(() => null);
  record(moving !== null && moving.animation !== 'none' && moving.running > 0, `and its words are animated (${JSON.stringify(moving)})`);
  const marks = await page.evaluate(() =>
    [...document.querySelectorAll('[class*="assistantAvatar"][data-agent-avatar]')].map((one) => ({
      kind: one.getAttribute('data-agent-avatar'),
      anthropic: one.querySelector('[data-provider-logo="ANTHROPIC"]') !== null,
      round: getComputedStyle(one).borderRadius,
      size: Math.round(one.getBoundingClientRect().width),
    })),
  );
  record(
    marks.length > 0 && marks.every((one) => one.kind === 'provider' && one.anthropic && one.size === 32),
    `every answer of a chat on Anthropic draws Anthropic's badge in its 32px avatar, not the chip (${JSON.stringify(marks)})`,
  );
  releaseSend?.();
  await page.getByText('Done.').first().waitFor({ timeout: 5_000 }).catch(() => {});
  record((await waiting.count()) === 0, 'and goes once the answer begins');
}

await finish(browser);
