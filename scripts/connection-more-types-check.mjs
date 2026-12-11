/**
 * Add Connection says where more kinds of connection come from: under the
 * Type picker, an administrator gets a link to the plugin catalog, and
 * following it lands on Plugins with the Catalog tab open.
 *
 *   drawn   - the link is under the Type field, inside the dialog
 *   follows - clicking it closes the dialog and opens /admin/plugins?tab=catalog
 *
 * Signed in as the suite's administrator; nothing is written.
 */
import { BASE, WORKSPACE, open, record, finish } from './suite/harness.mjs';

const { browser, page } = await open({ viewport: { width: 1440, height: 1000 } });

await page.goto(`${BASE}/workspace/${WORKSPACE}/integrations`, { waitUntil: 'domcontentloaded' });
await page.locator('button', { hasText: /^\+ Add Connection$/ }).click();

const link = page.getByTestId('connection-more-types');
const shown = record(await link.waitFor({ timeout: 10_000 }).then(() => true, () => false), 'drawn: a link to more connection types in the dialog');
if (shown) {
  const where = await page.evaluate(() => {
    const type = document.getElementById('workspace-connection-type')?.getBoundingClientRect();
    const more = document.querySelector('[data-testid="connection-more-types"]').getBoundingClientRect();
    const dialog = document.querySelector('[data-testid="connection-more-types"]').closest('dialog, [role="dialog"]')?.getBoundingClientRect();
    return { below: type !== undefined && more.top >= type.bottom - 1 && more.top - type.bottom < 40, inside: dialog !== undefined && more.right <= dialog.right && more.left >= dialog.left };
  });
  record(where.below, `drawn: right under the Type picker (${JSON.stringify(where)})`);
  record(where.inside, `drawn: inside the dialog (${JSON.stringify(where)})`);
  record((await link.innerText()).includes('connection types'), `drawn: it says what it is for (${await link.innerText()})`);

  await link.click();
  await page.waitForURL(/\/admin\/plugins\?tab=catalog/, { timeout: 10_000 }).catch(() => {});
  record(/\/admin\/plugins\?tab=catalog/.test(page.url()), `follows: on Plugins, Catalog tab (${page.url()})`);
  // The dialog closes a render after the address changes, so it is waited out rather than counted on the spot.
  const closed = await page.getByTestId('connection-more-types').waitFor({ state: 'detached', timeout: 5_000 }).then(() => true, () => false);
  record(closed, 'follows: the dialog is gone');
}

await finish(browser);
