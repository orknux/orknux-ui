/**
 * Admin > Reports > Models: the usage ledger by model, read as drawn.
 *
 * Picked from the page's own menu; a heading with a hint; the tiles and a row
 * per model the server counts; every column a sort control, Calls putting the
 * rows in its order both ways; the Model (regex) box narrowing the rows to the
 * models whose name or model ID the pattern finds, ignoring case; a pattern
 * that is not one refused under the box - drawn below it, inside its column -
 * while the table keeps the rows it last had; the chart over the days; and the
 * CSV export, a line per model.
 *
 * Over the last 30 days, which is where the page opens. A period with nothing
 * in it has to say so and draw no table; the rest is then not reachable and is
 * said in a NOTE rather than passed - CI's period is always empty.
 */
import { readFileSync } from 'node:fs';
import { BASE, open, drawn, record, finish, chooseOption, chosenOption } from './suite/harness.mjs';

const { browser, page, graphql } = await open({ viewport: { width: 1600, height: 1100 } });

const pad = (n) => String(n).padStart(2, '0');
const dayOf = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
const filter = { from: dayOf(new Date(Date.now() - 29 * 86_400_000)), to: dayOf(new Date()) };
const REPORT = `query($filter: UsageReportFilter, $size: Int) {
  modelUsageReport(filter: $filter, size: $size) { total calls rows { id name modelId providerId providerWorkspaceId providerName workspaceId workspaceName calls } }
}`;
const { modelUsageReport: report } = await graphql(REPORT, { filter, size: 200 });

// The server refuses a pattern that is not a regular expression, with a code the interface can translate.
const refused = await graphql(REPORT, { filter: { ...filter, modelPattern: 'gpt-(' }, size: 1 })
  .then(() => null)
  .catch((cause) => String(cause.message ?? cause));
record(refused !== null && refused.includes('ModelPatternInvalid'), `the server refuses "gpt-(" with a code (${(refused ?? 'answered').slice(0, 120)})`);

// Whatever order a previous run left, the page opens on its own.
await page.goto(`${BASE}/admin/reports?report=usage`, { waitUntil: 'domcontentloaded' });
await page.evaluate(() => {
  localStorage.removeItem('orknux.model-usage-report.sort-order');
  localStorage.removeItem('orknux.model-usage-report.sort-ascending');
});
await drawn(page, 'Admin > Reports');

/* ---- picked from the menu, with a hint beside its name ---- */

const picker = page.getByRole('combobox', { name: 'Report' });
await picker.waitFor({ timeout: 20_000 });
await chooseOption(page, picker, { value: 'models', label: 'Models' });
await page.waitForTimeout(500);
record(
  (await chosenOption(page, picker)) === 'models' && new URL(page.url()).searchParams.get('report') === 'models',
  `Models is picked from the report menu, and the address says so (${page.url()})`,
);
await page.getByRole('heading', { name: 'Tokens by model' }).waitFor({ timeout: 15_000 }).catch(() => undefined);
await drawn(page, 'Tokens by model');
const hint = page.locator('h2 [data-hint="Tokens by model"]');
record((await hint.count()) === 1, 'Tokens by model says what it shows, with a hint beside its name');
const box = page.getByRole('searchbox', { name: 'Model (regex)' });
record((await box.count()) === 1, 'a Model (regex) box sits under the heading');

const table = page.getByTestId('model-usage-table');

