/**
 * Lists narrowed by type: providers and models on the Models page - models
 * by provider too, each provider wearing its logo -
 * connections on Integrations - and the providers table now says each row's
 * type, which it never did.
 *
 * Each sieve offers only the types the workspace has, so where a list holds
 * one type there is no sieve and nothing to assert; where it holds two or
 * more, choosing one leaves rows of that type and only those, counted off what
 * is drawn. Reads the workspace as it is and changes nothing.
 */
import { BASE, WORKSPACE, open, drawn, record, finish, chooseOption, optionsOffered } from './suite/harness.mjs';

const { browser, page } = await open({ viewport: { width: 1600, height: 1000 } });

/** Choose each value of a sieve in turn and count the rows that remain, by a data attribute naming the row's type. */
async function sieve(where, filterId, rowAttribute) {
  const filter = page.getByTestId(filterId);
  const rows = await page.locator(`[${rowAttribute}]`).count();
  // Drawn whenever the list has a row, a single type included: a filter that comes and goes with the data reads as missing.
  record(rows === 0 || (await filter.count()) === 1, `${where}: the sieve is drawn (${rows} row(s))`);
  if ((await filter.count()) === 0) return;
  const select = filter;
  const values = (await optionsOffered(page, select)).map((one) => one.value).filter((one) => one !== '');
  record(values.length >= 1, `${where}: the sieve offers the types the list has (${values.join(', ')})`);
  for (const value of values) {
    await chooseOption(page, select, value);
    await page.waitForTimeout(150);
    const seen = await page.locator(`[${rowAttribute}]`).evaluateAll((all) => all.map((one) => one.getAttribute(one.getAttributeNames().find((name) => name.startsWith('data-')))));
    record(seen.length > 0 && seen.every((one) => one === value), `${where}: choosing ${value} leaves ${seen.length} row(s), all of it`);
  }
  await chooseOption(page, select, '');
}

/* ---- Models page: providers wear their type, and both lists have a sieve ---- */

await page.goto(`${BASE}/workspace/${WORKSPACE}/models`, { waitUntil: 'domcontentloaded' });
await drawn(page, 'Providers');
// Against the rows drawn on this page of the list, not the workspace's count: the list is paged.
const drawnRows = await page.locator('section').first().locator('[class*="rowOpens"]').count();
const typed = await page.locator('[data-provider-type]').count();
record(typed > 0 && typed === drawnRows, `every provider row says its type (${typed} of ${drawnRows} rows)`);
await sieve('providers', 'provider-type-filter', 'data-provider-type');
await sieve('models', 'model-kind-filter', 'data-model-kind');
await sieve('models by provider', 'model-provider-filter', 'data-model-provider');
// Each provider row and each model's provider wears its vendor's mark, or its initials where there is none.
const logos = await page.locator('section').first().locator('[class*="rowOpens"] [data-provider-logo]').count();
record(logos > 0 && logos === drawnRows, `every provider row has its logo (${logos} of ${drawnRows} rows)`);
// Ollama keeps its SVG mark on a transparent box; OpenAI, Anthropic and Google use coloured letter badges (#117).
const svgMarks = await page.locator('section').first().locator('[data-provider-logo="OLLAMA"]').evaluateAll((all) =>
  all.map((one) => ({ svg: one.querySelector('svg path') !== null, background: getComputedStyle(one).backgroundColor })));
record(svgMarks.length === 0 || svgMarks.every((one) => one.svg && (one.background === 'rgba(0, 0, 0, 0)' || one.background === 'transparent')),
  `Ollama vendor mark is drawn as its shape, not a filled square (${JSON.stringify(svgMarks.slice(0, 3))})`);
const letterMarks = await page.locator('section').first().locator('[data-provider-logo="OPENAI"], [data-provider-logo="ANTHROPIC"], [data-provider-logo="GEMINI"]').evaluateAll((all) =>
  all.map((one) => one.textContent?.trim() ?? ''));
record(letterMarks.length === 0 || letterMarks.every((one) => one.length > 0),
  `letter-badge vendor marks draw their initial (${JSON.stringify(letterMarks.slice(0, 3))})`);
const modelRows = await page.locator('[data-model-provider]').count();
record(modelRows === (await page.locator('[data-model-kind]').count()), `every model row names its provider (${modelRows})`);
const modelLogos = await page.locator('[data-model-provider] [data-provider-logo]').count();
record(modelRows === 0 || modelLogos === modelRows, `every model's provider has its logo (${modelLogos} of ${modelRows})`);

/* ---- Integrations: connections by kind ---- */

await page.goto(`${BASE}/workspace/${WORKSPACE}/integrations`, { waitUntil: 'domcontentloaded' });
await drawn(page, 'Connections');
await sieve('connections', 'connection-type-filter', 'data-connection-kind');

await finish(browser);
