/**
 * Board sticky header (#493): scrolling down a tall board keeps the header
 * (title, tabs, search and buttons) pinned to the top of the scroll viewport
 * at 1280, 1600 and phone (390) widths.
 *
 * Measured off what is drawn.
 */
import { WORKSPACE, BASE, open, record, finish } from './suite/harness.mjs';

const tag = `StickyCheck ${Date.now()}`;
const made = [];
let board = null;
const { browser, page, graphql } = await open({ viewport: { width: 1280, height: 800 } });

try {
  const { createIssueBoard } = await graphql(
    'mutation($w: ID!, $n: String!, $q: String!) { createIssueBoard(workspaceId: $w, name: $n, query: $q) { id } }',
    { w: WORKSPACE, n: tag, q: `title ~ "${tag}"` },
  );
  board = createIssueBoard;
  for (let i = 0; i < 18; i++) {
    const { createIssue } = await graphql(
      'mutation($w: ID!, $t: String!, $d: String!) { createIssue(input: { workspaceId: $w, title: $t, description: $d }) { id } }',
      { w: WORKSPACE, t: `${tag} card ${i + 1}`, d: 'filler to make the board taller than the viewport' },
    );
    made.push(createIssue.id);
  }

  for (const vp of [
    { name: '1280', width: 1280, height: 800 },
    { name: '1600', width: 1600, height: 900 },
    { name: '390', width: 390, height: 844 },
  ]) {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await page.goto(`${BASE}/workspace/${WORKSPACE}/issues/boards?board=${board.id}`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction((want) => document.querySelectorAll('[data-board-card]').length >= want, 18, { timeout: 20_000 });
    await page.waitForTimeout(300);

    const before = await page.evaluate(() => {
      const main = document.querySelector('main');
      const header = document.querySelector('[data-testid="board-header"]');
      const hRect = header.getBoundingClientRect();
      const mRect = main.getBoundingClientRect();
      return {
        headerTop: Math.round(hRect.top),
        mainTop: Math.round(mRect.top),
        scrollHeight: main.scrollHeight,
        clientHeight: main.clientHeight,
      };
    });
    await page.evaluate(() => {
      const main = document.querySelector('main');
      main.scrollTop = Math.min(main.scrollHeight, 600);
    });
    await page.waitForTimeout(250);
    const after = await page.evaluate(() => {
      const main = document.querySelector('main');
      const projectHeader = document.querySelector('[data-testid="project-header"]');
      const header = document.querySelector('[data-testid="board-header"]');
      const title = document.querySelector('[data-testid="board-title"]');
      const search = document.querySelector('[data-testid="board-search"]');
      const pRect = projectHeader?.getBoundingClientRect();
      const hRect = header.getBoundingClientRect();
      const mRect = main.getBoundingClientRect();
      const tRect = title?.getBoundingClientRect();
      const sRect = search?.getBoundingClientRect();
      return {
        scrollTop: Math.round(main.scrollTop),
        projectHeaderTop: pRect ? Math.round(pRect.top) : null,
        projectHeaderBottom: pRect ? Math.round(pRect.bottom) : null,
        headerTop: Math.round(hRect.top),
        headerBottom: Math.round(hRect.bottom),
        mainTop: Math.round(mRect.top),
        titleVisible: tRect !== undefined && tRect.top >= hRect.top - 1 && tRect.bottom <= hRect.bottom + 1,
        searchVisible: sRect !== undefined && sRect.top >= hRect.top - 1 && sRect.bottom <= hRect.bottom + 1,
      };
    });
    const stackedUnder = after.projectHeaderBottom !== null
      ? Math.abs(after.projectHeaderTop - after.mainTop) <= 2 && Math.abs(after.headerTop - after.projectHeaderBottom) <= 2
      : Math.abs(after.headerTop - after.mainTop) <= 2;
    record(
      after.scrollTop > 100 && stackedUnder && after.titleVisible && after.searchVisible,
      `${vp.name}: scrolling ${after.scrollTop}px keeps project and board headers pinned cleanly with title & search visible (${JSON.stringify({ before, after })})`,
    );
  }
} finally {
  for (const id of made) await graphql('mutation($id: ID!) { deleteIssue(id: $id) }', { id }).catch(() => undefined);
  if (board !== null) await graphql('mutation($id: ID!) { deleteIssueBoard(id: $id) }', { id: board.id }).catch(() => undefined);
  await finish(browser);
}
