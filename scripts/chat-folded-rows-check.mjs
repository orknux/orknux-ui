/**
 * Folded thinking and tool calls in a chat are lines, not full-width cards:
 * as wide as what they say, with no box around them, and a card again once
 * opened.
 *
 * A turn of many rounds drew a full-width box per round between the answers,
 * and the page read as its bookkeeping. Canned: the chat's history is answered
 * here with a thought and two calls. The chat is real and deleted at the end.
 */
import { BASE, WORKSPACE, open, record, finish } from './suite/harness.mjs';

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 900 } });
const { startChat } = await graphql('mutation($w: ID!) { startChat(input: { workspaceId: $w, title: "zz folded rows" }) { id } }', { w: WORKSPACE });
const chatId = startChat.id;

const line = (over) => ({ role: 'assistant', content: '', actor: null, takes: [], thinking: null, thinkingMillis: null, at: null, attachments: [], link: null, result: null, ...over });
const HISTORY = [
  line({ role: 'user', content: 'What is this?' }),
  line({ role: 'tool', content: '{"name":"sheet_read"}', actor: 'tool_load', result: '{"ok":true}', thinking: 'Let me look at the file first.', thinkingMillis: 2100 }),
  line({ role: 'tool', content: '{"id":1}', actor: 'sheet_read', result: '{"rows":3}' }),
  line({ content: 'It is a spreadsheet with three rows.', thinking: 'Three rows, so a small sheet.', thinkingMillis: 2100, at: new Date(Date.now() - 60_000).toISOString() }),
  // The turn goes on after a line of its answer: more calls under it, then the rest.
  line({ role: 'tool', content: '{"id":2}', actor: 'orkbox_export', result: '{"ok":true}' }),
  line({ role: 'tool', content: '{"id":3}', actor: 'todo_complete', result: '{"ok":true}' }),
];

await page.route('**/graphql', async (route) => {
  const query = route.request().postDataJSON()?.query ?? '';
  if (query.includes('chatMessages(')) {
    const answered = await route.fetch();
    const json = await answered.json();
    if (json.data) json.data.chatMessages = HISTORY;
    return route.fulfill({ response: answered, json });
  }
  return route.continue();
});

try {
  await page.goto(`${BASE}/chat/${chatId}`, { waitUntil: 'domcontentloaded' });
  const calls = page.getByTestId('call-line');
  await calls.first().waitFor({ timeout: 20_000 }).catch(() => undefined);
  await page.waitForTimeout(600);
  const widthOf = (locator) => locator.evaluate((one) => {
    const box = one.getBoundingClientRect();
    // Against the column the conversation is written in: the composer is as wide as it.
    const room = document.querySelector('#chat-composer').closest('form').getBoundingClientRect();
    const look = getComputedStyle(one);
    return { width: Math.round(box.width), room: Math.round(room.width), top: look.borderTopWidth, collapsed: one.getAttribute('data-collapsed') };
  });

  const call = await widthOf(calls.first());
  record(call.collapsed === 'true' && call.width < call.room * 0.5, `a folded call is as wide as what it says, not the row (${call.width} of ${call.room})`);
  const thought = page.getByTestId('thinking').first();
  const thinking = (await thought.count()) > 0 ? await widthOf(thought) : null;
  record(thinking !== null && thinking.width < thinking.room * 0.5, `a folded thought is as wide as what it says (${thinking?.width} of ${thinking?.room})`);
  if (thinking !== null) {
    // Drawn by its own styles, not as a bare button: the badge on its red tint, the head without a button's grey.
    const look = await thought.evaluate((one) => {
      const badge = one.querySelector('[class*="_badge_"]');
      const head = one.querySelector('button');
      return { badge: badge ? getComputedStyle(badge).backgroundColor : null, head: head ? getComputedStyle(head).backgroundColor : null };
    });
    record(look.badge !== null && !/rgba\(0, 0, 0, 0\)/.test(look.badge), `a folded thought keeps its badge's tint (${look.badge})`);
    record(look.head !== null && /rgba\(0, 0, 0, 0\)/.test(look.head), `and its head is not a grey button (${look.head})`);
  }
  const boxed = await calls.first().evaluate((one) => {
    const look = getComputedStyle(one);
    return [look.borderTopWidth, look.borderRightWidth, look.borderBottomWidth, look.borderLeftWidth].join(' ');
  });
  record(boxed === '0px 0px 0px 0px', `a folded call has no box around it (borders ${boxed})`);

  // Under a line of the answer, the calls that follow sit as close as two calls do to each other.
  // The copy button's row, invisible until pointed at, held 32px open there.
  const gaps = await page.evaluate(() => {
    const said = [...document.querySelectorAll('p')].find((one) => one.textContent === 'It is a spreadsheet with three rows.');
    const rows = [...document.querySelectorAll('[data-collapsed]')];
    const after = rows.filter((one) => said !== undefined && one.getBoundingClientRect().top > said.getBoundingClientRect().bottom);
    if (said === undefined || after.length < 2) return null;
    const firstTop = after[0].getBoundingClientRect().top;
    return {
      underAnswer: Math.round(firstTop - said.getBoundingClientRect().bottom),
      betweenCalls: Math.round(after[1].getBoundingClientRect().top - after[0].getBoundingClientRect().bottom),
    };
  });
  record(gaps !== null && Math.abs(gaps.underAnswer - gaps.betweenCalls) <= 4,
    `the calls under a line of the answer are as close as two calls are (${JSON.stringify(gaps)})`);

  await calls.first().locator('button').first().click();
  await page.waitForTimeout(400);
  const opened = await calls.first().evaluate((one) => ({
    collapsed: one.getAttribute('data-collapsed'),
    border: getComputedStyle(one).borderTopColor,
    shows: (one.textContent ?? '').includes('sheet_read'),
  }));
  record(
    opened.collapsed === 'false' && !/rgba\(0, 0, 0, 0\)/.test(opened.border) && opened.shows,
    `opened, it is the card again, with its border and what it was asked (${JSON.stringify(opened)})`,
  );
} finally {
  await graphql('mutation($id: ID!) { deleteChat(id: $id) }', { id: chatId }).catch(() => undefined);
}

await finish(browser);
