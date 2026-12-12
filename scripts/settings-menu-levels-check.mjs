/**
 * Admin Settings' menu is three levels deep: the section being read opens to
 * its groups and settings, and the group being read to its own settings.
 *
 *   levels - opened at a setting under Limits -> Agents, the menu shows Limits,
 *            the Agents group under it marked, and that setting under the group
 *   pick   - a setting picked in the menu is scrolled into view
 *   flat   - a section with no groups lists its settings straight under it
 *   search - "zip" keeps only the settings that say it, in the menu and on the
 *            page, not the forty others in their group
 *   width  - the menu is widened by dragging its right edge, keeps that width
 *            on the next visit, goes back on a double-click, and never scrolls
 *            sideways
 *
 * Reads the page only; nothing is changed.
 */
import { BASE, open, record, finish } from './suite/harness.mjs';

const { browser, page } = await open({ viewport: { width: 1440, height: 900 } });
const SETTING = 'How many statements a program an agent runs with code_run may execute';

try {
  await page.goto(`${BASE}/admin/settings#tunable-code.run.statements`, { waitUntil: 'domcontentloaded' });
  const menu = page.getByTestId('section-menu');
  await menu.waitFor({ timeout: 20_000 });
  await page.locator('#tunable-code\\.run\\.statements').waitFor({ timeout: 20_000 });
  await page.waitForTimeout(1500);

  const current = await menu.locator('a[aria-current="location"]').innerText().catch(() => '');
  record(current === 'Limits', `levels: the section is marked (${current})`);
  const level2 = menu.locator('[data-menu-depth="2"] > div > [aria-current="location"]');
  const group = await level2.innerText().catch(() => '');
  record(group === 'Agents', `levels: under it, the group being read (${group})`);
  // The deepest marked entry within the menu's own view, not below its fold - a group of
  // forty settings is taller than the menu, so the section's line may scroll away above it.
  const shown = await menu.evaluate((nav) => {
    const box = nav.getBoundingClientRect();
    const deepest = [...nav.querySelectorAll('[aria-current="location"]')].at(-1);
    const at = deepest?.getBoundingClientRect();
    return at !== undefined && at.top >= box.top - 1 && at.bottom <= box.bottom + 1 ? deepest.textContent : `out of view: ${deepest?.textContent}`;
  });
  record(!String(shown).startsWith('out of view'), `levels: the marked entry is in the menu's view (${shown})`);
  const level3 = await menu.locator('[data-menu-depth="3"] [data-menu-sub]').allInnerTexts();
  record(level3.includes(SETTING), `levels: and under the group, its settings (${level3.length}, e.g. ${level3[0]})`);

  // Picking another setting in the menu brings it into view.
  const other = level3.find((one) => one !== SETTING);
  if (other !== undefined) {
    await menu.locator('[data-menu-depth="3"] [data-menu-sub]', { hasText: other }).first().click();
    await page.waitForTimeout(800);
    const inView = await page.evaluate((label) => {
      const row = [...document.querySelectorAll('[data-tunable]')].find((one) => one.textContent?.includes(label));
      const box = row?.getBoundingClientRect();
      return box !== undefined && box.top >= 0 && box.bottom <= window.innerHeight;
    }, other);
    record(inView, `pick: a setting picked in the menu is in view (${other})`);
  }

  // A section with no groups: its settings straight at the second level.
  await menu.locator('a[href="#agents"]').click();
  await page.waitForTimeout(800);
  const flat = await menu.locator('[data-menu-depth="2"] [data-menu-sub]').allInnerTexts();
  record(flat.includes('The longest an agent may wait before it is asked again'), `flat: Agents lists its settings (${flat.length})`);

  // Each group once: a section whose settings the server lists apart is still one group.
  const groups = await page.evaluate(() => [...document.querySelectorAll('[data-tuning-section]')].map((one) => one.getAttribute('data-tuning-section')));
  record(groups.length > 0 && new Set(groups).size === groups.length, `groups: each section of Limits once (${groups.length} groups, ${new Set(groups).size} different)`);

  // The search stays at the top of the menu while the menu scrolls.
  const held = await menu.evaluate(async (nav) => {
    nav.scrollTop = nav.scrollHeight;
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    const box = nav.getBoundingClientRect();
    const search = nav.querySelector('input[type="search"]')?.getBoundingClientRect();
    return { scrolled: nav.scrollTop, top: search === undefined ? null : Math.round(search.top - box.top) };
  });
  record(held.scrolled > 0 && held.top !== null && held.top >= 0 && held.top < 20, `search: stays at the top of the scrolled menu (${JSON.stringify(held)})`);
  await menu.evaluate((nav) => { nav.scrollTop = 0; });

  // Searching keeps only the settings that say it, not every one in their group.
  await page.getByTestId('settings-search').fill('zip');
  await page.waitForTimeout(800);
  const found = await menu.locator('[data-menu-sub]').allInnerTexts();
  const onPage = await page.evaluate(() => [...document.querySelectorAll('[data-tunable]')]
    .filter((one) => one.offsetParent !== null).map((one) => one.textContent ?? ''));
  const deepest = found.filter((one) => one !== 'Agents' && one !== 'Limits');
  record(deepest.length >= 2 && deepest.every((one) => /zip/i.test(one)), `search: the menu keeps only what says zip (${found.join(' | ')})`);
  record(onPage.length >= 2 && onPage.every((one) => /zip/i.test(one)), `search: so does the page (${onPage.length} settings shown)`);
  await page.getByTestId('settings-search').fill('');
  await page.waitForTimeout(500);

  // Widened by its edge, kept, and put back by a double-click.
  const column = page.getByTestId('section-menu-column');
  const before = (await column.boundingBox({ timeout: 5000 }).catch(() => null))?.width ?? 0;
  record(Math.abs(before - 240) <= 2, `width: the menu starts 240px wide (${Math.round(before)})`);
  const handle = column.getByRole('separator');
  const grip = await handle.boundingBox({ timeout: 5000 }).catch(() => null);
  if (grip !== null) {
    await page.mouse.move(grip.x + grip.width / 2, grip.y + 60);
    await page.mouse.down();
    await page.mouse.move(grip.x + grip.width / 2 + 120, grip.y + 60, { steps: 8 });
    await page.mouse.up();
  }
  const after = (await column.boundingBox({ timeout: 5000 }).catch(() => null))?.width ?? 0;
  record(grip !== null && Math.abs(after - before - 120) <= 4, `width: dragging the edge 120px widens the menu by that (${Math.round(before)} -> ${Math.round(after)})`);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.getByTestId('section-menu').waitFor({ timeout: 20_000 });
  const kept = (await page.getByTestId('section-menu-column').boundingBox({ timeout: 5000 }).catch(() => null))?.width ?? 0;
  record(kept > 0 && Math.abs(kept - after) <= 2, `width: kept on the next visit (${Math.round(kept)})`);
  const sideways = await page.getByTestId('section-menu').evaluate((nav) => nav.scrollWidth - nav.clientWidth);
  record(sideways <= 0, `width: the menu never scrolls sideways (${sideways}px over)`);
  await page.getByTestId('section-menu-column').getByRole('separator').dblclick({ timeout: 5000 }).catch(() => undefined);
  await page.waitForTimeout(300);
  const back = (await page.getByTestId('section-menu-column').boundingBox({ timeout: 5000 }).catch(() => null))?.width ?? 0;
  record(Math.abs(back - 240) <= 2, `width: a double-click puts it back (${Math.round(back)})`);
} finally {
  await finish(browser);
}
