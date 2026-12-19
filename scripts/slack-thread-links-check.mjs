/**
 * The Slack plugin's Admin page, Thread Links: every pair of threads an agent
 * carried a message between, one row per pair, a workspace filter listing the
 * workspaces that have links, and the content set in from the card's edge.
 *
 * The links themselves are stood in for - the plugin's `links` answer is
 * routed - so the check needs the Slack plugin loaded (1.45.0 or later) and
 * never reaches Slack. The workspaces are the server's own, from the page's
 * context: the first one gets two pairs, the second one, the rest none.
 */
import { BASE, open, record, finish } from './suite/harness.mjs';

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 1000 }, context: { colorScheme: 'dark' } });

const { pluginPages } = await graphql('{ pluginPages { plugin name } }');
if (!pluginPages.some((one) => one.plugin === 'slack' && one.name === 'threadLinks')) {
  record(false, 'the Slack plugin with its Thread Links page is loaded');
  await finish(browser);
} else {
  const listed = await graphql('{ workspaces(page: 0, size: 200) { content { id name } } }');
  const sorted = [...listed.workspaces.content].sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
  const [first, second] = sorted;
  const pair = (from, to, at, excerpt) => ({
    from: { channel: from, channelName: from.toLowerCase(), threadTs: '100.1', permalink: `https://team.slack.com/archives/${from}/p1001` },
    to: { channel: to, channelName: to.toLowerCase(), threadTs: '200.2', permalink: '' },
    at, excerpt, user: 'U1', userName: 'Ada',
  });
  const held = {
    [first.id]: [pair('CASK', 'CINFRA', '2026-12-18T10:00:00Z', 'Deploy is failing'), pair('CSUPPORT', 'CBILLING', '2026-12-17T09:00:00Z', 'Refund for order 42')],
    ...(second ? { [second.id]: [pair('CSALES', 'CLEGAL', '2026-12-16T08:00:00Z', 'Contract wording')] } : {}),
  };
  const asked = [];
  await page.route('**/graphql', async (route) => {
    const body = route.request().postDataJSON?.() ?? null;
    if (body?.query?.includes('callPluginPage') && body.variables?.action === 'links') {
      const data = JSON.parse(body.variables.data ?? 'null');
      asked.push(String(data?.workspaceId));
      const links = held[data?.workspaceId] ?? [];
      return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ data: { callPluginPage: JSON.stringify({ links }) } }) });
    }
    return route.continue();
  });

  await page.goto(`${BASE}/admin/plugin-pages/slack/threadLinks`, { waitUntil: 'domcontentloaded' });
  const card = page.getByTestId('plugin-page');
  await card.waitFor({ timeout: 20_000 });
  record(await page.locator('h1', { hasText: 'Thread Links' }).isVisible(), 'Admin has a Thread Links page');
  const frame = page.frameLocator('[data-testid="plugin-page-frame"]');
  const rows = frame.locator('[data-thread-link]');
  const drawn = await rows.first().waitFor({ timeout: 15_000 }).then(() => true, () => false);
  const expected = Object.values(held).flat().length;
  record(drawn && (await rows.count()) === expected, `one row per linked pair, in every workspace (${await rows.count()} of ${expected})`);
  record(sorted.every((w) => asked.includes(String(w.id))), `it reads each workspace by naming it (${asked.join(', ')})`);

  const options = await frame.locator('[data-thread-links-workspace] option').allInnerTexts();
  const withLinks = sorted.filter((w) => (held[w.id] ?? []).length > 0).map((w) => w.name);
  record(options[0] === 'All workspaces' && options.slice(1).join('|') === withLinks.join('|'), `the filter offers All and each workspace with links (${options.join(', ')})`);

  if (options.includes(first.name)) {
    await frame.locator('[data-thread-links-workspace]').selectOption(String(first.id));
    record((await rows.count()) === held[first.id].length, `choosing ${first.name} narrows to its ${held[first.id].length} pairs (${await rows.count()})`);
    await frame.locator('[data-thread-links-workspace]').selectOption('');
  } else {
    record(false, `choosing ${first.name} narrows to its pairs (it is not offered)`);
  }
  await frame.locator('[data-thread-links-search]').fill('refund');
  record((await rows.count()) === 1, `the search narrows to the pair that says it (${await rows.count()})`);
  await frame.locator('[data-thread-links-search]').fill('');

  const row = rows.first();
  const text = drawn ? await row.innerText() : '';
  record(/#cask/.test(text) && /#cinfra/.test(text) && /Deploy is failing/.test(text) && /asked by Ada/.test(text), `a row names both threads, what was said and who asked (${text.replace(/\s+/g, ' ').slice(0, 120)})`);
  record((await row.locator('a[href^="https://team.slack.com/"]').count()) === 1, 'a thread with a permalink opens in Slack');

  // Inset from the card: the frame's content is not drawn against any edge.
  const cardBox = await card.boundingBox();
  const frameBox = await page.locator('[data-testid="plugin-page-frame"]').boundingBox();
  const inner = await frame.locator('.section').first().evaluate((el) => {
    const box = el.getBoundingClientRect();
    const toolbar = el.querySelector('.toolbar').getBoundingClientRect();
    return { left: box.left, right: box.right, toolbarLeft: toolbar.left, toolbarRight: toolbar.right };
  });
  const left = frameBox.x + inner.toolbarLeft - cardBox.x;
  const right = cardBox.x + cardBox.width - (frameBox.x + inner.toolbarRight);
  record(left >= 16 && right >= 16, `the content is inset from the card's edges (${Math.round(left)} px left, ${Math.round(right)} px right)`);
  record(inner.toolbarLeft - inner.left >= 16, `and from its own section's edge (${Math.round(inner.toolbarLeft - inner.left)} px)`);

  await page.screenshot({ path: process.env.SHOT ?? '/tmp/threadlinks.png', fullPage: true });
  await finish(browser);
}
