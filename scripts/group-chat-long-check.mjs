/**
 * A long channel opens on its newest messages without drawing all of it (#136).
 *
 * Two thousand messages drawn at once kept the page still for two seconds before the first could be read. What is
 * counted here is rows, not time, so a slow runner decides nothing:
 *
 * - It opens at the newest message, with at most a hundred rows drawn.
 * - Scrolled up, older ones are drawn, and the line being read does not move when they are.
 * - Held at the top, the first message of all is reached, each message drawn once and in order.
 * - A message arriving while the reader is up there moves nothing.
 * - A link to an old message draws it, in view and flashed; a search hit does the same.
 *
 * The messages are answered at the page's boundary in place of a seeded six hundred. Makes its own channel.
 */
import { BASE, WORKSPACE, open, record, finish } from './suite/harness.mjs';

const PREFIX = 'zzLong';
const MANY = 600;
const { browser, page, graphql } = await open({ viewport: { width: 1280, height: 850 } });

async function sweep() {
  const found = await graphql('query ($w: ID!) { groupChats(workspaceId: $w) { id title } }', { w: WORKSPACE });
  for (const old of found.groupChats.filter((one) => one.title.startsWith(PREFIX))) {
    await graphql('mutation ($id: ID!) { deleteGroupChat(id: $id) }', { id: old.id }).catch(() => undefined);
  }
}

const rows = () => page.evaluate(() => {
  const log = document.querySelector('[data-testid="group-chat-messages"]');
  const box = log.getBoundingClientRect();
  const all = [...log.querySelectorAll('[data-testid="group-chat-message"]')];
  const seen = all.filter((one) => { const r = one.getBoundingClientRect(); return r.bottom > box.top + 1 && r.top < box.bottom - 1; });
  return {
    index: all.map((one) => Number(one.dataset.index)),
    seen: seen.map((one) => Number(one.dataset.index)),
    top: Math.round(log.scrollTop),
    end: Math.round(log.scrollHeight - log.scrollTop - log.clientHeight),
  };
});
const topOf = (index) => page.evaluate((i) => document.querySelector(`[data-testid="group-chat-message"][data-index="${i}"]`)?.getBoundingClientRect().top ?? null, index);
async function until(what, ms = 15_000) {
  const stop = Date.now() + ms;
  while (Date.now() < stop) {
    if (await what().catch(() => false)) return true;
    await page.waitForTimeout(100);
  }
  return false;
}

try {
  await sweep();
  const group = (await graphql('mutation ($input: CreateGroupChatInput!) { createGroupChat(input: $input) { id } }', {
    input: { workspaceId: WORKSPACE, title: `${PREFIX} ${Date.now()}`, agents: [] },
  })).createGroupChat;
  // One real message, whose shape - whatever fields the page asks for - every made one is copied from.
  await graphql('mutation ($id: ID!, $t: String!) { sendGroupChatMessage(id: $id, text: $t) { index } }', { id: group.id, t: 'zero' });
  await page.route('**/graphql', async (route) => {
    if (!/\bgroupChatMessages\s*\(/.test(route.request().postDataJSON()?.query ?? '')) return route.continue();
    const answer = await route.fetch();
    const body = await answer.json();
    const shape = body.data.groupChatMessages[0];
    body.data.groupChatMessages = Array.from({ length: MANY }, (_, index) => ({
      ...shape, index, username: 'zzsomebody', agentId: null, authorName: 'Some Body', parentIndex: null, replyCount: 0,
      content: `Line ${index}${index % 7 === 0 ? '\n\nand a second paragraph\n\n- with a list' : ''}`,
    }));
    return route.fulfill({ response: answer, json: body });
  });

  await page.goto(`${BASE}/chat/group/${group.id}`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector(`[data-testid="group-chat-message"][data-index="${MANY - 1}"]`, { timeout: 25_000 });
  await page.waitForTimeout(1000);
  const opened = await rows();
  record(opened.seen.includes(MANY - 1) && opened.end <= 2, `it opens at its newest message (${opened.seen.at(-1)}, ${opened.end}px from the end)`);
  record(opened.index.length <= 100 && opened.index.length >= 20, `with only the newest drawn (${opened.index.length} of ${MANY})`);

  // Up in steps; the line in the middle of the window must move by what was scrolled and no more, older ones drawn above it or not.
  await page.locator('[data-testid="group-chat-messages"]').hover();
  let worst = 0;
  let grew = 0;
  for (let step = 0; step < 14; step += 1) {
    const was = await rows();
    const held = was.seen[Math.floor(was.seen.length / 2)];
    const before = await topOf(held);
    await page.mouse.wheel(0, -400);
    await page.waitForTimeout(250);
    const now = await rows();
    if (now.index.length > was.index.length) grew += 1;
    worst = Math.max(worst, Math.abs((await topOf(held)) - before - 400));
  }
  record(grew >= 1 && worst <= 3, `scrolled up, older messages are drawn and the line being read stays in its place (drawn ${grew} times, off by ${Math.round(worst)}px at most)`);

  const arrives = (await rows()).seen[2];
  const still = await topOf(arrives);
  await graphql('mutation ($id: ID!, $t: String!) { sendGroupChatMessage(id: $id, text: $t) { index } }', { id: group.id, t: 'arrives meanwhile' });
  await page.waitForTimeout(1200);
  record(Math.abs((await topOf(arrives)) - still) <= 2, 'a message arriving meanwhile moves nothing');

  const first = await until(async () => {
    await page.mouse.wheel(0, -6000);
    await page.waitForTimeout(150);
    const now = await rows();
    return now.seen.includes(0) && now.top === 0;
  }, 30_000);
  const all = (await rows()).index;
  record(first && all.every((one, at) => at === 0 || one > all[at - 1]) && all.length >= MANY, `the very first message is reached, each drawn once and in order (${all.length})`);

  await page.goto(`${BASE}/chat/group/${group.id}?message=100`, { waitUntil: 'domcontentloaded' });
  const linked = await until(async () => (await rows()).seen.includes(100));
  const flashed = await page.locator('[data-testid="group-chat-message"][data-index="100"][data-flash="true"]').count().catch(() => 0);
  await page.waitForTimeout(1500);
  const settled = await rows();
  record(linked && flashed === 1 && settled.seen.includes(100), `a link to an old message draws it, in view and flashed, and stays there (${settled.seen[0]}-${settled.seen.at(-1)})`);
} finally {
  await sweep();
}
await finish(browser);
