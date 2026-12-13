/**
 * The interface on a phone: every page fits the window, and nothing is drawn on top of anything.
 *
 * The report was a screenshot from Brave on Android, 412 CSS pixels wide, of
 * /admin: the top bar's workspace picker, six section links, the search, the bell
 * and the account block all painted over one another and off the right edge; the
 * admin menu taking two thirds of the width and the page squeezed into a clipped
 * strip beside it; the footer's pills larger than the strip and hanging off its
 * left end. Nothing about it was a single page's fault - it was the shell, drawn
 * at a width it had never been given.
 *
 * So this measures the shell on the pages most used, at a phone's size with touch:
 *
 *   - the document does not scroll sideways, and nothing in the top bar or the
 *     footer reaches outside the window;
 *   - no two things in the top bar overlap;
 *   - the page's own content has the width - at least 90% of the window;
 *   - the page's menu is a drawer: closed when the page opens, opened by the
 *     shell's menu button, and closed again by choosing somewhere in it;
 *   - the footer and the corner buttons fit inside the window.
 *
 * And the sign-in page, signed out, fits the window too.
 */
import { BASE, WORKSPACE, open, record, finish, shot } from './suite/harness.mjs';

const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };

const { browser, page, graphql } = await open({ viewport: PHONE.viewport, context: PHONE });

/* ------------------------------------------------------------ measuring */

/** Everything this check reads off one page, in one evaluate. */
function measure() {
  const width = window.innerWidth;
  const visible = (element) => {
    const box = element.getBoundingClientRect();
    if (box.width < 1 || box.height < 1) return false;
    const style = getComputedStyle(element);
    return style.visibility !== 'hidden' && style.display !== 'none' && Number(style.opacity) > 0.01;
  };
  const rect = (element) => {
    const box = element.getBoundingClientRect();
    return { left: Math.round(box.left), right: Math.round(box.right), top: Math.round(box.top), bottom: Math.round(box.bottom), width: Math.round(box.width) };
  };
  const label = (element) =>
    (element.getAttribute('aria-label') ?? element.getAttribute('title') ?? element.textContent ?? element.tagName).trim().replace(/\s+/g, ' ').slice(0, 30);

  const header = document.querySelector('header');
  // The things in the bar a person aims at; one inside another is one target, so only the outermost count.
  const targets = header === null ? [] : [...header.querySelectorAll('a, button, input, select, [role="combobox"]')].filter(visible);
  const outer = targets.filter((one) => !targets.some((other) => other !== one && other.contains(one)));
  const overlaps = [];
  for (let i = 0; i < outer.length; i += 1) {
    for (let j = i + 1; j < outer.length; j += 1) {
      const a = outer[i].getBoundingClientRect();
      const b = outer[j].getBoundingClientRect();
      const x = Math.min(a.right, b.right) - Math.max(a.left, b.left);
      const y = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      if (x > 1 && y > 1) overlaps.push(`${label(outer[i])} / ${label(outer[j])}`);
    }
  }
  const outside = (elements) =>
    elements.filter(visible).filter((one) => {
      const box = one.getBoundingClientRect();
      return box.left < -1 || box.right > width + 1;
    }).map((one) => `${label(one)} ${Math.round(box(one).left)}..${Math.round(box(one).right)}`);
  const box = (one) => one.getBoundingClientRect();

  const footer = document.querySelector('[data-shell-footer]');
  const corner = document.querySelector('[data-testid="corner-buttons"]');
  const footerParts = [footer, corner, ...(footer?.querySelectorAll('a, button, span') ?? []), ...(corner?.querySelectorAll('a, button') ?? [])].filter(
    (one) => one !== null,
  );
  const main = document.querySelector('main');
  const sidebar = document.querySelector('[data-shell-sidebar]');
  const sidebarOnScreen = sidebar !== null && visible(sidebar) && box(sidebar).right > 8 && box(sidebar).left < width - 8;

  return {
    width,
    scrollWidth: document.scrollingElement.scrollWidth,
    headerOutside: outside(outer),
    overlaps,
    footerOutside: outside(footerParts),
    cornerHeight: corner === null ? 0 : Math.round(box(corner).height),
    main: main === null ? null : rect(main),
    sidebar: sidebar === null ? null : rect(sidebar),
    sidebarOnScreen,
  };
}

