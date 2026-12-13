/**
 * Pinned pages at the left end of the footer.
 *
 * The request: "on left bottom corner allow user to add pins to any page" - on
 * the same line as the attribution and the client pills, not a row of its own.
 * So this pins a page with the footer's own button and measures where the chip
 * is drawn: inside the footer, left of the attribution, and level with the
 * corner's pills (vertical centres within 2px). Then it goes elsewhere and
 * clicks the chip back to the whole pinned address, query included; renames and
 * reloads; fills the row past what fits and counts the "+N"; dims a pin to a
 * workspace nobody can open; and unpins through the chip's menu.
 *
 * Every pin it made is unpinned again at the end, whatever happened; pins the
 * account already had are left alone.
 */
import { BASE, WORKSPACE, open, record, finish, shot } from './suite/harness.mjs';

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 900 } });

const before = new Set((await graphql('{ pagePins { id } }').catch(() => ({ pagePins: [] }))).pagePins.map((pin) => pin.id));
const PINS = '[data-testid="footer-pin"]';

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

try {
  /* ---------------------------------------------------------- pinning */
  await page.goto(`${BASE}/workspace/${WORKSPACE}/tools?pins-check=1`);
  await page.locator('main h1').first().waitFor({ timeout: 25_000 });
  const button = page.locator('[data-testid="footer-pin-button"]');
  const offered = await button.waitFor({ timeout: 10_000 }).then(() => true, () => false);
  record(offered, 'the footer offers a button to pin the page');
  if (!offered) throw new Error('no pin button');
  record((await button.getAttribute('title')) !== null, `the button says what it does (${await button.getAttribute('title')})`);

  const tab = (await page.title()).replace(/ - Orknux$/, '');
  await button.click();
  await page.waitForFunction((selector) => document.querySelectorAll(`[data-shell-footer] ${selector}`).length > 0, PINS, { timeout: 10_000 }).catch(() => undefined);
  await page.waitForTimeout(500);
  const pinned = await graphql('{ pagePins { id address title } }');
  const mine = pinned.pagePins.find((pin) => !before.has(pin.id));
  record(mine?.address === `/workspace/${WORKSPACE}/tools?pins-check=1`, `the pin keeps the whole address (${mine?.address})`);
  record(mine?.title === tab, `the pin is named as the page is (${mine?.title} / ${tab})`);

  const drawn = (await chips()).find((one) => one.id === mine?.id);
  record(drawn !== undefined && drawn.text === tab, `its chip is in the footer with the page's title (${drawn?.text})`);
  record(drawn?.current === true, 'the chip for the page open now is highlighted');
  record((await button.getAttribute('aria-pressed')) === 'true', 'the button says this page is pinned');

  const place = await page.evaluate(() => {
    const footer = document.querySelector('[data-shell-footer]').getBoundingClientRect();
    const attribution = document.querySelector('[data-shell-footer] p').getBoundingClientRect();
    const corner = document.querySelector('[data-testid="corner-buttons"]');
    // The client pills: the corner's buttons less Ask AI, which keeps a size of its own.
    const pill = corner === null ? null : [...corner.children].map((one) => one.getBoundingClientRect()).find((box) => box.height > 0 && box.height < 28);
    const pinButton = document.querySelector('[data-testid="footer-pin-button"]').getBoundingClientRect();
    return {
      footer: { left: footer.left, top: footer.top, bottom: footer.bottom },
      attributionLeft: attribution.left,
      attributionMiddle: (attribution.top + attribution.bottom) / 2,
      pillMiddle: pill === undefined || pill === null ? null : (pill.top + pill.bottom) / 2,
      buttonLeft: pinButton.left,
    };
  });
  console.log(JSON.stringify({ drawn, place }));
  record(drawn !== undefined && drawn.top >= place.footer.top && drawn.bottom <= place.footer.bottom, 'the chip is inside the footer strip');
  record(place.buttonLeft - place.footer.left < 40, `the pins start at the footer's left end (${Math.round(place.buttonLeft - place.footer.left)}px in)`);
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
} catch (error) {
  record(false, `the check could not go on: ${error instanceof Error ? error.message.split('\n')[0] : String(error)}`);
} finally {
  const now = await graphql('{ pagePins { id } }').catch(() => ({ pagePins: [] }));
  for (const pin of now.pagePins) {
    if (!before.has(pin.id)) await graphql('mutation ($id: ID!) { unpinPage(id: $id) { id } }', { id: pin.id }).catch(() => undefined);
  }
}

await finish(browser);
