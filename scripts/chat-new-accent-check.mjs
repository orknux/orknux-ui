/**
 * The chat list's "+ New" is filled with the main accent, as each page's own
 * create button is: it was a grey outlined chip that read as a minor control.
 * Measured as its background against the accent the page itself computes.
 */
import { BASE, WORKSPACE, open, record, finish } from './suite/harness.mjs';

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 900 } });
// A chat of its own, so a fresh installation's empty list still has a row to measure.
const made = await graphql('mutation($w: ID!) { startChat(input: { workspaceId: $w, title: "zz faces" }) { id } }', { w: WORKSPACE });
await page.goto(`${BASE}/chat`, { waitUntil: 'domcontentloaded' });
const button = page.getByTestId('new-chat-button');
await button.waitFor({ timeout: 20_000 }).catch(() => undefined);
const seen = await button.evaluate((el) => {
  const probe = document.createElement('span');
  probe.style.color = 'var(--color-accent-brand)';
  document.body.appendChild(probe);
  const accent = getComputedStyle(probe).color;
  probe.remove();
  return { background: getComputedStyle(el).backgroundColor, accent };
}).catch(() => null);
record(seen !== null && seen.background === seen.accent, `+ New beside Chats is filled with the accent (${JSON.stringify(seen)})`);
const group = await page.getByTestId('new-group-chat-button').evaluate((el) => getComputedStyle(el).backgroundColor).catch(() => null);
record(seen !== null && group === seen.accent, `and so is + New beside Channels (${group})`);
const words = [await button.innerText().catch(() => ''), await page.getByTestId('new-group-chat-button').innerText().catch(() => '')];
record(words.every((one) => /^\+ (New|Nowy|Nowa)$/.test(one.trim())), `both say + New (${JSON.stringify(words)})`);
record((await page.locator('[class*="sidebarHeader"] button', { hasText: /\+ New/ }).count()) === 0, 'and there is no "+ New" over the list any more');
// Each chat in the list shows who it is with: small faces on the left of its title.
const rows = await page.evaluate(() =>
  [...document.querySelectorAll('[class*="sessionButton"]')].filter((row) => row.getAttribute('data-testid') !== 'group-chat-row').slice(0, 8).map((row) => {
    const faces = row.querySelector('[data-testid="chat-row-faces"]');
    const title = row.querySelector('[class*="sessionTitle"]');
    if (faces === null || title === null) return { faces: false };
    const f = faces.getBoundingClientRect();
    const tt = title.getBoundingClientRect();
    return { faces: true, left: f.right <= tt.left + 1, small: f.height <= 20 };
  }),
);
record(rows.length > 0 && rows.every((one) => one.faces && one.left && one.small), `every chat row has small faces left of its title (${JSON.stringify(rows.slice(0, 3))})`);
// A channel's row is its name alone: the faces of everybody in it said nothing a name does not.
const channelFaces = await page.locator('[data-testid="group-chat-row"] [data-testid="chat-row-faces"]').count();
record(channelFaces === 0, `a channel's row draws no faces (${channelFaces})`);
await graphql('mutation($id: ID!) { deleteChat(id: $id) }', { id: made.startChat.id }).catch(() => undefined);
await finish(browser);
