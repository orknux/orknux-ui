/**
 * The Workflows list has a Modified column, ordered by a press of its heading,
 * and a heading the list could be ordered by says so when pointed at.
 *
 * The list could already be ordered by Workflow, Description and Last Run, but
 * only the column in force drew an arrow, so the rest read as plain headings
 * and the sorting as missing. Read-only: nothing is changed.
 */
import { BASE, WORKSPACE, open, record, finish } from './suite/harness.mjs';

const { browser, page } = await open({ viewport: { width: 1600, height: 900 } });

await page.goto(`${BASE}/workspace/${WORKSPACE}`, { waitUntil: "domcontentloaded" });
const modified = page.getByRole('button', { name: /^Modified$/ });
await modified.waitFor({ timeout: 20_000 }).catch(() => undefined);
record(await modified.count() === 1, 'the list has a Modified heading that can be pressed');

const cells = page.locator('[data-modified]');
await page.waitForTimeout(800);
const shown = await cells.allInnerTexts();
record(shown.length > 0 && shown.every((text) => text.trim() !== ''), `every row says when it was modified, or a dash (${JSON.stringify(shown.slice(0, 4))})`);
/* What the cell says agrees with the exact time behind it: thirteen minutes read as "just now" once. */
const stale = await cells.evaluateAll((all) => all
  .map((cell) => ({ said: cell.innerText.trim(), at: cell.querySelector('[title]')?.getAttribute('title') }))
  .filter((one) => one.at && Date.now() - new Date(one.at).getTime() > 3 * 60_000 && one.said === 'just now'));
record(stale.length === 0, `nothing changed minutes ago reads "just now" (${JSON.stringify(stale.slice(0, 2))})`);

if (await modified.count() === 1) {
  await modified.click();
  await page.waitForTimeout(800);
  const url = new URL(page.url());
  record(url.searchParams.get('order') === 'UPDATED' && url.searchParams.get('dir') === 'desc',
    `pressing it orders by it, newest first (${url.search})`);
  const sorted = await page.locator('[aria-sort="descending"]').innerText().catch(() => '');
  record(/Modified/i.test(sorted), `and its heading says it is the order (${JSON.stringify(sorted)})`);
}

// Next Run is an order too, worked out by the server for the whole list.
const nextRun = page.locator('[aria-sort] button', { hasText: /^Next Run$/i }).first();
record(await nextRun.count() === 1, 'Next Run can be pressed to order by it');
if (await nextRun.count() === 1) {
  await nextRun.click();
  await page.waitForTimeout(800);
  const asked = new URL(page.url()).searchParams;
  record(asked.get('order') === 'NEXT_RUN' && asked.get('dir') === 'asc', `pressing it orders by it, soonest first (?${asked})`);
  const rows = await page.locator('[data-next-run]').allInnerTexts();
  const firstBlank = rows.findIndex((text) => /Not scheduled|Switched off/.test(text));
  const laterScheduled = firstBlank >= 0 && rows.slice(firstBlank).some((text) => !/Not scheduled|Switched off/.test(text));
  record(!laterScheduled, `what nothing schedules goes after what is scheduled (${JSON.stringify(rows.slice(0, 6))})`);

  // Pressed again it turns round, never first: the press has to change what is seen.
  await nextRun.click();
  await page.waitForTimeout(800);
  const turned = new URL(page.url()).searchParams;
  record(turned.get('order') === 'NEXT_RUN' && turned.get('dir') === 'desc', `pressing it again turns it round (?${turned})`);
  const after = await page.locator('[data-next-run]').allInnerTexts();
  const anyBlank = rows.some((text) => /Not scheduled|Switched off/.test(text));
  record(!anyBlank || /Not scheduled|Switched off/.test(after[0] ?? ''),
    `and what nothing schedules now comes first (${JSON.stringify(after.slice(0, 4))})`);
  const selected = await page.evaluate(() => String(window.getSelection()));
  record(selected.trim() === '', `pressing twice selects no text (${JSON.stringify(selected)})`);
}

// Last Run turns round the same way: never run is the oldest, so it moves from the end to the start.
const lastRun = page.locator('[aria-sort] button', { hasText: /^Last Run$/i }).first();
await lastRun.click();
await page.waitForTimeout(800);
const newest = await page.locator('[data-last-run]').allInnerTexts();
await lastRun.click();
await page.waitForTimeout(800);
const oldest = await page.locator('[data-last-run]').allInnerTexts();
const anyNever = newest.some((text) => /Never run/.test(text));
const anyRun = newest.some((text) => !/Never run/.test(text));
record(new URL(page.url()).searchParams.get('dir') === 'asc' &&
  (!anyNever || !anyRun || (/Never run/.test(newest.at(-1)) && /Never run/.test(oldest[0]))),
  `Last Run pressed again puts the never-run first instead of last (${JSON.stringify(newest.slice(0, 3))} then ${JSON.stringify(oldest.slice(0, 3))})`);

// A heading not in force draws a faint arrow when pointed at, so it reads as pressable.
const description = page.locator('[aria-sort] button', { hasText: /^Description$/i }).first();
await description.hover();
await page.waitForTimeout(200);
const arrow = await description.evaluate((button) => getComputedStyle(button, '::after').content);
record(arrow.includes('▲'), `pointing at another heading shows it can be ordered by (${arrow})`);

await finish(browser);
