/**
 * A table whose columns do not fit scrolls sideways inside its own card, at any window width (#144).
 *
 * Admin -> Boxes in a 1000 pixel window drew no box names at all and cut Edit off at the card's edge: tables only
 * scrolled in a window under 900 pixels, while the page's menu takes its share of a wider one too. So every table
 * page is measured from a phone's width to a wide window: a card its cells run past must scroll, a name keeps room
 * to be read and pressed, no cell runs out of its own row, and neither the page nor the card scrolls the wrong way.
 * The models are given a provider with a long name: a filter is as wide as its longest option, and ran out of the row.
 * On Boxes the first and the last link of a row are reached and pressed for real.
 */
import { BASE, WORKSPACE, open, record, finish, shot } from './suite/harness.mjs';

const { browser, page } = await open({ viewport: { width: 1000, height: 900 } });
const PAGES = [
  ...['boxes', 'users', 'audit', 'integrations', 'plugins', 'libraries', 'networking', 'roles', 'templates'].map((one) => `/admin/${one}`),
  '/admin',
  ...['agents', 'models', 'triggers', 'actions', 'conditions', 'functions', 'tools', 'objects', 'executions', 'tasks', 'integrations', 'variables', 'sessions', 'boxes', 'plugins', 'schedules', 'recycle-bin'].map(
    (one) => `/workspace/${WORKSPACE}/${one}`,
  ),
  // The workspace's own page, which is its workflows.
  `/workspace/${WORKSPACE}`,
];

// Answered here rather than left to what the checks before this one made.
await page.route('**/graphql', async (route) => {
  if (!(route.request().postDataJSON()?.query ?? '').includes('providerName')) return route.fallback();
  const response = await route.fetch();
  const json = JSON.parse((await response.text()).replace(/"providerName":"[^"]*"/g, '"providerName":"zz A provider with a name longer than a phone is wide"'));
  return route.fulfill({ response, json });
});

const empty = [];

try {
  for (const at of PAGES) {
    await page.goto(BASE + at, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[class*="tableHeader" i]', { timeout: 20_000 }).catch(() => undefined);
    await page.waitForTimeout(800);
    const wrong = [];
    let tables = Infinity;
    let most = 0;
    for (const width of [390, 910, 1000, 1100, 1200, 1280, 1600]) {
      await page.setViewportSize({ width, height: 900 });
      await page.waitForTimeout(120);
      const found = await page.evaluate(() => {
        const bad = [];
        const heads = [...document.querySelectorAll('[class*="tableHeader" i]')].filter((one) => one.parentElement.getBoundingClientRect().width >= 50);
        for (const head of heads) {
          const card = head.parentElement;
          const edge = card.getBoundingClientRect().right;
          const scrolls = ['auto', 'scroll'].includes(getComputedStyle(card).overflowX);
          const rows = [...card.children].filter((one) => /row|tableHeader/i.test(String(one.className)));
          const cells = rows.flatMap((row) => [...row.children]);
          const past = Math.round(Math.max(0, ...cells.map((one) => one.getBoundingClientRect().right - edge)));
          if (past > 1 && !scrolls) bad.push(`cut off by ${past}px`);
          const thin = cells.find((one) => /name|grow/i.test(String(one.className)) && one.getBoundingClientRect().width < 60);
          if (thin) bad.push(`${String(thin.className).split(' ')[0]} is ${Math.round(thin.getBoundingClientRect().width)}px wide`);
          const over = (one) => one.scrollWidth - one.clientWidth;
          const widest = [...rows].sort((a, b) => over(b) - over(a))[0];
          const spill = widest ? Math.max(0, over(widest)) : 0;
          if (spill > 1) bad.push(`a cell is ${spill}px past its row (${String(widest.className).split(' ')[0]}, ${widest.clientWidth}px, "${widest.textContent.slice(0, 60)}")`);
        }
        const doc = document.documentElement.scrollWidth - window.innerWidth;
        if (doc > 1) bad.push(`the page scrolls sideways by ${doc}px`);
        return { tables: heads.length, bad };
      });
      // The fewest at any width: a table that goes away in a narrow window is a failure too.
      tables = Math.min(tables, found.tables);
      most = Math.max(most, found.tables);
      if (found.bad.length > 0) wrong.push(`${width}px: ${found.bad.join(', ')}`);
    }
    // A page with nothing in it has no table at any width: which pages those are depends on what this part of the suite ran before.
    if (most === 0) empty.push(at);
    record((tables > 0 || most === 0) && wrong.length === 0, `${at}: ${wrong.length > 0 ? wrong.join(' | ') : most === 0 ? 'nothing in it to draw' : tables === 0 ? 'at some width no table was drawn' : 'every column can be reached'}`);
  }

  record(empty.length <= 5, `nearly every page had a table to measure (without: ${empty.join(', ') || 'none'})`);

  await page.setViewportSize({ width: 1000, height: 800 });
  await page.goto(`${BASE}/admin/boxes`, { waitUntil: 'domcontentloaded' });
  const row = page.locator('[data-box-row]').first();
  await row.waitFor({ timeout: 20_000 });
  await page.screenshot({ path: shot('table-narrow-boxes.png') });
  const id = await row.getAttribute('data-box-row');
  const wanted = `/admin/boxes/${encodeURIComponent(id)}`;
  for (const [which, link] of [['name', row.locator('a').first()], ['Edit', row.locator('a').last()]]) {
    await page.goto(`${BASE}/admin/boxes`, { waitUntil: 'domcontentloaded' });
    await link.click({ timeout: 5_000 }).catch(() => undefined);
    await page.waitForURL((url) => url.pathname === wanted, { timeout: 5_000 }).catch(() => undefined);
    record(new URL(page.url()).pathname === wanted, `at 1000px a box's ${which} opens the box`);
  }
} catch (stopped) {
  record(false, `the check stopped: ${String(stopped.message ?? stopped).slice(0, 300)}`);
}
await finish(browser);
