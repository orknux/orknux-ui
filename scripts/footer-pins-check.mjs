/**
 * Pinned pages: pinned from the top bar, shown at the left end of the footer.
 *
 * The first request: "on left bottom corner allow user to add pins to any
 * page" - on the same line as the attribution and the client pills, not a row
 * of its own. The second, about the pin button that stood alone at that end:
 * "what's the point of the pin icon here? It seems to not do anything", and
 * "maybe show pinned section if anything is pinned". So with nothing pinned the
 * footer's left end is empty - no button and no "Pinned" - and pinning is the
 * top bar's toggle, beside the other page-wide icons, and a row in Quick
 * actions.
 *
 * So this starts with no pins at all, asserts the footer says nothing about
 * them, pins with the top bar's toggle and measures where the "Pinned" section
 * is drawn: inside the footer, left of the attribution, and level with the
 * corner's pills (vertical centres within 2px), with the toggle showing the
 * page as pinned. Then it goes elsewhere and clicks the chip back to the whole
 * pinned address, query included; renames and reloads; fills the row past what
 * fits and counts the "+N"; dims a pin to a workspace nobody can open; unpins
 * through the chip's menu, and sees the section go with the last pin; pins and
 * unpins through Quick actions; and finds the toggle in a phone's top bar.
 *
 * The account's own pins are taken off first and put back at the end, in their
 * order, whatever happened.
 */
import { BASE, WORKSPACE, open, record, finish, shot } from './suite/harness.mjs';

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 900 } });

const kept = (await graphql('{ pagePins { id address title } }').catch(() => ({ pagePins: [] }))).pagePins;
for (const pin of kept) await graphql('mutation ($id: ID!) { unpinPage(id: $id) { id } }', { id: pin.id });
const before = new Set();
const PINS = '[data-testid="footer-pin"]';
const TOGGLE = 'header [data-testid="pin-toggle"]';
const BOX = 'input[aria-label="Quick actions"]';

const chips = () =>
  page.evaluate((selector) => {
    const footer = document.querySelector('[data-shell-footer]');
    return [...(footer?.querySelectorAll(selector) ?? [])]
      .filter((one) => !one.closest('[role="menu"]'))
      .map((one) => {
        const box = one.getBoundingClientRect();
        return {
          id: one.getAttribute('data-pin-id'),
          text: one.textContent.trim(),
          current: one.getAttribute('data-current') === 'true',
          disabled: one.getAttribute('aria-disabled') === 'true',
          left: box.left,
          right: box.right,
          top: box.top,
          bottom: box.bottom,
        };
      });
  }, PINS);

/** What the footer says about pins: the "Pinned" label, if drawn, and any pin button left in it. */
const section = () =>
  page.evaluate(() => {
    const footer = document.querySelector('[data-shell-footer]');
    const label = footer?.querySelector('[data-testid="footer-pins-label"]') ?? null;
    const box = label?.getBoundingClientRect();
    const buttons = [...(footer?.querySelectorAll('button, a') ?? [])].filter((one) =>
      /pin this page/i.test(`${one.getAttribute('aria-label') ?? ''} ${one.getAttribute('title') ?? ''}`),
    );
    return {
      label: label === null || box.width === 0 ? null : label.textContent.trim(),
      labelLeft: box?.left ?? null,
      labelRight: box?.right ?? null,
      pinButton: footer?.querySelector('[data-testid="footer-pin-button"]') !== null || buttons.length > 0,
      text: footer?.innerText ?? '',
    };
  });

/** The top bar's toggle, as drawn. */
const toggle = () =>
  page.evaluate((selector) => {
    const one = document.querySelector(selector);
    if (one === null) return null;
    const box = one.getBoundingClientRect();
    const mark = one.querySelector('[data-pin-mark]');
    return {
      label: one.getAttribute('aria-label'),
      title: one.getAttribute('title'),
      pressed: one.getAttribute('aria-pressed'),
      shown: box.width > 0 && box.height > 0 && getComputedStyle(one).visibility !== 'hidden',
      left: box.left,
      right: box.right,
      top: box.top,
      bottom: box.bottom,
      ink: mark === null ? '' : getComputedStyle(mark).backgroundColor,
      mask: mark === null ? '' : getComputedStyle(mark).maskImage,
    };
  }, TOGGLE);

