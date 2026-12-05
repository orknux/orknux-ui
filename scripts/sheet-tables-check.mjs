/**
 * Tables in a sheet, as they are drawn: Format as table on one cell takes the
 * filled block round it and draws its header in the style's colour, bold, in
 * light ink, its first body row tinted and the next not, and an outline round
 * it; the freeze it offers keeps row 1 at the top of the grid after the grid
 * is scrolled down; Sort Z to A on a header's button puts the highest score in
 * the first body row; Ctrl+F opens the sheet's find box, which counts the
 * matches, moves the selection to the second on Enter with that cell in view,
 * and closes on Escape; unticking two values in a header's filter hides their
 * rows, the row numbers showing the gap; all of it is still drawn after a
 * reload; and a cell written through the API while the editor is open is
 * drawn after Refresh, without a reload.
 *
 * The live room is cut off for the whole check, so the Refresh is the only
 * way the cell written through the API can reach the screen. Read off the DOM
 * with getComputedStyle and getBoundingClientRect. Makes its own sheet and
 * removes it.
 */
import { BASE, WORKSPACE, open, record, finish, shot } from './suite/harness.mjs';

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 900 } });

// Nothing arrives from the live room: what the API writes reaches the editor through Refresh or not at all.
await page.route('**/api/live/**', (route) => route.abort());

const COUNTRIES = ['Poland', 'Spain', 'Italy'];
const ROWS = 60;
const cells = { A1: 'Name', B1: 'Country', C1: 'Score' };
const scores = [];
for (let at = 1; at <= ROWS; at++) {
  cells[`A${at + 1}`] = `Person ${String(at).padStart(2, '0')}`;
  cells[`B${at + 1}`] = COUNTRIES[(at - 1) % 3];
  const score = (at * 37) % 101;
  cells[`C${at + 1}`] = String(score);
  scores.push(score);
}

/** The cell at [address] as the scrolling grid draws it - the first, as a frozen pane draws its own copy after it. */
const cell = (address) => page.locator(`[data-testid="sheet-cells"] [data-testid="sheet-cell"][data-cell="${address}"]`);

async function drawn(locator) {
  if ((await locator.count()) === 0) return null;
  return locator.first().evaluate((one) => {
    const style = getComputedStyle(one);
    const box = one.getBoundingClientRect();
    return { text: one.firstChild?.textContent?.trim() ?? '', weight: style.fontWeight, background: style.backgroundColor, colour: style.color, top: box.top, bottom: box.bottom };
  });
}

async function becomes(read, wanted, within = 10_000) {
  const until = Date.now() + within;
  let seen = null;
  while (Date.now() < until) {
    seen = await read();
    if (seen !== null && wanted(seen)) return { ok: true, seen };
    await page.waitForTimeout(150);
  }
  return { ok: false, seen };
}

