/**
 * Admin > Templates narrows by type and by source.
 *
 *   type    - each type says how many it holds, and picking one leaves only
 *             templates of that type, said in the address
 *   source  - Custom, Plugin and Built-in, counted; picking one leaves only those
 *   hint    - the line that sat under the title is in the title's hint instead
 *
 * Reads the templates the installation already has; nothing is written.
 */
import { BASE, open, record, finish, drawn } from './suite/harness.mjs';

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 1000 } });

const { componentTemplates } = await graphql('{ componentTemplates { id name kinds rootKinds ofModels ofIntegrations fromPlugin } }');
const typesOf = (one) => (one.ofModels ? ['MODELS'] : one.ofIntegrations ? ['INTEGRATIONS'] : one.rootKinds.length > 0 ? one.rootKinds : one.kinds);

await page.goto(`${BASE}/admin/templates`, { waitUntil: 'domcontentloaded' });
await drawn(page, 'Templates');
const filters = page.getByTestId('template-filters');
if (!record(await filters.waitFor({ timeout: 15_000 }).then(() => true, () => false), 'the filters are drawn above the list')) {
  await finish(browser);
}
const header = (await page.locator('h1', { hasText: 'Templates' }).first().locator('xpath=../..').innerText()).replace(/\s+/g, ' ');
record(!header.includes('Components published'), `no line is left under the title (${header.slice(0, 80)})`);

const rows = () => page.locator('[data-template-name]').allInnerTexts();
await page.waitForTimeout(800);
record((await rows()).length === componentTemplates.length, `unfiltered, every template is listed (${componentTemplates.length})`);

/* The type with the most templates, so the check means something on any installation. */
const counted = new Map();
componentTemplates.forEach((one) => typesOf(one).forEach((type) => counted.set(type, (counted.get(type) ?? 0) + 1)));
const [type, many] = [...counted.entries()].sort((a, b) => b[1] - a[1])[0] ?? [null, 0];
if (type !== null) {
  await page.getByTestId('template-type-filter').click();
  const option = page.getByRole('option').filter({ hasText: `(${many})` }).first();
  record(await option.isVisible().catch(() => false), `the type menu counts what each holds (${type}: ${many})`);
  await option.click();
  await page.waitForTimeout(400);
  const shown = await rows();
  const expected = componentTemplates.filter((one) => typesOf(one).includes(type)).map((one) => one.name).sort();
  record(JSON.stringify([...shown].sort()) === JSON.stringify(expected), `picking ${type} leaves only its ${expected.length}`);
  record(new URL(page.url()).searchParams.get('type') === type, `the address says the type (${page.url()})`);
}

/* Source: reset the type, then Plugin and Custom. */
await page.goto(`${BASE}/admin/templates?source=PLUGIN`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(1200);
const plugins = componentTemplates.filter((one) => one.fromPlugin !== null).map((one) => one.name).sort();
const shownPlugins = (await rows()).sort();
record(JSON.stringify(shownPlugins) === JSON.stringify(plugins), `source Plugin leaves the plugins' ${plugins.length}`);
// With no templates at all the page says it has none, which is another sentence; only a filter that empties a list says no template matches.
if (plugins.length === 0 && componentTemplates.length > 0) {
  record((await page.getByTestId('templates-filtered-empty').count()) === 1, 'with none, it says no template matches');
}
await page.getByTestId('template-source-filter').click();
const said = (await page.getByRole('option').allInnerTexts()).join(' | ');
record(/Custom \(\d+\)/.test(said) && /Plugin \(\d+\)/.test(said) && /Built-in \(0\)/.test(said), `the source menu offers Custom, Plugin and Built-in, counted (${said})`);
await page.keyboard.press('Escape');

/* The hint holds the line that was under the title. */
await page.getByRole('button', { name: /Templates/ }).first().click().catch(() => {});
await page.waitForTimeout(300);
const hint = await page.locator('body').innerText();
record(hint.includes('Components published for every workspace'), 'the hint says what the subtitle used to');

await finish(browser);