/** Opens Quick actions, types what is given, and presses the row so labelled; false if there was none. */
async function fromPalette(typed, label) {
  await page.locator(BOX).click();
  await page.locator(BOX).fill('');
  await page.locator(BOX).type(typed, { delay: 20 });
  await page.waitForTimeout(300);
  const row = page.locator('ul[role="listbox"] [role="option"]', { hasText: label }).first();
  if ((await row.count()) === 0) {
    await page.keyboard.press('Escape');
    return false;
  }
  await row.click();
  await page.waitForTimeout(800);
  return true;
}

try {
  /* ---------------------------------------------------------- nothing pinned */
  await page.goto(`${BASE}/workspace/${WORKSPACE}/tools?pins-check=1`);
  await page.locator('main h1').first().waitFor({ timeout: 25_000 });
  await page.waitForTimeout(800);
  const empty = await section();
  record(!empty.pinButton, 'with nothing pinned the footer has no pin button');
  record(empty.label === null && !/\bPinned\b/.test(empty.text), `and no "Pinned" section (${empty.label ?? 'none'})`);

  /* ---------------------------------------------------------- pinning from the top bar */
  const offered = await page.locator(TOGGLE).waitFor({ timeout: 10_000 }).then(() => true, () => false);
  record(offered, 'the top bar offers a toggle to pin the page');
  if (!offered) throw new Error('no pin toggle in the top bar');
  const off = await toggle();
  record(off.label === 'Pin this page' && off.title === 'Pin this page', `the toggle says what it does (${off.label} / ${off.title})`);
  record(off.pressed === 'false', 'and that this page is not pinned');

  const tab = (await page.title()).replace(/ - Orknux$/, '');
  await page.locator(TOGGLE).click();
  await page.waitForFunction((selector) => document.querySelectorAll(`[data-shell-footer] ${selector}`).length > 0, PINS, { timeout: 10_000 }).catch(() => undefined);
  await page.waitForTimeout(500);
  const pinned = await graphql('{ pagePins { id address title } }');
  const mine = pinned.pagePins.find((pin) => !before.has(pin.id));
  record(mine?.address === `/workspace/${WORKSPACE}/tools?pins-check=1`, `the pin keeps the whole address (${mine?.address})`);
  record(mine?.title === tab, `the pin is named as the page is (${mine?.title} / ${tab})`);

  const on = await toggle();
  record(on.pressed === 'true' && on.label === 'Unpin this page' && on.title === 'Unpin this page', `the toggle now says this page is pinned (${on.pressed}, ${on.label})`);
  record(on.ink !== off.ink && on.mask !== off.mask, `and is drawn filled, in another ink (${off.ink} -> ${on.ink})`);

  const shown = await section();
  record(shown.label === 'Pinned', `the footer now shows a "Pinned" section (${shown.label})`);
  record(!shown.pinButton, 'still with no pin button in it');

  const drawn = (await chips()).find((one) => one.id === mine?.id);
  record(drawn !== undefined && drawn.text === tab, `its chip is in the footer with the page's title (${drawn?.text})`);
  record(drawn !== undefined && shown.labelRight !== null && shown.labelRight <= drawn.left, 'the chip follows the "Pinned" label');
  record(drawn?.current === true, 'the chip for the page open now is highlighted');

  const place = await page.evaluate(() => {
    const footer = document.querySelector('[data-shell-footer]').getBoundingClientRect();
    const attribution = document.querySelector('[data-shell-footer] p').getBoundingClientRect();
    const corner = document.querySelector('[data-testid="corner-buttons"]');
    // The client pills: the corner's buttons less Ask AI, which keeps a size of its own.
    const pill = corner === null ? null : [...corner.children].map((one) => one.getBoundingClientRect()).find((box) => box.height > 0 && box.height < 28);
    return {
      footer: { left: footer.left, top: footer.top, bottom: footer.bottom },
      attributionLeft: attribution.left,
      attributionMiddle: (attribution.top + attribution.bottom) / 2,
      pillMiddle: pill === undefined || pill === null ? null : (pill.top + pill.bottom) / 2,
    };
  });
  console.log(JSON.stringify({ drawn, place, label: shown }));
  record(drawn !== undefined && drawn.top >= place.footer.top && drawn.bottom <= place.footer.bottom, 'the chip is inside the footer strip');
  record(shown.labelLeft !== null && shown.labelLeft - place.footer.left < 40, `the section starts at the footer's left end (${Math.round((shown.labelLeft ?? NaN) - place.footer.left)}px in)`);
  record(drawn !== undefined && drawn.right < place.attributionLeft, 'the chip is left of the attribution, on its line');
  const middle = drawn === undefined ? NaN : (drawn.top + drawn.bottom) / 2;
  record(place.pillMiddle !== null && Math.abs(middle - place.pillMiddle) <= 2, `the chip is level with the client pills (centres ${middle} and ${place.pillMiddle})`);
  record(Math.abs(middle - place.attributionMiddle) <= 2, `the chip is level with the attribution (centres ${middle} and ${place.attributionMiddle})`);
  await page.screenshot({ path: shot('footer-pins.png') });

/* ---------------------------------------------------------- going back to it */
  await page.goto(`${BASE}/workspace/${WORKSPACE}/agents`);
  await page.locator('main h1').first().waitFor({ timeout: 25_000 });
  await page.locator(`${PINS}[data-pin-id="${mine.id}"]`).waitFor({ timeout: 10_000 });
  record((await chips()).find((one) => one.id === mine.id)?.current === false, 'on another page the chip is not highlighted');
  await page.locator(`${PINS}[data-pin-id="${mine.id}"]`).click();
  await page.waitForURL((url) => url.search.includes('pins-check=1'), { timeout: 10_000 }).catch(() => undefined);
  const url = new URL(page.url());
  record(`${url.pathname}${url.search}` === mine.address, `clicking the chip opens the pinned address (${url.pathname}${url.search})`);

  /* ---------------------------------------------------------- renaming, and a reload */
  await page.locator(`${PINS}[data-pin-id="${mine.id}"]`).click({ button: 'right' });
  await page.locator('[data-testid="footer-pin-rename"]').click();
  await page.locator('[data-testid="footer-pin-rename-input"]').fill('Pins check tools');
  await page.locator('[data-testid="footer-pin-rename-save"]').click();
  await page.waitForTimeout(800);
  await page.reload();
  await page.locator(`${PINS}[data-pin-id="${mine.id}"]`).waitFor({ timeout: 15_000 });
  record((await chips()).find((one) => one.id === mine.id)?.text === 'Pins check tools', 'the renamed pin keeps its new name after a reload');

  /* ---------------------------------------------------------- what does not fit */
  const held = (await graphql('{ pagePins { id } }')).pagePins.length;
  const extra = Math.min(16, 30 - held - 1);
  for (let i = 0; i < extra; i += 1) {
    await graphql('mutation ($a: String!, $t: String!) { pinPage(address: $a, title: $t) { id } }', {
      a: `/workspace/${WORKSPACE}/functions?pins-check=${i}`,
      t: `Pins check function list number ${i}`,
    });
  }
  // One to a workspace nobody can open, which is drawn dimmed and not opened.
  await graphql('mutation ($a: String!, $t: String!) { pinPage(address: $a, title: $t) { id } }', { a: '/workspace/987654321/agents', t: 'Pins check gone' });
  await page.reload();
  await page.locator('[data-testid="footer-pins-more"]').waitFor({ timeout: 15_000 }).catch(() => undefined);
  const total = (await graphql('{ pagePins { id } }')).pagePins.length;
  const inRow = await chips();
  const moreText = (await page.locator('[data-testid="footer-pins-more"]').textContent().catch(() => null)) ?? '';
  record(moreText === `+${total - inRow.length}`, `what does not fit is counted in "+N" (${moreText}, ${inRow.length} drawn of ${total})`);
  const attributionLeft = await page.evaluate(() => document.querySelector('[data-shell-footer] p').getBoundingClientRect().left);
  const moreRight = await page.evaluate(() => document.querySelector('[data-testid="footer-pins-more"]')?.getBoundingClientRect().right ?? Infinity);
  record(inRow.every((one) => one.right <= attributionLeft) && moreRight <= attributionLeft, `every chip and "+N" stay left of the attribution (${Math.round(moreRight)} <= ${Math.round(attributionLeft)})`);
  await page.locator('[data-testid="footer-pins-more"]').click();
  const listed = await page.locator(`[data-testid="footer-pins-more-menu"] ${PINS}`).count();
  record(listed === total - inRow.length, `"+N" opens a menu with the other ${listed} pins`);
  await page.screenshot({ path: shot('footer-pins-overflow.png') });
  const gone = page.locator(`[data-testid="footer-pins-more-menu"] ${PINS}[aria-disabled="true"]`).first();
  const why = (await gone.count()) === 1 ? (await gone.getAttribute('title')) ?? '' : '';
  record(why.startsWith('Pins check gone - ') && why.length > 'Pins check gone - '.length, `a pin to a workspace nobody can open is dimmed, with the reason (${why})`);
  const at = page.url();
  await gone.click({ force: true });
  await page.waitForTimeout(500);
  record(page.url() === at, 'clicking the dimmed pin goes nowhere');
  await page.keyboard.press('Escape');

  /* ---------------------------------------------------------- unpinning */
  await page.locator(`${PINS}[data-pin-id="${mine.id}"]`).first().click({ button: 'right' });
  await page.locator('[data-testid="footer-pin-unpin"]').click();
  await page.waitForTimeout(800);
  record((await chips()).every((one) => one.id !== mine.id), 'unpinned through its menu, the chip leaves the footer');
  record((await graphql('{ pagePins { id } }')).pagePins.every((pin) => pin.id !== mine.id), 'and the server no longer holds it');

  // The rest go, the last of them through its chip's menu: the section goes with it.
  const rest = (await graphql('{ pagePins { id } }')).pagePins;
  for (const pin of rest.slice(0, -1)) await graphql('mutation ($id: ID!) { unpinPage(id: $id) { id } }', { id: pin.id });
  await page.reload();
  await page.locator(`${PINS}`).first().waitFor({ timeout: 15_000 }).catch(() => undefined);
  await page.locator(PINS).first().click({ button: 'right', force: true });
  await page.locator('[data-testid="footer-pin-unpin"]').click();
  await page.waitForTimeout(800);
  const gone2 = await section();
  record((await chips()).length === 0 && gone2.label === null && !gone2.pinButton, `unpinning the last pin takes the "Pinned" section away (${gone2.label ?? 'none'})`);

  /* ---------------------------------------------------------- from Quick actions */
  await page.goto(`${BASE}/workspace/${WORKSPACE}/agents?pins-check=palette`);
  await page.locator('main h1').first().waitFor({ timeout: 25_000 });
  record(await fromPalette('pin', 'Pin this page'), 'Quick actions offers "Pin this page" for the page open');
  const byPalette = (await graphql('{ pagePins { id address } }')).pagePins;
  record(byPalette.some((pin) => pin.address === `/workspace/${WORKSPACE}/agents?pins-check=palette`), 'and pressing it pins the page');
  record((await section()).label === 'Pinned' && (await chips()).length === 1, 'the "Pinned" section appears with its chip');
  record((await toggle())?.pressed === 'true', 'and the top bar\'s toggle shows it pinned');
  record(await fromPalette('unpin', 'Unpin this page'), 'on a pinned page Quick actions offers "Unpin this page"');
  record((await graphql('{ pagePins { id } }')).pagePins.length === 0, 'and pressing it unpins the page');
  record((await section()).label === null && (await chips()).length === 0, 'the section goes with it');
  record((await toggle())?.pressed === 'false', 'and the toggle shows it unpinned');

  /* ---------------------------------------------------------- a phone */
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(500);
  const phone = await toggle();
  const header = await page.evaluate(() => document.querySelector('header').getBoundingClientRect().toJSON());
  record(phone !== null && phone.shown && phone.left >= 0 && phone.right <= 390 && phone.top >= header.top && phone.bottom <= header.bottom, `a phone's top bar still has the toggle, inside the window (${phone === null ? 'none' : `${Math.round(phone.left)}-${Math.round(phone.right)}`})`);
  await page.screenshot({ path: shot('footer-pins-phone.png') });
} catch (error) {
  record(false, `the check could not go on: ${error instanceof Error ? error.message.split('\n')[0] : String(error)}`);
} finally {
  // Every pin made here goes, and the account's own come back in their order.
  const now = await graphql('{ pagePins { id } }').catch(() => ({ pagePins: [] }));
  for (const pin of now.pagePins) await graphql('mutation ($id: ID!) { unpinPage(id: $id) { id } }', { id: pin.id }).catch(() => undefined);
  for (const pin of kept) {
    await graphql('mutation ($a: String!, $t: String!) { pinPage(address: $a, title: $t) { id } }', { a: pin.address, t: pin.title }).catch(() => undefined);
  }
}

await finish(browser);
