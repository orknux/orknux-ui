/**
 * Issue #13: the agents and models in the picker above a chat can be pinned.
 *
 * A workspace with thirty agents and a dozen models made the picker a long
 * scroll to the three somebody talks to. A pin on a row sends it to the top,
 * under a Pinned heading, and keeps it there - while searching too, because a
 * pin that typing undoes is no use. Pins are kept in this browser
 * (`orknux.pinnedAnswerers`), so what is measured is the page and that key,
 * and that a reload finds them again.
 *
 * The chat it opens is made by this check and deleted again; the pins are
 * cleared before and after, so the browser is left as it was found.
 */
import { BASE, WORKSPACE, open, record, drawn, finish } from './suite/harness.mjs';

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 900 } });

const { workspaceAgents } = await graphql(
  `query ($w: ID!) { workspaceAgents(workspaceId: $w, page: 0, size: 50) { content { id name enabled modelId } } }`,
  { w: WORKSPACE },
);
const agents = workspaceAgents.content.filter((one) => one.enabled && one.modelId !== null);
if (agents.length < 2) {
  record(false, `workspace ${WORKSPACE} has two active agents with a model, to pin one of them`);
  await finish(browser);
}

const { startChat } = await graphql(
  `mutation ($input: StartChatInput!) { startChat(input: $input) { id } }`,
  { input: { workspaceId: WORKSPACE, title: `zz pin picker ${Date.now()}`, agentId: agents[0].id } },
);

/** The ids of the picker's rows, top to bottom. */
const rowIds = () =>
  page.evaluate(() => [...document.querySelectorAll('[data-picker-entry]')].map((one) => one.getAttribute('data-picker-entry')));

async function openPicker() {
  const button = page.locator('h1').first().locator('xpath=ancestor::header[1]').locator('button[aria-expanded]').first();
  await button.click();
  await page.locator('[data-picker-entry]').first().waitFor({ timeout: 10_000 });
}

try {
  await page.goto(`${BASE}/chat/${startChat.id}`, { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => window.localStorage.removeItem('orknux.pinnedAnswerers'));
  await page.reload({ waitUntil: 'domcontentloaded' });

  if (await drawn(page, 'the chat')) {
    await page.locator('#chat-composer').waitFor({ state: 'visible', timeout: 20_000 });
    await openPicker();

    // Inside the conversation at every width: it ran under the side list, the names cut off (alice #1174).
    for (const [width, height] of [[1440, 900], [1100, 900], [860, 900], [390, 844]]) {
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(300);
      const fit = await page.evaluate(() => {
        const panel = document.querySelector('[data-testid="chat-picker-panel"]')?.getBoundingClientRect();
        const column = document.querySelector('[data-chat-column]').getBoundingClientRect();
        if (!panel) return null;
        const row = document.querySelector('[data-picker-entry]').getBoundingClientRect();
        const top = document.elementFromPoint(row.left + 4, row.top + row.height / 2);
        return { left: Math.round(panel.left - column.left), right: Math.round(column.right - panel.right), width: Math.round(panel.width), seen: top?.closest('[data-testid="chat-picker-panel"]') != null };
      });
      record(fit !== null && fit.left >= 0 && fit.right >= 0 && fit.seen, `at ${width} px the picker lies inside the conversation, its names in sight (${JSON.stringify(fit)})`);
      if (width === 860) await page.screenshot({ path: 'scripts/suite/shots/chat-picker-860.png' });
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.waitForTimeout(300);

    const before = await rowIds();
    // The last agent in the list: pinning it has to move it, so something is seen to happen.
    const target = before.filter((id) => /^\d+$/.test(id ?? '')).at(-1);
    record(target !== undefined && before.indexOf(target) > 0, `there is an agent below the top of the list to pin (${target})`);

    record((await page.locator('[data-picker-pin]').count()) > 0, 'rows offer a pin');
    record((await page.locator('[data-picker-pin^="person:"]').count()) === 0, 'a person cannot be pinned');

    await page.locator(`[data-picker-row="${target}"]`).hover();
    await page.locator(`[data-picker-pin="${target}"]`).click();
    await page.waitForTimeout(300);

    const after = await rowIds();
    record(after[0] === target, `the pinned agent is first in the list (${after[0]} of ${after.length})`);
    record(after.length === before.length, 'pinning moves a row; it does not add or drop one');
    const headings = await page.locator('[data-testid="chat-picker-heading"]').allTextContents();
    record(headings[0]?.trim() === 'Pinned', `the first heading is Pinned (${JSON.stringify(headings)})`);
    record(
      (await page.locator(`[data-picker-pin="${target}"]`).getAttribute('aria-pressed')) === 'true',
      'its pin reads as pressed',
    );
    const stored = await page.evaluate(() => window.localStorage.getItem('orknux.pinnedAnswerers'));
    record(stored === JSON.stringify([target]), `the pin is kept in this browser (${stored})`);

    // Searching keeps it on top: the pin is the point.
    const name = agents.find((one) => one.id === target)?.name ?? '';
    await page.getByRole('textbox', { name: 'Search models' }).fill(name.slice(0, 3));
    await page.waitForTimeout(300);
    const searched = await rowIds();
    record(searched[0] === target, `the pinned agent stays first while searching for ${JSON.stringify(name.slice(0, 3))}`);
    await page.getByRole('textbox', { name: 'Search models' }).fill('');

    // A reload finds it again.
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.locator('#chat-composer').waitFor({ state: 'visible', timeout: 20_000 });
    await openPicker();
    record((await rowIds())[0] === target, 'after a reload the pinned agent is still first');

    // And it can be let go.
    await page.locator(`[data-picker-row="${target}"]`).hover();
    await page.locator(`[data-picker-pin="${target}"]`).click();
    await page.waitForTimeout(300);
    const unpinned = await rowIds();
    record(JSON.stringify(unpinned) === JSON.stringify(before), 'unpinning puts the list back as it was');
    record((await page.evaluate(() => window.localStorage.getItem('orknux.pinnedAnswerers'))) === '[]', 'and forgets the pin');

    // A pin on an agent that no longer exists is ignored, not drawn.
    await page.evaluate(() => window.localStorage.setItem('orknux.pinnedAnswerers', JSON.stringify(['999999999', 'model:999999999'])));
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.locator('#chat-composer').waitFor({ state: 'visible', timeout: 20_000 });
    await openPicker();
    record(JSON.stringify(await rowIds()) === JSON.stringify(before), 'pins on things that are gone draw nothing');
  }
} finally {
  await page.evaluate(() => window.localStorage.removeItem('orknux.pinnedAnswerers')).catch(() => undefined);
  await graphql(`mutation ($id: ID!) { deleteChat(id: $id) }`, { id: startChat.id }).catch(() => undefined);
}

await finish(browser);
