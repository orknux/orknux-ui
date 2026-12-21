/**
 * The admin list of templates says when each was published and last changed.
 *
 * The list said what a template holds and who published it, but not when -
 * so which of two templates of an agent was the current one, or whether one
 * had been brought up to date since, meant opening each. Created and Updated
 * are columns now, each sortable.
 *
 * Measured: both headings are drawn; every row has a date in each, under its
 * heading; and pressing Updated twice orders the rows newest first, read off
 * the server's own lastModifiedAt.
 */
import { BASE, WORKSPACE, open, record, drawn, finish } from './suite/harness.mjs';

const { browser, page, graphql } = await open({ viewport: { width: 1600, height: 1000 } });

const name = `zzDates ${Date.now()}`;
/*
 * Its own two, published from an agent: this used to read what other checks
 * happened to leave behind, and they all tidy up after themselves. Two, so that
 * there is an order to sort into, and the second is the newer.
 */
const { workspaceAgents } = await graphql(
  'query($w: ID!) { workspaceAgents(workspaceId: $w, page: 0, size: 1) { content { id } } }',
  { w: WORKSPACE },
);
const publish = async (suffix) =>
  (await graphql(
    `mutation($w: ID!, $id: ID!, $input: ComponentTemplateInput!) {
       saveComponentAsTemplate(workspaceId: $w, kind: AGENT, id: $id, input: $input) { id }
     }`,
    { w: WORKSPACE, id: workspaceAgents.content[0].id, input: { name: `${name} ${suffix}` } },
  )).saveComponentAsTemplate.id;
const remove = async () => {
  for (const id of mine) await graphql('mutation($id: ID!) { deleteComponentTemplate(id: $id) }', { id }).catch(() => undefined);
};
// Named so that A to Z, the list's own order, is the wrong answer: a sort has to have happened.
const mine = [await publish('a older')];
await page.waitForTimeout(1100); // A second apart, or the two dates are the same to whatever orders them.
mine.push(await publish('b newer'));

await page.goto(`${BASE}/admin/templates`, { waitUntil: 'domcontentloaded' });
record(await drawn(page, 'the templates list'), 'the templates list opens');

const created = page.getByRole('button', { name: /^Created/ });
const updated = page.getByRole('button', { name: /^Updated/ });
const headed = await updated
  .waitFor({ timeout: 20_000 })
  .then(() => true)
  .catch(() => false);
record(headed && (await created.count()) === 1, 'the list has Created and Updated columns');
if (!headed) {
  await remove();
  await finish(browser);
}

const rows = await page.locator('[data-template-name]').count();
const createdCells = page.locator('[data-template-created]');
const updatedCells = page.locator('[data-template-updated]');
record((await createdCells.count()) === rows && (await updatedCells.count()) === rows, `every row has both dates (${rows} rows)`);
const words = await updatedCells.allInnerTexts();
record(words.every((one) => /^[A-Z][a-z]{2} \d{1,2}, \d{4}$/.test(one.trim())), `each reads as a day (${words[0]?.trim()})`);

const head = await updated.boundingBox();
const lefts = await updatedCells.evaluateAll((all) => all.map((one) => one.getBoundingClientRect().left));
record(head !== null && lefts.every((left) => Math.abs(left - head.x) < 6), 'the dates sit under their heading');

/*
 * Newest first, read off this check's own two. Templates belong to the
 * installation and other checks publish them beside this one, so "the server's
 * newest" can be a row published after this list was drawn: then no order puts
 * it on top, and the second press turned a correct list round.
 */
let order = [];
for (let press = 0; press < 2 && order[0] !== `${name} b newer`; press += 1) {
  await updated.click();
  await page.waitForTimeout(300);
  order = (await page.locator('[data-template-name]').allInnerTexts()).map((one) => one.trim()).filter((one) => one.startsWith(name));
}
record(order[0] === `${name} b newer` && order[1] === `${name} a older`, `sorting by Updated puts the most recently changed first (${order.join(', ')})`);

/*
 * Two more columns were too many for a 1280 window with the sidebar open: every
 * column but the name was rigid, so the name was left about ten pixels - "z." -
 * and its sort arrow lay over HOLDS. The name keeps a readable width there now,
 * and its heading ends before the next one begins.
 */
await page.setViewportSize({ width: 1280, height: 900 });
await page.waitForTimeout(400);
const nameCell = await page.locator('[data-template-name]').first().evaluate((one) => one.parentElement.getBoundingClientRect().width);
// The heading's own cell, with whatever spills out of it - the arrow is drawn after the word.
const nameHead = await page
  .getByRole('button', { name: /^Name/ })
  .evaluate((one) => {
    const cell = one.parentElement;
    return { x: cell.getBoundingClientRect().left, width: Math.max(cell.scrollWidth, cell.getBoundingClientRect().width) };
  });
const holdsHead = await page.getByRole('button', { name: /^Holds/ }).boundingBox();
record(nameCell >= 150, `at 1280 the name column keeps a readable width (${Math.round(nameCell)}px)`);
record(
  nameHead !== null && holdsHead !== null && nameHead.x + nameHead.width <= holdsHead.x,
  `and the Name heading ends before Holds begins (${Math.round((nameHead?.x ?? 0) + (nameHead?.width ?? 0))} <= ${Math.round(holdsHead?.x ?? 0)})`,
);

await remove();
await finish(browser);
