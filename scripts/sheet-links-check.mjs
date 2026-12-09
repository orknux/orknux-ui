/**
 * Links in a sheet, as they are drawn and followed: an address alone in a
 * cell and a `=HYPERLINK` are drawn as links - underlined, in the link
 * colour, the HYPERLINK showing its words - and a cell of plain words is not;
 * a selected link adds nothing beside the formula bar, and Ctrl+click opens it
 * in a new tab, the hand showing over it; Ctrl+K opens Insert link, which writes a link with words of
 * its own, refuses an address that is not a web or mail one, and opens again
 * on the link it wrote to take it away; an address typed into a cell is a
 * link the moment it is written; and all of it is drawn the same after a
 * reload, so it was saved.
 *
 * Read off the DOM: the cell's `data-link`, its computed line and colour, the
 * formula bar's neighbours, the cursor over a link, and the tab a Ctrl+click opens. The
 * addresses are `example.com`'s, answered by the check itself. Makes its own
 * sheet and removes it.
 */
import { BASE, WORKSPACE, open, record, finish, shot } from './suite/harness.mjs';

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 900 } });
await page.context().route(/^https:\/\/([a-z]+\.)?example\.(com|net|org)\//, (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<title>out</title>' }));

const cell = (address) => page.locator(`[data-testid="sheet-cell"][data-cell="${address}"]`);

/** How the cell at [address] is drawn, or null where none is. */
async function drawn(address) {
  if ((await cell(address).count()) === 0) return null;
  return cell(address).evaluate((one) => {
    const style = getComputedStyle(one);
    return { text: one.innerText.trim(), link: one.dataset.link ?? null, line: style.textDecorationLine, colour: style.color };
  });
}

async function becomes(address, wanted, within = 10_000) {
  const until = Date.now() + within;
  let seen = null;
  while (Date.now() < until) {
    seen = await drawn(address);
    if (seen !== null && wanted(seen)) return { ok: true, seen };
    await page.waitForTimeout(150);
  }
  return { ok: false, seen };
}

let made = null;
try {
  made = (
    await graphql(
      'mutation ($workspaceId: ID!, $workbook: String) { createSheet(workspaceId: $workspaceId, name: "Links check", workbook: $workbook) { id } }',
      {
        workspaceId: WORKSPACE,
        workbook: JSON.stringify({
          tabs: [
            {
              name: 'Sheet1',
              cells: {
                A1: 'https://example.com/a',
                A2: '=HYPERLINK("https://example.com/b","Docs")',
                A3: 'plain words',
                A4: 'www.example.org',
                A6: 'javascript:alert(1)',
              },
            },
          ],
        }),
      },
    )
  ).createSheet.id;

  await page.goto(`${BASE}/workspace/${WORKSPACE}/design/sheets/${made}`, { waitUntil: 'domcontentloaded' });
  await page.getByTestId('sheet-cells').waitFor({ timeout: 20_000 });
  await cell('A1').waitFor({ timeout: 15_000 });

  const grid = page.getByTestId('sheet-grid');
  const box = await page.getByTestId('sheet-cells').boundingBox();
  const centre = async (column, row) => {
    const head = await page.locator(`[data-testid="sheet-column-head"][data-column="${column}"]`).boundingBox();
    return { x: head.x + Math.min(40, head.width / 2), y: box.y + 24 * (row - 1) + 12 };
  };
  const clickCell = async (column, row, modifiers = []) => {
    const at = await centre(column, row);
    for (const key of modifiers) await page.keyboard.down(key);
    await page.mouse.click(at.x, at.y);
    for (const key of modifiers) await page.keyboard.up(key);
    if (modifiers.length === 0) await grid.focus();
  };

  const plain = await becomes('A3', (one) => one.text === 'plain words');
  const typedLink = await becomes('A1', (one) => one.link === 'https://example.com/a');
  record(
    typedLink.ok && typedLink.seen.line.includes('underline') && typedLink.seen.colour !== plain.seen?.colour,
    `an address alone in A1 is drawn as a link to it, underlined and coloured unlike plain words (${JSON.stringify(typedLink.seen)} vs ${JSON.stringify(plain.seen)})`,
  );
  record(plain.ok && plain.seen.link === null && !plain.seen.line.includes('underline'), `plain words in A3 are no link (${JSON.stringify(plain.seen)})`);
  const formula = await becomes('A2', (one) => one.text === 'Docs' && one.link === 'https://example.com/b');
  record(formula.ok && formula.seen.line.includes('underline'), `=HYPERLINK in A2 shows "Docs" as a link to its address (${JSON.stringify(formula.seen)})`);
  const www = await becomes('A4', (one) => one.link === 'https://www.example.org');
  record(www.ok && www.seen.text === 'www.example.org', `www.example.org in A4 leads to https://www.example.org and still says what was typed (${JSON.stringify(www.seen)})`);
  const script = await becomes('A6', (one) => one.text === 'javascript:alert(1)');
  record(script.ok && script.seen.link === null, `a javascript: address in A6 is no link (${JSON.stringify(script.seen)})`);

  // Selected, a link adds nothing beside the formula bar: what the cell holds is all it shows.
  await clickCell('A', 2);
  const bar = page.getByTestId('sheet-formula');
  const barRow = bar.locator('xpath=..');
  const linksBeside = await barRow.locator('a[href^="http"], a[href^="mailto:"]').count();
  record(
    (await bar.inputValue()) === '=HYPERLINK("https://example.com/b","Docs")' && linksBeside === 0,
    `A2 selected shows its formula in the bar and no link address beside it (${JSON.stringify({ formula: await bar.inputValue(), linksBeside })})`,
  );
  // With A1's link selected, a click on A2 below it selects A2 rather than opening anything.
  await clickCell('A', 1);
  const stray = page.context().waitForEvent('page', { timeout: 1_500 }).catch(() => null);
  await clickCell('A', 2);
  const strayTab = await stray;
  const address = await page.getByTestId('sheet-address').innerText();
  record(strayTab === null && address === 'A2', `with A1 selected, a click on A2 selects A2 and opens nothing (${JSON.stringify({ address, opened: strayTab?.url() ?? null })})`);
  await strayTab?.close();

  // The hand over a link, as anywhere a link is; and none over plain words.
  const cursorOver = async () => cell('A1').evaluate((one) => getComputedStyle(one).cursor);
  const a1 = await centre('A', 1);
  await page.mouse.move(a1.x, a1.y);
  const plainCursor = await cursorOver();
  await page.keyboard.down('Control');
  await page.mouse.move(a1.x + 2, a1.y);
  const heldCursor = await cursorOver();
  await page.keyboard.up('Control');
  const wordsCursor = await cell('A3').evaluate((one) => getComputedStyle(one).cursor);
  record(
    plainCursor === 'pointer' && heldCursor === 'pointer' && wordsCursor !== 'pointer',
    `over A1's link the hand shows, with Ctrl held or not, and not over plain words in A3 (${JSON.stringify({ plainCursor, heldCursor, wordsCursor })})`,
  );

  // Ctrl+click follows the link, into a tab of its own.
  const opened = page.context().waitForEvent('page', { timeout: 5_000 }).catch(() => null);
  await clickCell('A', 1, ['Control']);
  const tab = await opened;
  if (tab !== null) await tab.waitForLoadState('domcontentloaded').catch(() => undefined);
  record(tab?.url() === 'https://example.com/a', `Ctrl+click on A1 opens https://example.com/a in a new tab (${tab?.url() ?? 'nothing opened'})`);
  await tab?.close();
  await page.bringToFront();

  // Ctrl+K on A3: Insert link, an address without its scheme and words of its own.
  await clickCell('A', 3);
  await page.keyboard.press('Control+k');
  const dialog = page.getByTestId('sheet-link-dialog');
  const dialogOpen = await dialog.waitFor({ timeout: 5_000 }).then(() => true, () => false);
  record(dialogOpen, 'Ctrl+K on a cell opens Insert link');
  await page.getByTestId('sheet-link-address').fill('javascript:alert(1)');
  await page.getByTestId('sheet-link-save').click();
  const refused = await page.getByTestId('sheet-link-error').waitFor({ timeout: 3_000 }).then(() => true, () => false);
  record(refused, 'Insert link refuses a javascript: address, in words');
  await page.getByTestId('sheet-link-address').fill('example.net/x');
  await page.getByTestId('sheet-link-text').fill('Example');
  await page.getByTestId('sheet-link-save').click();
  const inserted = await becomes('A3', (one) => one.text === 'Example' && one.link === 'https://example.net/x');
  record(inserted.ok, `Insert link writes A3 as "Example", leading to https://example.net/x (${JSON.stringify(inserted.seen)})`);

  // Opened again it holds what it wrote, and takes it away leaving the words.
  await clickCell('A', 3);
  await page.getByTestId('sheet-link').click();
  await dialog.waitFor({ timeout: 5_000 });
  const reopened = { address: await page.getByTestId('sheet-link-address').inputValue(), text: await page.getByTestId('sheet-link-text').inputValue() };
  record(reopened.address === 'https://example.net/x' && reopened.text === 'Example', `the toolbar's link opens on what A3 holds (${JSON.stringify(reopened)})`);
  await page.getByTestId('sheet-link-remove').click();
  const removed = await becomes('A3', (one) => one.text === 'Example' && one.link === null);
  record(removed.ok, `Remove link leaves A3 saying "Example", leading nowhere (${JSON.stringify(removed.seen)})`);

  // An address typed into a cell is a link the moment it is written.
  await clickCell('A', 5);
  await page.keyboard.type('https://example.com/typed');
  await page.keyboard.press('Enter');
  const typed = await becomes('A5', (one) => one.link === 'https://example.com/typed', 1_000);
  record(typed.ok, `an address typed into A5 is drawn as a link at once (${JSON.stringify(typed.seen)})`);

  await page.getByTestId('sheet-unsaved').waitFor({ state: 'detached', timeout: 15_000 }).catch(() => undefined);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.getByTestId('sheet-cells').waitFor({ timeout: 15_000 });
  const after = {
    A2: await becomes('A2', (one) => one.text === 'Docs' && one.link === 'https://example.com/b'),
    A3: await becomes('A3', (one) => one.text === 'Example' && one.link === null),
    A5: await becomes('A5', (one) => one.link === 'https://example.com/typed'),
  };
  record(after.A2.ok && after.A3.ok && after.A5.ok, `after a reload A2 and A5 still lead where they did and A3 does not (${JSON.stringify(Object.fromEntries(Object.entries(after).map(([k, v]) => [k, v.seen])))})`);
  await clickCell('A', 2);
  await page.screenshot({ path: shot('sheet-links.png') });
} finally {
  if (made !== null) await graphql('mutation ($id: ID!) { deleteSheet(id: $id) }', { id: made }).catch(() => undefined);
}
await finish(browser);
