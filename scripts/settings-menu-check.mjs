/**
 * The two long settings pages have their sections down the side.
 *
 * Both pages grew past a screen a long time ago - eighteen sections on the
 * admin one - and finding a setting meant scrolling and reading headings. The
 * menu is read off the page's own `h2[id]` headings, so what is asserted is
 * that agreement: one entry per heading, in order; pressing the last entry
 * brings that heading to the top of the frame; and the entry for the section
 * under the reader's eye is the one marked current.
 */
import { BASE, WORKSPACE, open, drawn, record, finish } from './suite/harness.mjs';

const { browser, page } = await open({ viewport: { width: 1500, height: 900 } });

for (const [where, path, settle] of [
  ['admin settings', '/admin/settings', 'Server updates'],
  ['workspace settings', `/workspace/${WORKSPACE}/settings`, 'Quick Chat'],
]) {
  await page.goto(`${BASE}${path}`, { waitUntil: 'domcontentloaded' });
  await drawn(page, settle);
  const menu = page.getByTestId('section-menu');
  await menu.waitFor({ timeout: 10_000 });
  const agreement = await page.evaluate(() => {
    const headings = [...document.querySelectorAll('main h2[id]')].map((one) => one.id);
    const entries = [...document.querySelectorAll('[data-testid="section-menu"] a')].map((one) => one.getAttribute('href')?.slice(1));
    return { headings, entries };
  });
  record(
    agreement.headings.length >= 2 && JSON.stringify(agreement.headings) === JSON.stringify(agreement.entries),
    `${where}: one entry per heading, in order (${agreement.entries.length})`,
  );

  // A heading with a (?) beside it is named without it: "Chat", not "Chat?".
  const labels = await menu.locator('a').allInnerTexts();
  record(labels.every((one) => !/\?$/.test(one.trim())), `${where}: no entry carries a hint's question mark (${labels.filter((one) => /\?$/.test(one.trim())).join(', ') || 'none'})`);

  // Held by the column it sits in with its drag handle, or by itself.
  const sticky = await menu.evaluate((one) => (getComputedStyle(one).position === 'sticky' ? 'sticky' : getComputedStyle(one.parentElement).position));
  record(sticky === 'sticky', `${where}: the menu stays with the frame (${sticky})`);

  // A middle entry: the last section may be too short to reach the top of the frame.
  const last = agreement.headings[Math.floor(agreement.headings.length / 2)];
  await menu.locator(`a[href="#${last}"]`).click();
  await page.waitForTimeout(400);
  const landed = await page.evaluate((id) => {
    const top = document.getElementById(id)?.getBoundingClientRect().top ?? -1;
    const current = document.querySelector('[data-testid="section-menu"] a[aria-current]')?.getAttribute('href')?.slice(1);
    const menuTop = document.querySelector('[data-testid="section-menu"]')?.getBoundingClientRect().top ?? -1;
    return { top, current, menuTop };
  }, last);
  record(landed.top >= 0 && landed.top < 120, `${where}: pressing an entry brings its heading up (${Math.round(landed.top)}px from the top)`);
  record(landed.current === last, `${where}: and that entry is marked current (${landed.current})`);
  record(landed.menuTop >= 0 && landed.menuTop < 200, `${where}: the menu is still in view after the scroll (${Math.round(landed.menuTop)}px)`);
  // The knobs scrolled, not the page: the top bar with the logo and the sidebar have not moved.
  const frame = await page.evaluate(() => {
    const main = document.querySelector('main');
    const logo = [...document.querySelectorAll('header, nav, a, span')].find((one) => /^ORKNUX$/i.test(one.textContent?.trim() ?? ''));
    return {
      pageScrolled: document.scrollingElement?.scrollTop ?? 0,
      mainScrolled: main?.scrollTop ?? 0,
      logoTop: logo?.getBoundingClientRect().top ?? -1,
    };
  });
  record(frame.pageScrolled === 0 && frame.mainScrolled > 0, `${where}: the settings scroll in their own frame, not the page (page ${frame.pageScrolled}, knobs ${frame.mainScrolled})`);
  record(frame.logoTop >= 0 && frame.logoTop < 60, `${where}: the logo is still at the top (${Math.round(frame.logoTop)}px)`);

  // The search at the top of the menu narrows the page and the menu with it, and clearing it brings everything back.
  const [word, elsewhere] = where === 'admin settings' ? ['depth', '#chat-max-rounds'] : ['voice', '#general'];
  const all = agreement.entries.length;
  await page.getByTestId('settings-search').fill(word);
  await page.waitForTimeout(200);
  const narrowed = await page.evaluate((other) => {
    const entries = [...document.querySelectorAll('[data-testid="section-menu"] a')].length;
    const away = document.querySelector(other);
    const section = away?.closest('section, form');
    const hidden = (el) => el !== null && getComputedStyle(el).display === 'none';
    return { entries, elsewhereHidden: hidden(away) || hidden(section) || (away !== null && away.getClientRects().length === 0) };
  }, elsewhere);
  record(narrowed.entries >= 1 && narrowed.entries < all, `${where}: typing "${word}" narrows the menu (${narrowed.entries} of ${all})`);
  record(narrowed.elsewhereHidden, `${where}: and a setting elsewhere is out of sight`);
  await page.getByTestId('settings-search').fill('');
  await page.waitForTimeout(200);
  const restored = await page.evaluate((other) => ({
    entries: [...document.querySelectorAll('[data-testid="section-menu"] a')].length,
    back: (document.querySelector(other)?.getClientRects().length ?? 0) > 0,
  }), elsewhere);
  record(restored.entries === all && restored.back, `${where}: clearing it brings everything back (${restored.entries})`);
}

await finish(browser);