if (report.total === 0) {
  await page.getByText('Nothing recorded in this period.').waitFor({ timeout: 10_000 });
  record((await table.count()) === 0, 'an empty period says so and draws no table');
  /*
   * Not a failure: CI's installation is built from nothing and has no model
   * that answers, so its period is always empty and the empty half above is
   * what it can check. Said, so a run that skipped the table is not read as
   * one that passed it.
   */
  console.log('NOTE: the table half needs a model called in the last 30 days, with usage tracking on; run where one was');
} else {
  await table.waitFor({ timeout: 15_000 });
  const rows = table.getByTestId('model-usage-row');
  const shown = await rows.count();
  record(shown === Math.min(report.total, 25), `a row per model, a page of them (${shown} of ${report.total})`);
  const ids = await rows.evaluateAll((all) => all.map((one) => one.getAttribute('data-model')));
  record(ids[0] === report.rows[0].id, `biggest first, as the server orders it (${ids[0]} against ${report.rows[0].id})`);

  /* ---- the model, its provider and its workspace are links to their pages ---- */

  const linked = report.rows.find((one) => one.name !== null && one.providerId !== null && one.providerWorkspaceId !== null && one.workspaceName !== null);
  if (linked === undefined) {
    console.log('NOTE: the link half needs a model whose provider and workspace are still there; none in the period');
  } else {
    const row = table.locator(`[data-testid="model-usage-row"][data-model="${linked.id}"]`);
    const modelHref = await row.locator('[data-model-link]').getAttribute('href').catch(() => null);
    const providerHref = await row.locator('[data-provider-link]').getAttribute('href').catch(() => null);
    const workspaceHref = await row.locator('[data-workspace-link]').getAttribute('href').catch(() => null);
    record(
      modelHref === `/workspace/${linked.providerWorkspaceId}/models/${linked.id}`,
      `the model's name links to its page in its workspace (${modelHref})`,
    );
    record(
      providerHref === `/workspace/${linked.providerWorkspaceId}/models/providers/${linked.providerId}`,
      `the provider's name links to its page (${providerHref})`,
    );
    record(
      workspaceHref === `/workspace/${linked.workspaceId}`,
      `the workspace's name links to the workspace (${workspaceHref})`,
    );
    const target = await row.locator('[data-model-link]').getAttribute('target').catch(() => null);
    record(target === null || target === '_self', `the links open in the same tab (target ${target ?? 'none'})`);

    await row.locator('[data-model-link]').click();
    const landed = await page.waitForURL(`**/workspace/${linked.providerWorkspaceId}/models/${linked.id}`, { timeout: 15_000 })
      .then(() => true).catch(() => false);
    record(landed, `following the model's link lands on its page (${page.url()})`);
    await page.goto(`${BASE}/admin/reports?report=models`, { waitUntil: 'domcontentloaded' });
    await table.waitFor({ timeout: 15_000 });
  }

  /* ---- every column a sort control; Calls both ways ---- */

  const sortable = (await table.locator('thead button').allInnerTexts()).map((one) => one.trim().toLowerCase());
  const expected = ['model', 'provider', 'workspace', 'calls', 'sessions', 'people', 'input', 'cached', 'output', 'cost', 'last used'];
  record(expected.every((one) => sortable.includes(one)), `every column is a sort control (${sortable.join(', ')})`);

  const calls = async () => (await rows.locator('[data-model-calls]').allInnerTexts()).map((one) => Number(one.trim()));
  const sortedBy = (direction) =>
    page.waitForFunction(
      (direction) => document.querySelector(`[data-testid="model-usage-table"] th[aria-sort="${direction}"]`)?.textContent?.includes('Calls') === true,
      direction,
      { timeout: 5_000 },
    ).catch(() => undefined);
  await table.getByRole('button', { name: 'Calls' }).click();
  await sortedBy('descending');
  await page.waitForTimeout(500);
  const down = await calls();
  record(down.every((one, at) => at === 0 || down[at - 1] >= one), `pressing Calls puts the most called first (${down.join(', ')})`);
  await table.getByRole('button', { name: 'Calls' }).click();
  await sortedBy('ascending');
  await page.waitForTimeout(500);
  const up = await calls();
  record(up.every((one, at) => at === 0 || up[at - 1] <= one), `and again the least (${up.join(', ')})`);
  await page.evaluate(() => {
    localStorage.removeItem('orknux.model-usage-report.sort-order');
    localStorage.removeItem('orknux.model-usage-report.sort-ascending');
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await table.waitFor({ timeout: 15_000 });

  /* ---- the chart over the days ---- */

  const chart = page.getByTestId('usage-chart');
  const charted = await chart.locator('[data-bar-day]').first().waitFor({ timeout: 10_000 }).then(() => true).catch(() => false);
  record(charted && (await chart.locator('[data-bar-day]').count()) === 30, `the chart draws a slot for every day of the period (${charted ? await chart.locator('[data-bar-day]').count() : 0} of 30)`);

  /* ---- the pattern: by name and by model ID, ignoring case ---- */

  const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const target = report.rows.find((one) => one.name !== null && one.modelId !== null);
  if (target === undefined) {
    // Checks before this one remove the models they made, and may be the only ones that called any.
    console.log('NOTE: the pattern half needs a model that has not been removed; every model in the period is gone');
  } else {
    const narrowTo = async (pattern) => {
      const { modelUsageReport: expectedRows } = await graphql(REPORT, { filter: { ...filter, modelPattern: pattern }, size: 200 });
      await box.fill(pattern);
      const settled = await page.waitForFunction(
        (want) => {
          const held = [...document.querySelectorAll('[data-testid="model-usage-row"]')].map((one) => one.getAttribute('data-model'));
          return held.length === want.length && want.every((id) => held.includes(id));
        },
        expectedRows.rows.slice(0, 25).map((one) => one.id),
        { timeout: 10_000 },
      ).then(() => true).catch(() => false);
      return { settled, expected: expectedRows };
    };

    const byName = `^${escape(target.name.toUpperCase())}$`;
    const named = await narrowTo(byName);
    const nameShown = (await rows.locator('[data-model-name]').allInnerTexts()).map((one) => one.trim());
    record(
      named.settled && nameShown.length === Math.min(named.expected.total, 25) && nameShown.includes(target.name),
      `a pattern over the name, in capitals, keeps the models the server finds, ${target.name} among them (${nameShown.join(', ')})`,
    );

    const byId = escape(target.modelId);
    const ided = await narrowTo(byId);
    const idShown = await rows.evaluateAll((all) => all.map((one) => [one.querySelector('[data-model-name]')?.textContent ?? '', one.querySelector('[data-model-id]')?.textContent ?? '']));
    record(
      ided.settled && idShown.length >= 1 && idShown.every(([name, id]) => new RegExp(byId, 'i').test(name) || new RegExp(byId, 'i').test(id)),
      `a pattern over the model ID keeps the models whose name or ID it finds (${idShown.map(([, id]) => id).join(', ')})`,
    );
    const before = await rows.evaluateAll((all) => all.map((one) => one.getAttribute('data-model')));

    /* ---- a pattern that is not one: said under the box, the table kept ---- */

    await box.fill(`${byId}(`);
    const error = page.getByTestId('model-pattern-error');
    const said = await error.waitFor({ timeout: 10_000 }).then(() => true).catch(() => false);
    record(said, 'a pattern that is not a regular expression is refused on the page');
    if (said) {
      const text = (await error.innerText()).trim();
      record(/regular expression/i.test(text), `in the server's words (${text.slice(0, 100)})`);
      const [errorBox, searchBox] = [await error.boundingBox(), await box.locator('xpath=ancestor::div[1]').boundingBox()];
      record(
        errorBox !== null && searchBox !== null && errorBox.y >= searchBox.y + searchBox.height - 1 && errorBox.x >= searchBox.x - 1 &&
          errorBox.x + errorBox.width <= searchBox.x + Math.max(searchBox.width, 320) + 1,
        `under the box, inside its column (${errorBox && `${Math.round(errorBox.x)},${Math.round(errorBox.y)}`} against ${searchBox && `${Math.round(searchBox.x)},${Math.round(searchBox.y + searchBox.height)}`})`,
      );
    }
    await page.waitForTimeout(600);
    const kept = await rows.evaluateAll((all) => all.map((one) => one.getAttribute('data-model')));
    record(JSON.stringify(kept) === JSON.stringify(before) && kept.length > 0, `and the table keeps the rows it last had (${kept.length} of ${before.length})`);

    // Mended, the refusal goes.
    await box.fill(byId);
    const gone = await error.waitFor({ state: 'detached', timeout: 10_000 }).then(() => true).catch(() => false);
    record(gone, 'a pattern mended takes the refusal away');
    await box.fill('');
    await page.waitForFunction((count) => document.querySelectorAll('[data-testid="model-usage-row"]').length === count, Math.min(report.total, 25), { timeout: 10_000 }).catch(() => undefined);
  }

  /* ---- the whole report as a file ---- */

  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 15_000 }),
    page.locator('[data-report-export-open]').click().then(() => page.getByTestId('model-usage-export').click()),
  ]);
  const saved = await download.path();
  const text = saved === null ? '' : readFileSync(saved, 'utf8').replace(/^﻿/, '');
  const lines = text.trim().split(/\r?\n/);
  record(lines[0]?.startsWith('Model,Model ID,Provider,') === true, `the export is CSV with a header (${lines[0]?.slice(0, 60)})`);
  record(lines.length - 1 === report.total, `and a line per model (${lines.length - 1} of ${report.total})`);
}

await finish(browser);
