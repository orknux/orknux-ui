import { BASE, open, record, finish, drawn } from './suite/harness.mjs';

const { browser, page } = await open();
const release = {
  slug: 'reports', author: 'Reports team', name: 'Weekly reports', tags: ['reports'],
  summary: 'Weekly', description: 'Prepare a report', formatVersion: 1, published: '2026-01-02T00:00:00Z',
};
let installed;
let published;
await page.route('**/graphql', async route => {
  const { query, variables } = route.request().postDataJSON();
  if (query.includes('marketTemplates')) {
    return route.fulfill({ json: { data: { marketTemplates: [
      { ...release, version: '2', versions: [
        { version: '2', published: release.published, notes: 'Added a check' },
        { version: '1', published: release.published, notes: 'First release' },
      ] },
    ] } } });
  }
  if (query.includes('marketTemplate')) {
    const envelope = JSON.stringify({ formatVersion: 1, components: [{
      kind: 'WORKFLOW', name: 'Report', nodes: [
        { key: 'a', name: 'Start', kind: 'TRIGGER', x: -100, y: 30 },
        { key: 'b', name: 'Send ' + variables.version, kind: 'ACTION', x: 220, y: 150 },
      ], edges: [{ source: 'a', target: 'b' }],
    }] });
    return route.fulfill({ json: { data: { marketTemplate: {
      ...release, version: variables.version, envelope,
      versions: [{ version: variables.version, published: release.published, notes: variables.version === '1' ? 'First release' : 'Added a check' }],
    } } } });
  }
  if (query.includes('createComponentTemplate')) {
    installed = variables.input;
    return route.fulfill({ json: { data: { createComponentTemplate: { id: '98' } } } });
  }
  if (query.includes('componentTemplate(id:') && variables.id === '98') {
    return route.fulfill({ json: { data: { componentTemplate: {
      id: '98', name: release.name, description: release.description, usable: true, formatVersion: 1,
      contents: [{ kind: 'WORKFLOW', name: 'Report' }], createdBy: 'Test', createdAt: release.published,
      fromPlugin: null, ofModels: false, ofIntegrations: false,
    } } } });
  }
  if (query.includes('componentTemplateEnvelope')) {
    return route.fulfill({ json: { data: { componentTemplateEnvelope: installed.envelope } } });
  }
  if (query.includes('templatePublisherConfigured')) {
    return route.fulfill({ json: { data: { templatePublisherConfigured: false } } });
  }
  if (query.includes('publishMarketTemplate')) {
    published = variables;
    return route.fulfill({ json: { data: { publishMarketTemplate: true } } });
  }
  return route.fallback();
});

await page.goto(BASE + '/admin/templates', { waitUntil: 'domcontentloaded' });
await drawn(page, 'Templates');
const market = page.getByRole('button', { name: 'Marketplace', exact: true });
if (!record(await market.isVisible(), 'Templates offers the marketplace')) await finish(browser);
await market.click();
const dialog = page.getByRole('dialog');
await dialog.locator('svg text').getByText('Send 2', { exact: true }).waitFor();
const start = await dialog.locator('svg text').getByText('Start', { exact: true }).boundingBox();
const end = await dialog.locator('svg text').getByText('Send 2', { exact: true }).boundingBox();
record(start && end && end.x > start.x && end.y > start.y, 'the workflow keeps the relative node positions');
record(await dialog.locator('svg line').count() === 1, 'the preview connects the nodes');
await dialog.getByLabel('Version').selectOption('1');
await dialog.locator('svg text').getByText('Send 1', { exact: true }).waitFor();
record(await dialog.getByText('First release').isVisible(), 'the older release shows its own notes');
await dialog.getByRole('button', { name: 'Install', exact: true }).click();
await dialog.waitFor({ state: 'hidden' });
record(installed?.envelope.includes('Send 1') && !installed.replace, 'only the previewed release is installed without replacement');
await page.goto(BASE + '/admin/templates/98', { waitUntil: 'domcontentloaded' });
await page.getByRole('button', { name: 'Publish to marketplace' }).click();
await dialog.getByLabel('Key', { exact: true }).fill('weekly-report');
await dialog.getByLabel('Version', { exact: true }).fill('1.0');
await dialog.getByLabel('Summary').fill('Reports');
await dialog.getByLabel('Publisher token').fill('test-publisher');
await dialog.getByRole('button', { name: 'Publish', exact: true }).click();
record(!published && await dialog.isVisible(), 'the file must be reviewed before sharing');
await dialog.getByRole('checkbox').check();
await dialog.getByRole('button', { name: 'Publish', exact: true }).click();
await dialog.waitFor({ state: 'hidden' });
record(published?.input.envelope === installed.envelope && published.id === '98', 'the reviewed file goes with its template id');
await finish(browser);
