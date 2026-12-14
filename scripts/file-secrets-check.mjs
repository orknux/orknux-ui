/**
 * Admin -> Secrets from files, as drawn.
 *
 * Asked for as "secrets from the filesystem (a volume on k8s), mapped into
 * workspace secrets by TypeScript or a simple regex replace of the path". The
 * page names the directory the operator mounted and how the last read went,
 * its notes in the open; a regular expression rule asks for the pattern and
 * the three replacements, a TypeScript rule opens an editor; Preview draws
 * where each file would go, a file no rule places saying why; and Save sends
 * a TypeScript rule compiled, the JavaScript beside the TypeScript, as every
 * function is kept.
 *
 * The server's half is FileSecretSyncTest, run against a real directory laid
 * out as the kubelet lays one. Here the four calls are answered at the page's
 * edge, so nothing on the server is changed.
 */
import { BASE, open, record, finish } from './suite/harness.mjs';

const { browser, page } = await open({ viewport: { width: 1440, height: 1000 } });

const STATE = {
  directory: '/var/run/secrets/orknux', available: true, rules: [],
  lastSyncedAt: new Date().toISOString(), files: 3, added: [], changed: [], removed: [],
  notes: ['README: no rule places it'], failure: null,
};
const sent = [];
await page.route('**/graphql', async (route) => {
  const body = route.request().postDataJSON() ?? {};
  const query = body.query ?? '';
  if (query.includes('query FileSecrets')) return route.fulfill({ json: { data: { fileSecrets: STATE } } });
  if (query.includes('PreviewFileSecretRules')) {
    sent.push(['preview', body.variables.rules]);
    return route.fulfill({ json: { data: { previewFileSecretRules: [
      { path: 'engineering/production/DB_PASSWORD', rule: 1, workspaceId: '1', workspaceName: 'engineering', catalog: 'production', name: 'DB_PASSWORD', skipped: null },
      { path: 'README', rule: null, workspaceId: null, workspaceName: null, catalog: null, name: null, skipped: 'no rule places it' },
    ] } } });
  }
  if (query.includes('SaveFileSecretRules')) {
    sent.push(['save', body.variables.rules]);
    const rules = body.variables.rules.map(({ scriptJs, ...rule }) => rule);
    return route.fulfill({ json: { data: { saveFileSecretRules: { ...STATE, rules, added: ['production/DB_PASSWORD'] } } } });
  }
  return route.continue();
});

await page.goto(`${BASE}/admin/file-secrets`, { waitUntil: 'domcontentloaded' });
const status = page.locator('[data-testid="file-secrets-status"]');
await status.waitFor({ timeout: 30_000 });
const said = (await status.innerText()).replace(/\s+/g, ' ');
record(said.includes('/var/run/secrets/orknux'), `the page names the mounted directory (${said.slice(0, 80)})`);
record(await page.locator('[data-testid="file-secrets-notes"]').isVisible(), 'and what the last read could not place, in the open');
const linked = await page.locator('a[href="/admin/file-secrets"]').count();
record(linked >= 1, `the Admin sidebar links to it (${linked})`);

await page.locator('[data-testid="add-regex-rule"]').click();
const rule = page.locator('[data-testid="file-secret-rule"]').first();
record((await rule.locator('input').count()) === 4, 'a regular expression rule asks for a pattern and three replacements');
record((await rule.locator('[data-testid="rule-pattern"]').inputValue()) === '^([^/]+)/([^/]+)/([^/]+)$', 'starting from workspace/catalog/NAME');

await page.locator('[data-testid="add-script-rule"]').click();
const script = page.locator('[data-testid="file-secret-rule"]').nth(1);
await script.locator('.monaco-editor').waitFor({ timeout: 20_000 });
record((await script.locator('.monaco-editor').count()) === 1, 'a TypeScript rule opens an editor');

await page.locator('[data-testid="file-secrets-preview"]').click();
const table = page.locator('[data-testid="file-secrets-placements"]');
await table.waitFor({ timeout: 20_000 });
const placed = await table.locator('tr[data-placed="yes"]').count();
const skipped = (await table.locator('tr[data-placed="no"]').innerText()).replace(/\s+/g, ' ');
record(placed === 1 && skipped.includes('no rule places it'), `Preview draws where each file goes, and why one goes nowhere (${skipped})`);
const width = await table.evaluate((one) => ({ scroll: one.scrollWidth, client: one.clientWidth }));
record(width.scroll <= width.client + 1, `inside its card (${JSON.stringify(width)})`);

await page.locator('[data-testid="file-secrets-save"]').click();
await page.waitForTimeout(800);
const saved = sent.find(([what]) => what === 'save')?.[1] ?? [];
record(saved.length === 2 && saved[0].kind === 'REGEX' && saved[0].scriptJs === null, `the rules are sent in order (${saved.map((one) => one.kind).join(', ')})`);
const compiled = saved[1]?.scriptJs ?? '';
record(saved[1]?.kind === 'SCRIPT' && /export default function place/.test(compiled) && !/: string/.test(compiled),
  `a TypeScript rule is sent compiled, its types gone (${compiled.slice(0, 60).replace(/\s+/g, ' ')})`);
record(saved[1]?.script?.includes('path: string') === true, 'beside the TypeScript it was written in');

await finish(browser);
