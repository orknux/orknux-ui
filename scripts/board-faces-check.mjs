/**
 * Assignees on a board's cards are drawn as who they are: an agent or a model as
 * its own face (the provider's mark), a person as initials on a colour of their
 * own. Every one used to be the same grey initials.
 */
import { BASE, WORKSPACE, open, record, finish } from './suite/harness.mjs';

const { browser, page } = await open({ viewport: { width: 1600, height: 1000 } });
await page.goto(`${BASE}/workspace/${WORKSPACE}/issues`, { waitUntil: 'domcontentloaded' });
await page.getByTestId('issues-nav').waitFor({ timeout: 20_000 });
const boards = await page.locator('[data-issues-nav-board]').evaluateAll((all) => all.map((a) => a.getAttribute('data-issues-nav-board')));
const seen = { agent: 0, person: 0, grey: [] };
for (const id of boards.slice(0, 6)) {
  await page.goto(`${BASE}/workspace/${WORKSPACE}/issues/boards?board=${id}`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(2500);
  const faces = await page.locator('[data-board-card-assignee] > span:first-child').evaluateAll((all) => all.map((el) => ({
    agent: el.getAttribute('data-agent-avatar'),
    person: el.getAttribute('data-face') === 'person',
    background: getComputedStyle(el).backgroundColor,
    page: getComputedStyle(document.body).backgroundColor,
    text: el.textContent?.trim() ?? '',
  })));
  for (const face of faces) {
    if (face.agent !== null) seen.agent++;
    else if (face.person && face.background !== face.page && face.background !== 'rgba(0, 0, 0, 0)') seen.person++;
    else seen.grey.push(`${face.text} ${face.background}`);
  }
}
console.log('faces:', JSON.stringify(seen).slice(0, 300));
record(seen.agent + seen.person > 0, `cards with assignees found (${seen.agent} agents, ${seen.person} people)`);
record(seen.grey.length === 0, `no assignee is drawn as plain grey initials (${seen.grey.slice(0, 3).join(' | ')})`);
await finish(browser);