let made = null;
try {
  made = (
    await graphql(
      'mutation ($workspaceId: ID!, $workbook: String) { createSheet(workspaceId: $workspaceId, name: "Tables check", workbook: $workbook) { id } }',
      { workspaceId: WORKSPACE, workbook: JSON.stringify({ tabs: [{ name: 'Sheet1', cells }] }) },
    )
  ).createSheet.id;

  await page.goto(`${BASE}/workspace/${WORKSPACE}/design/sheets/${made}`, { waitUntil: 'domcontentloaded' });
  await page.getByTestId('sheet-cells').waitFor({ timeout: 20_000 });
  await cell('A1').waitFor({ timeout: 15_000 });
  const grid = page.getByTestId('sheet-grid');
  const scroller = page.getByTestId('sheet-cells');
  /** A press on a cell by where it is drawn, with the grid unscrolled: an empty cell has no element to press. */
  const clickCell = async (column, row) => {
    const head = await page.locator(`[data-testid="sheet-column-head"][data-column="${column}"]`).boundingBox();
    const box = await scroller.boundingBox();
    await page.mouse.click(head.x + head.width / 2, box.y + 24 * (row - 1) + 12);
    await grid.focus();
  };

  // One cell selected: Format as table takes the block round it.
  await cell('B5').click();
  await page.getByTestId('sheet-table').click();
  await page.getByTestId('sheet-table-style-blue').click();
  record((await page.getByTestId('sheet-address').innerText()) === 'A1:C61', `Format as table on B5 takes A1:C61 (${await page.getByTestId('sheet-address').innerText()})`);

  const header = await becomes(() => drawn(cell('A1')), (one) => one.background === 'rgb(68, 114, 196)');
  record(header.ok, `the header is drawn in the blue style's colour (${header.seen?.background})`);
  record(header.seen !== null && Number(header.seen.weight) >= 700, `bold (${header.seen?.weight})`);
  record(header.seen?.colour === 'rgb(245, 245, 247)', `in light ink, which reads on it (${header.seen?.colour})`);
  const first = await drawn(cell('A2'));
  const second = await drawn(cell('A3'));
  record(first !== null && /^rgba\(68, 114, 196, 0\.2\d*\)$/.test(first.background), `the first body row is tinted with it (${first?.background})`);
  record(second !== null && second.background === 'rgba(0, 0, 0, 0)', `and the next is not, so the rows are banded (${second?.background})`);
  record((await page.locator('[data-testid="sheet-cells"] [data-testid="sheet-table-outline"]').count()) === 1, 'and the table has an outline');

  // A header at the top is offered a freeze; taken, row 1 stays at the top of the grid when it scrolls.
  await page.getByTestId('sheet-freeze-offer').waitFor({ timeout: 5_000 });
  await page.getByTestId('sheet-freeze-offer-yes').click();
  await page.getByTestId('sheet-frozen-top').waitFor({ timeout: 5_000 });
  await scroller.evaluate((one) => {
    one.scrollTop = 600;
  });
  await page.waitForTimeout(300);
  const gridTop = (await scroller.boundingBox()).y;
  const frozenA1 = await drawn(page.locator('[data-testid="sheet-frozen-top"] [data-cell="A1"]'));
  record(frozenA1 !== null && Math.abs(frozenA1.top - gridTop) <= 2, `scrolled 600px down, A1 is still drawn at the top of the grid (${frozenA1?.top} against ${gridTop})`);
  record(frozenA1?.text === 'Name', `and reads Name (${frozenA1?.text})`);
  const scrolledA1 = await drawn(cell('A1'));
  record(scrolledA1 === null || scrolledA1.bottom <= gridTop + 1, 'while the grid under it has scrolled A1 away');
  await page.screenshot({ path: shot('sheet-tables-frozen.png') });
  await scroller.evaluate((one) => {
    one.scrollTop = 0;
  });
  await page.waitForTimeout(200);

  // Sort Z to A on Score: the highest score is in the first body row.
  await page.locator('[data-testid="sheet-frozen-top"] [data-testid="sheet-filter-button"][data-column="C"]').click();
  await page.getByTestId('sheet-sort-descending').click();
  const highest = String(Math.max(...scores));
  const sorted = await becomes(() => drawn(cell('C2')), (one) => one.text === highest);
  record(sorted.ok, `Sort Z to A on Score puts ${highest} in C2 (${sorted.seen?.text})`);
  const lowest = String(Math.min(...scores));
  // Row 61 brought into view: the grid draws only the rows on screen.
  await scroller.evaluate((one) => {
    one.scrollTop = 24 * 45;
  });
  const last = await becomes(() => drawn(cell('C61')), (one) => one.text === lowest);
  record(last.ok, `and ${lowest} in C61 (${last.seen?.text})`);
  await scroller.evaluate((one) => {
    one.scrollTop = 0;
  });
  await page.waitForTimeout(200);

  // Ctrl+F: the find box counts the matches, Enter goes to the second, Escape closes it.
  await clickCell('E', 3);
  await page.keyboard.press('Control+f');
  const findBox = page.getByTestId('sheet-find-input');
  await findBox.waitFor({ timeout: 5_000 });
  record(await findBox.evaluate((one) => one === document.activeElement), 'Ctrl+F opens the find box with the cursor in it');
  await findBox.fill('poland');
  const counted = await becomes(async () => page.getByTestId('sheet-find-count').innerText(), (said) => said === '1 of 20');
  record(counted.ok, `typing poland counts 20 matches (${counted.seen})`);
  const firstMatch = await page.getByTestId('sheet-address').innerText();
  await page.keyboard.press('Enter');
  const moved = await becomes(async () => page.getByTestId('sheet-find-count').innerText(), (said) => said === '2 of 20');
  record(moved.ok, `Enter goes to the second (${moved.seen})`);
  const secondMatch = await page.getByTestId('sheet-address').innerText();
  record(secondMatch !== firstMatch && /^B\d+$/.test(secondMatch), `and selects it (${firstMatch} then ${secondMatch})`);
  const shownMatch = await drawn(cell(secondMatch));
  const gridBox = await scroller.boundingBox();
  record(
    shownMatch !== null && shownMatch.text === 'Poland' && shownMatch.top >= gridBox.y && shownMatch.bottom <= gridBox.y + gridBox.height,
    `with ${secondMatch} drawn, reading Poland, inside the grid (${JSON.stringify(shownMatch)})`,
  );
  await page.screenshot({ path: shot('sheet-tables-find.png') });
  await page.keyboard.press('Escape');
  await findBox.waitFor({ state: 'detached', timeout: 5_000 });
  record(await grid.evaluate((one) => one === document.activeElement), 'Escape closes it and the grid has the keys again');

  // Filter Country to Poland: the Spain and Italy rows are not drawn, and the row numbers show the gap.
  await page.locator('[data-testid="sheet-frozen-top"] [data-testid="sheet-filter-button"][data-column="B"]').click();
  await page.locator('[data-testid="sheet-filter-value"][data-value="Spain"]').click();
  await page.locator('[data-testid="sheet-filter-value"][data-value="Italy"]').click();
  await page.screenshot({ path: shot('sheet-tables-filter-menu.png') });
  await clickCell('E', 3);
  const filtered = await becomes(
    () => page.locator('[data-testid="sheet-cells"] [data-testid="sheet-cell"][data-cell^="B"]').allInnerTexts(),
    (texts) => texts.length > 1 && !texts.some((one) => one.includes('Spain') || one.includes('Italy')),
  );
  record(filtered.ok, `filtered to Poland, no Spain or Italy row is drawn (${filtered.seen?.length} B cells drawn)`);
  const numbers = (await page.locator('[data-testid="sheet-row-head"]').evaluateAll((heads) => heads.map((one) => Number(one.dataset.row)))).sort((a, b) => a - b);
  record(numbers.some((one, at) => at > 0 && one - numbers[at - 1] > 1), `and the row numbers skip the hidden rows (${numbers.slice(0, 8).join(', ')}...)`);
  record((await page.locator('[data-testid="sheet-filter-button"][data-column="B"]').first().innerText()).includes('⏷'), "and B's button shows it is filtered");
  await page.screenshot({ path: shot('sheet-tables-filtered.png') });

  // Saved by itself, and drawn the same after a reload.
  await page.getByTestId('sheet-unsaved').waitFor({ state: 'detached', timeout: 15_000 }).catch(() => undefined);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await scroller.waitFor({ timeout: 15_000 });
  const again = await becomes(() => drawn(cell('A1')), (one) => one.background === 'rgb(68, 114, 196)');
  record(again.ok, `after a reload the header is still drawn blue (${again.seen?.background})`);
  record((await page.getByTestId('sheet-frozen-top').count()) === 1, 'and row 1 is still frozen');
  const stillFiltered = await page.locator('[data-testid="sheet-cells"] [data-testid="sheet-cell"][data-cell^="B"]').allInnerTexts();
  record(stillFiltered.length > 1 && !stillFiltered.some((one) => one.includes('Spain')), 'and the filter is still on');
  // C2 is in a row the filter may hide, so the sort is read off the saved sheet.
  const saved = JSON.parse((await graphql('query ($id: ID!) { sheet(id: $id) { workbook } }', { id: made })).sheet.workbook);
  record(saved.tabs[0].cells.C2 === highest, `and the sort was saved: C2 holds ${saved.tabs[0].cells.C2}`);

  // Written through the API while the editor is open, and drawn after Refresh, without a reload.
  const { sheet } = await graphql('query ($id: ID!) { sheet(id: $id) { revision workbook } }', { id: made });
  const workbook = JSON.parse(sheet.workbook);
  workbook.tabs[0].cells.E1 = 'From an agent';
  await graphql('mutation ($id: ID!, $workbook: String!, $revision: Int) { saveSheet(id: $id, workbook: $workbook, revision: $revision) { revision } }', {
    id: made,
    workbook: JSON.stringify(workbook),
    revision: sheet.revision,
  });
  await page.waitForTimeout(1_000);
  record((await cell('E1').count()) === 0, 'with the live room cut off, the cell written through the API is not drawn by itself');
  const refresh = page.getByTestId('sheet-refresh');
  const drawnAs = await refresh.evaluate((el) => {
    const img = el.querySelector('img');
    return { label: el.getAttribute('aria-label'), text: el.textContent.trim(), icon: !!img && img.complete && img.naturalWidth > 0, width: Math.round(el.getBoundingClientRect().width) };
  });
  record(drawnAs.label === 'Refresh' && drawnAs.icon && drawnAs.text === '' && drawnAs.width < 48,
    `the toolbar has Refresh, as an icon (${JSON.stringify(drawnAs)})`);
  await refresh.click();
  const fresh = await becomes(() => drawn(cell('E1')), (one) => one.text === 'From an agent');
  record(fresh.ok, `after Refresh, E1 is drawn as the API wrote it (${fresh.seen?.text})`);
  // The table menu, open on a cell of the table, for the look of it.
  await clickCell('A', 1);
  await page.getByTestId('sheet-table').click();
  await page.getByTestId('sheet-table-menu').waitFor({ timeout: 5_000 });
  await page.screenshot({ path: shot('sheet-tables.png') });
} finally {
  if (made !== null) await graphql('mutation ($id: ID!) { deleteSheet(id: $id) }', { id: made }).catch(() => undefined);
}
await finish(browser);
