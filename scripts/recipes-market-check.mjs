/**
 * Official recipes from orknux.ai, on Admin -> Boxes -> Recipes.
 *
 * The dialog is opened from the page, searched, a recipe read in its preview
 * with what it requires, and installed into the catalog picked there; the copy
 * is then on the page wearing its orknux.ai badge. orknux.ai publishing a newer
 * version is an Update on the card, and pressing it leaves the card current.
 * An orknux.ai that cannot be reached is said in words in the dialog, and Try
 * again answers once it is back.
 *
 * Needs a server pointed at `scripts/suite/recipes-stub.py` with
 * ORKNUX_MARKETPLACE_URL (and some ORKNUX_INSTALL_KEY), and ORKNUX_RECIPES_STUB
 * set to the stub as this script reaches it. Removes the recipe it installed,
 * sweeping one a killed run left behind.
 */
import { BASE, open, record, finish, shot } from './suite/harness.mjs';

const STUB = process.env.ORKNUX_RECIPES_STUB ?? 'http://localhost:8232';
const SLUG = 'chromium-in-a-box';

const stub = async (what) => {
  const answer = await fetch(`${STUB}/${what}`, { method: 'POST' });
  if (!answer.ok) throw new Error(`the stub answered ${answer.status} to ${what}`);
};

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 1000 } });

const sweep = async () => {
  // A server from before orknux.ai's recipes has no marketSlug, and nothing to sweep.
  const all = await graphql('query { boxRecipes { id marketSlug } }').then((d) => d.boxRecipes, () => []);
  for (const one of all.filter((r) => r.marketSlug !== null)) {
    await graphql('mutation ($id: ID!) { deleteBoxRecipe(id: $id) }', { id: one.id });
  }
};
await sweep();
await stub('reset');

const dialog = page.locator('[data-testid="market-recipes-dialog"]');

await page.goto(`${BASE}/admin/recipes`);
await page.locator('[data-recipe-market-open]').click({ timeout: 20_000 });
await dialog.locator(`[data-market-recipe="${SLUG}"]`).waitFor({ timeout: 15_000 });
record(await dialog.isVisible(), 'From orknux.ai opens the dialog with orknux.ai\'s recipes listed');

const titles = await dialog.locator('[data-market-recipe]').allInnerTexts();
record(titles.length === 2, `both recipes listed (${titles.length})`);

await dialog.locator(`[data-market-recipe="${SLUG}"]`).click();
const preview = dialog.locator(`[data-market-preview="${SLUG}"]`);
const requires = await preview.locator('[data-market-requires]').innerText();
record(requires.includes('orknux/orkbox-playwright:latest'), `the preview says what it requires: ${requires.replace(/\s+/g, ' ')}`);
record((await preview.locator('h1').count()) === 1, 'the preview draws the markdown, a heading as a heading');

// A kind the interface does not know is said as it came.
await dialog.locator('[data-market-recipe="docker-before-tests"]').click();
const other = await dialog.locator('[data-market-preview="docker-before-tests"] [data-market-requires]').innerText();
record(other.includes('gpu: any'), `an unknown requirement kind is shown as kind: value (${other.replace(/\s+/g, ' ')})`);

// Searched on orknux.ai's side.
await dialog.locator('[data-market-search]').fill('chromium');
await page.waitForFunction(() => document.querySelectorAll('[data-market-recipe]').length === 1, null, { timeout: 10_000 });
record(true, 'a search narrows the list to what matches');

const general = await dialog.locator('[data-market-catalog]').inputValue();
const generalName = await dialog.locator('[data-market-catalog] option:checked').innerText();
record(general !== '' && generalName === 'General', `the catalog to install into defaults to ${generalName}`);

await preview.locator(`[data-market-install="${SLUG}"]`).click();
await preview.locator(`[data-market-installed="${SLUG}"]`).waitFor({ timeout: 15_000 });
record(true, 'Install turns into Installed in the catalog');
await page.screenshot({ path: shot('recipes-market-dialog.png') });

await dialog.getByRole('button', { name: 'Close' }).click();
const badge = page.locator(`[data-recipe-market="${SLUG}"]`);
await badge.waitFor({ timeout: 10_000 });
record((await badge.innerText()).trim() === 'orknux.ai', 'the installed recipe is on the page with its orknux.ai badge');
const box = await badge.boundingBox();
record(box !== null && box.width > 0 && box.height > 0, `the badge is drawn (${box?.width}x${box?.height})`);
record((await page.locator(`[data-recipe-update="${SLUG}"]`).count()) === 0, 'no Update while the copy is current');

// orknux.ai publishes version 2.
await stub('bump');
await page.reload();
const update = page.locator(`[data-recipe-update="${SLUG}"]`);
await update.waitFor({ timeout: 15_000 });
record(true, 'a newer version on orknux.ai is Update available on the card');
await page.screenshot({ path: shot('recipes-market-badge.png') });
await update.click();
await page.waitForFunction((slug) => document.querySelector(`[data-recipe-update="${slug}"]`) === null, SLUG, { timeout: 15_000 });
const after = (await graphql('query { boxRecipes { marketSlug marketVersion } }')).boxRecipes.find((r) => r.marketSlug === SLUG);
record(after?.marketVersion === 2, `Update pulls version 2 (${after?.marketVersion}) and the button goes`);

// orknux.ai down: said, and Try again once it is back.
await stub('down');
await page.locator('[data-recipe-market-open]').click();
const down = dialog.locator('[data-market-down]');
await down.waitFor({ timeout: 15_000 });
const said = await down.innerText();
record(said.includes('cannot be reached'), `an unreachable orknux.ai is said in words: ${said.split('\n')[0]}`);
await page.screenshot({ path: shot('recipes-market-down.png') });
await stub('up');
await dialog.locator('[data-market-retry]').click();
await dialog.locator(`[data-market-recipe="${SLUG}"]`).waitFor({ timeout: 15_000 });
record(true, 'Try again lists the recipes once orknux.ai is back');

await sweep();
await stub('reset');
await finish(browser);
