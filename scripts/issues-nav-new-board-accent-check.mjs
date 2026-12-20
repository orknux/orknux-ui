/**
 * The Issues menu's "+ New board" is filled with the main accent, as each
 * page's own create button is: it was one more grey row under the boards and
 * read as a board called "+ New board". Measured as its background against the
 * accent the page itself computes, on the issue list and on the boards page -
 * the menu draws a link on the first and a button on the second.
 */
import { BASE, WORKSPACE, open, record, finish } from './suite/harness.mjs';

const { browser, page } = await open({ viewport: { width: 1440, height: 900 } });

async function measured(path) {
  await page.goto(`${BASE}/workspace/${WORKSPACE}/${path}`, { waitUntil: 'domcontentloaded' });
  const add = page.getByTestId('board-new');
  await add.waitFor({ timeout: 20_000 }).catch(() => undefined);
  return add.evaluate((el) => {
    const probe = document.createElement('span');
    probe.style.background = 'var(--accent-brand-fill, var(--color-accent-brand))';
    probe.style.color = 'var(--color-on-accent-brand)';
    document.body.appendChild(probe);
    const want = getComputedStyle(probe);
    const accent = { color: want.backgroundColor, image: want.backgroundImage, words: want.color };
    probe.remove();
    const style = getComputedStyle(el);
    const row = document.querySelector('[data-testid="issues-nav-issues"]');
    return {
      tag: el.tagName,
      color: style.backgroundColor,
      image: style.backgroundImage,
      words: style.color,
      accent,
      row: row === null ? null : getComputedStyle(row).backgroundColor,
    };
  }).catch(() => null);
}

for (const [path, where] of [['issues', 'beside the issue list'], ['issues/boards', 'beside a board']]) {
  const seen = await measured(path);
  record(
    seen !== null && seen.color === seen.accent.color && seen.image === seen.accent.image,
    `+ New board ${where} is filled with the accent (${JSON.stringify(seen)})`,
  );
  record(seen !== null && seen.words === seen.accent.words, `and its words are the colour written on the accent (${seen?.words})`);
  record(seen !== null && seen.color !== seen.row, `so it does not read as one more row of the menu (${seen?.row})`);
}

await finish(browser);
