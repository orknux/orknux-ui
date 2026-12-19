/**
 * A settings page's breadcrumb and title sit above its section menu, across
 * the page, not in the right-hand column beside the menu's search box.
 *
 * On the five pages with the menu down the side - Agent Settings, Workspace
 * Settings, Preferences, Admin Settings and a box's page - the header was the
 * first thing in the right column, so "Search settings…" began level with the
 * breadcrumb and the page's title started lower than the menu it names.
 *
 * Measured off what is drawn: the h1's bottom is above the search box's top,
 * and the header starts at or left of the menu's left edge. Reads only.
 */
import { BASE, WORKSPACE, open, drawn, record, finish } from './suite/harness.mjs';

const { browser, page, graphql } = await open({ viewport: { width: 1600, height: 1000 } });

const { workspaceAgents } = await graphql(`query($w: ID!) { workspaceAgents(workspaceId: $w) { content { id } } }`, { w: WORKSPACE });
const boxes = await graphql(`query { boxes { id } }`).then((held) => held.boxes).catch(() => []);

const pages = [
  ['Agent Settings', `/workspace/${WORKSPACE}/agents/${workspaceAgents.content[0]?.id}/settings`, workspaceAgents.content.length > 0],
  ['Workspace Settings', `/workspace/${WORKSPACE}/settings`, true],
  ['Preferences', '/preferences', true],
  ['Admin Settings', '/admin/settings', true],
  ["a box's page", `/admin/boxes/${boxes[0]?.id}`, boxes.length > 0],
];

for (const [name, path, present] of pages) {
  if (!present) {
    console.log(`(no ${name} to look at here)`);
    continue;
  }
  await page.goto(`${BASE}${path}`, { waitUntil: 'domcontentloaded' });
  const search = page.getByPlaceholder('Search settings…');
  await search.waitFor({ state: 'visible', timeout: 15_000 }).catch(() => undefined);
  const title = page.locator('main h1, h1').first();
  await title.waitFor({ state: 'visible', timeout: 15_000 }).catch(() => undefined);
  const t = await title.boundingBox();
  const s = await search.boundingBox();
  if (t === null || s === null) {
    record(false, `${name}: the title and the settings search are both drawn`);
    continue;
  }
  record(t.y + t.height <= s.y, `${name}: the title ends above the settings search (title bottom ${Math.round(t.y + t.height)}, search top ${Math.round(s.y)})`);
  record(t.x <= s.x + 1, `${name}: the title starts at the menu's left edge or before it (title ${Math.round(t.x)}, menu ${Math.round(s.x)})`);
}

await finish(browser);
