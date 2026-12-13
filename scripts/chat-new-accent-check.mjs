/**
 * The chat list's "+ New" is filled with the main accent, as each page's own
 * create button is: it was a grey outlined chip that read as a minor control.
 * Measured as its background against the accent the page itself computes.
 */
import { BASE, open, record, finish } from './suite/harness.mjs';

const { browser, page } = await open({ viewport: { width: 1440, height: 900 } });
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
record(seen !== null && seen.background === seen.accent, `+ New beside Direct messages is filled with the accent (${JSON.stringify(seen)})`);
const group = await page.getByTestId('new-group-chat-button').evaluate((el) => getComputedStyle(el).backgroundColor).catch(() => null);
record(seen !== null && group === seen.accent, `and so is + New beside Group chats (${group})`);
const words = [await button.innerText().catch(() => ''), await page.getByTestId('new-group-chat-button').innerText().catch(() => '')];
record(words.every((one) => /^\+ (New|Nowy|Nowa)$/.test(one.trim())), `both say + New (${JSON.stringify(words)})`);
record((await page.locator('[class*="sidebarHeader"] button', { hasText: /\+ New/ }).count()) === 0, 'and there is no "+ New" over the list any more');
await finish(browser);
