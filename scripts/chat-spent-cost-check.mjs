/**
 * The line by the chat's composer says what the chat cost beside its tokens.
 *
 * A token count is the one number nobody pays in. Where the models carry
 * prices the line reads "N tokens (M cached) · $X", the money being the chat's
 * own turns and every agent they asked; a "+" marks a total some unpriced
 * calls are missing from, and a chat whose models have no price shows tokens
 * alone, as it always did. The chat's totals and its cost are canned onto a
 * real chat of alice's; what fills the cost is the server's (ChatAPI.spentCost).
 * Nothing is written.
 */
import { BASE, WORKSPACE, open, record, finish } from './suite/harness.mjs';

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 1000 } });

const chats = (await graphql(`query($w: ID!) { chatSessions(workspaceId: $w) { id } }`, { w: WORKSPACE })).chatSessions;
let cost = { amount: '12.3456', partlyUnpriced: false };

await page.route('**/graphql', async (route) => {
  try {
    const body = route.request().postData() ?? '';
    if (body.includes('ChatSpentCost')) {
      return await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { chatSession: { spentCost: cost } } }) });
    }
    if (!body.includes('chatSession')) return await route.continue();
    const real = await route.fetch();
    const parsed = await real.json();
    const totals = (one) => ({ ...one, spentInputTokens: 1240000, spentOutputTokens: 4087, spentCachedInputTokens: 1111440, spentPictures: 0 });
    if (Array.isArray(parsed.data?.chatSessions)) parsed.data.chatSessions = parsed.data.chatSessions.map(totals);
    if (parsed.data?.chatSession && 'spentInputTokens' in parsed.data.chatSession) parsed.data.chatSession = totals(parsed.data.chatSession);
    return await route.fulfill({ response: real, body: JSON.stringify(parsed) });
  } catch {
    // The page is done with.
  }
});

const line = page.getByTestId('chat-spent');
const read = async () => (await line.first().innerText().catch(() => '')).trim();
const openChat = async () => {
  await page.goto(`${BASE}/chat/${chats[0].id}`, { waitUntil: 'domcontentloaded' });
  await line.first().waitFor({ timeout: 20_000 }).catch(() => {});
  await page.waitForTimeout(800);
};

try {
  if (chats.length === 0) throw new Error('alice has no chat to open');
  await openChat();
  const priced = await read();
  record(priced.includes('1,244,087 tokens (1,111,440 cached)') && priced.endsWith('· $12.35'), `the cost follows the tokens (${priced})`);
  const placed = await line.first().evaluate((one) => {
    const box = one.getBoundingClientRect();
    const holder = one.parentElement.getBoundingClientRect();
    return { oneRow: box.height <= 24, whole: one.scrollWidth <= one.clientWidth + 1 && box.right <= holder.right + 0.5 };
  });
  record(placed.oneRow && placed.whole, `on one line, and not cut off (${JSON.stringify(placed)})`);
  record(((await line.first().getAttribute('title')) ?? '').includes('every agent it asked'), 'its title says the agents it asked are in it');

  cost = { amount: '0.5', partlyUnpriced: true };
  await openChat();
  const partial = await read();
  record(partial.endsWith('· $0.5000+'), `a cost some calls are missing from is marked (${partial})`);

  cost = { amount: null, partlyUnpriced: true };
  await openChat();
  const unpriced = await read();
  record(unpriced === '1,244,087 tokens (1,111,440 cached)', `with no price, the tokens alone (${unpriced})`);
} catch (cause) {
  record(false, `the check stopped: ${cause instanceof Error ? cause.message : String(cause)}`);
} finally {
  await page.unroute('**/graphql').catch(() => {});
}

await finish(browser);