/** The ordinary assertions, for one page. */
async function check(name, path, ready) {
  await page.goto(`${BASE}${path}`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector(ready ?? 'main', { timeout: 25_000 }).catch(() => undefined);
  await page.waitForTimeout(1200);
  await page.screenshot({ path: shot(`mobile-${name}.png`) });
  const m = await page.evaluate(measure);

  record(m.scrollWidth <= m.width, `${name}: the page does not scroll sideways (${m.scrollWidth} <= ${m.width})`);
  record(m.headerOutside.length === 0, `${name}: everything in the top bar is inside the window${m.headerOutside.length ? ` (${m.headerOutside.join('; ')})` : ''}`);
  record(m.overlaps.length === 0, `${name}: nothing in the top bar overlaps${m.overlaps.length ? ` (${m.overlaps.join('; ')})` : ''}`);
  record(
    m.main !== null && m.main.width >= 0.9 * m.width && m.main.left >= -1 && m.main.right <= m.width + 1,
    `${name}: the content has the window's width (${m.main?.left}..${m.main?.right} of ${m.width})`,
  );
  record(!m.sidebarOnScreen, `${name}: the menu is not open over the page when it arrives`);
  record(m.footerOutside.length === 0, `${name}: the footer and the corner buttons fit the window${m.footerOutside.length ? ` (${m.footerOutside.join('; ')})` : ''}`);
  record(m.cornerHeight <= 44, `${name}: the corner buttons are one small row (${m.cornerHeight}px high, at most 44)`);
  return m;
}

/* ------------------------------------------------------------ the pages */

/* A channel to open: the workspace's own if it has one, otherwise one made for this run and deleted at the end. */
let channel = await graphql('query ($w: ID!) { groupChats(workspaceId: $w) { id } }', { w: WORKSPACE })
  .then((answer) => answer.groupChats[0]?.id ?? null)
  .catch(() => null);
let madeChannel = null;
if (channel === null) {
  madeChannel = await graphql('mutation ($input: CreateGroupChatInput!) { createGroupChat(input: $input) { id } }', {
    input: { workspaceId: WORKSPACE, title: `zzMobileCheck ${Date.now()}` },
  })
    .then((answer) => answer.createGroupChat.id)
    .catch(() => null);
  channel = madeChannel;
}

await check('admin', '/admin');

/* The admin menu, as a drawer: opened by the shell's button, closed by going somewhere. */
const menuButton = page.locator('[data-testid="shell-menu-button"]');
const hasButton = (await menuButton.count()) === 1 && (await menuButton.isVisible());
record(hasButton, 'admin: the top bar has a menu button');
if (hasButton) {
  await menuButton.click();
  await page.waitForTimeout(500);
  await page.screenshot({ path: shot('mobile-admin-drawer.png') });
  const opened = await page.evaluate(measure);
  record(opened.sidebarOnScreen && opened.sidebar.left >= -1, `admin: the button opens the menu on screen (${opened.sidebar?.left}..${opened.sidebar?.right})`);
  record(opened.scrollWidth <= opened.width, 'admin: and the open menu does not widen the page');
  const sections = await page.locator('[data-testid="drawer-sections"] a').count();
  record(sections >= 3, `admin: the open menu also lists the sections the top bar no longer has room for (${sections})`);
  const users = page.locator('[data-shell-sidebar] a[href="/admin/users"]');
  if ((await users.count()) > 0) {
    await users.first().click();
    await page.waitForURL(/\/admin\/users/, { timeout: 10_000 }).catch(() => undefined);
    await page.waitForTimeout(600);
    const after = await page.evaluate(measure);
    record(page.url().endsWith('/admin/users'), 'admin: choosing Users in the menu goes there');
    record(!after.sidebarOnScreen, 'admin: and the menu closes behind it');
  } else {
    record(false, 'admin: the open menu has a Users link');
  }
}

await check('chat', '/chat', '[data-testid="chat-composer"], textarea');
if (channel !== null) await check('channel', `/chat/group/${channel}`, 'textarea');
else console.log('SKIP: no channel could be opened or made in this workspace');
await check('feeds', `/workspace/${WORKSPACE}/explore/feeds`);

/* An article covers the list, and Back puts the list back. */
const opener = page.locator('[data-testid="feed-row-open"]');
if ((await opener.count()) > 0) {
  await opener.first().click();
  await page.waitForSelector('[data-testid="feed-reader"]', { timeout: 10_000 }).catch(() => undefined);
}
if ((await page.locator('[data-testid="feed-reader"]').count()) > 0) {
  await page.waitForTimeout(500);
  await page.screenshot({ path: shot('mobile-feeds-article.png') });
  const reader = await page.locator('[data-testid="feed-reader"]').boundingBox();
  record(reader !== null && reader.x <= 1 && reader.width >= PHONE.viewport.width - 2, `feeds: an article opens over the whole window (${reader?.x}, ${reader?.width})`);
  const back = page.locator('[data-testid="feed-reader-back"]');
  record(await back.isVisible(), 'feeds: and has a Back button');
  await back.click();
  await page.waitForTimeout(400);
  record((await page.locator('[data-testid="feed-reader"]').count()) === 0, 'feeds: which closes it, back to the list');
} else {
  console.log('SKIP: no feed entry to open');
}
await check('agents', `/workspace/${WORKSPACE}/agents`);
await check('workflows', `/workspace/${WORKSPACE}`);
await check('admin-users', '/admin/users');

/* The narrowest phone and a wider one: the top bar still fits, nothing overlaps, nothing scrolls sideways. */
for (const width of [360, 412]) {
  await page.setViewportSize({ width, height: 800 });
  await page.goto(`${BASE}/admin`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('main', { timeout: 25_000 }).catch(() => undefined);
  await page.waitForTimeout(1200);
  const m = await page.evaluate(measure);
  record(
    m.scrollWidth <= m.width && m.headerOutside.length === 0 && m.overlaps.length === 0 && m.footerOutside.length === 0,
    `admin at ${width}px: fits, and nothing overlaps (${[m.scrollWidth, ...m.headerOutside, ...m.overlaps, ...m.footerOutside].join('; ')})`,
  );
}

if (madeChannel !== null) {
  await graphql('mutation ($id: ID!) { deleteGroupChat(id: $id) }', { id: madeChannel }).catch(() => undefined);
}

/* ------------------------------------------------------------ signed out */

const outside = await browser.newContext({ ...PHONE, storageState: { cookies: [], origins: [] } });
const signedOut = await outside.newPage();
await signedOut.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' });
await signedOut.waitForSelector('input[type="password"]', { timeout: 20_000 }).catch(() => undefined);
await signedOut.waitForTimeout(800);
await signedOut.screenshot({ path: shot('mobile-login.png') });
const login = await signedOut.evaluate(() => {
  const inputs = [...document.querySelectorAll('input, button')].map((one) => one.getBoundingClientRect()).filter((box) => box.width > 0);
  return {
    width: window.innerWidth,
    scrollWidth: document.scrollingElement.scrollWidth,
    outside: inputs.filter((box) => box.left < -1 || box.right > window.innerWidth + 1).length,
  };
});
record(login.scrollWidth <= login.width, `login: the page does not scroll sideways (${login.scrollWidth} <= ${login.width})`);
record(login.outside === 0, `login: every field and button is inside the window (${login.outside} outside)`);

await finish(browser);
