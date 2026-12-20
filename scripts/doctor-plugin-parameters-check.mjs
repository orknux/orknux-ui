/**
 * Admin -> Doctor's Plugin parameters card lists what is missing as a nested
 * list - each workspace, under it each plugin, under that each parameter left
 * empty - with the workspace linking to its Plugins page, rather than one long
 * sentence. Loads a scratch plugin with a required parameter nobody has set,
 * and unloads it again.
 */
import { BASE, WORKSPACE, open, record, finish } from './suite/harness.mjs';

const KEY = 'zzdoctorscratch';
const SOURCE = `export default class Scratch extends OrknuxPlugin {
  id() { return '${KEY}'; }
  apiVersion() { return 1; }
  parameters() {
    return [new OrknuxParameter({ name: 'scratchToken', description: 'Required, and never set.', type: 'string' })];
  }
}
`;

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 1000 } });

const unloadMine = async () => {
  const { plugins } = await graphql(`query { plugins { id key } }`);
  const mine = plugins.find((one) => one.key === KEY);
  if (mine === undefined) return false;
  await graphql(`mutation ($id: ID!) { unloadPlugin(id: $id) }`, { id: mine.id });
  return true;
};

if (await unloadMine()) console.log('NOTE: swept a scratch plugin from an earlier run');

try {
  const loaded = await page.request.post(`${BASE}/api/plugins`, {
    multipart: { file: { name: `${KEY}.js`, mimeType: 'text/javascript', buffer: Buffer.from(SOURCE, 'utf8') } },
  });
  record(loaded.ok(), `the scratch plugin loads (${loaded.status()})`);
  // A plugin is loaded switched off until somebody switches it on, and only a switched-on plugin is asked about.
  const { plugins } = await graphql(`query { plugins { id key enabled } }`);
  const mine = plugins.find((one) => one.key === KEY);
  if (mine !== undefined && !mine.enabled) await graphql(`mutation ($id: ID!) { setPluginEnabled(id: $id, enabled: true) { id } }`, { id: mine.id });
  const { workspace } = await graphql('query ($id: ID!) { workspace(id: $id) { name } }', { id: WORKSPACE });

  await page.goto(`${BASE}/admin/doctor`, { waitUntil: 'domcontentloaded' });
  const card = page.locator('div', { has: page.locator('span', { hasText: /^Plugin parameters$/ }) }).last();
  await card.waitFor({ timeout: 20_000 });
  const tree = card.locator('[data-doctor-tree]').first();
  await tree.waitFor({ timeout: 5_000 }).catch(() => undefined);
  record((await tree.count()) === 1, 'the card draws a list, not one sentence');

  // By its whole name: on CI the second worker's copy is "Northwind Support #2", which holds the first's name too.
  const exactly = new RegExp(`^${workspace.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`);
  const link = tree.locator(':scope > li > a').filter({ hasText: exactly }).first();
  record((await link.count()) === 1, `the workspace ${workspace.name} is an entry of it`);
  record((await link.getAttribute('href').catch(() => null)) === `/workspace/${WORKSPACE}/plugins`, 'linking its Plugins page');
  // `has` is read from inside each item, so it names the link from there and not from the tree.
  const entry = tree.locator(':scope > li').filter({ has: page.locator(':scope > a', { hasText: exactly }) });
  const plugin = entry.locator('li', { hasText: KEY }).first();
  record((await plugin.count()) === 1, 'under it, the plugin');
  record((await plugin.locator('li', { hasText: 'scratchToken' }).count()) === 1, 'and under that, the parameter it lacks');
} finally {
  await unloadMine();
}

await browser.close();
finish();
