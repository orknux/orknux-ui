/**
 * Admin -> External Secrets, as drawn.
 *
 * Asked for as "secrets from the filesystem (a volume on k8s), mapped into
 * workspace secrets by TypeScript or a simple regex replace of the path", and
 * then as "the same style as HTTP tools, without the check but with the number
 * of files detected; syntax highlighting and a validator on the regex; rules
 * that collapse", and then "more room above the buttons, and a description on
 * each rule", "map an arbitrary environment variable to a secret", and then
 * "split files and variables into separate rules - I hate such mixing and
 * weird syntax": files and variables are two sections, each with rules of its
 * own, matched against a path and a plain name, each numbered from 1. The
 * page names the directory and how the last read went;
 * each rule is a numbered row that folds to one line and says how many files
 * it places, tried against the files a moment after each change; a pattern is
 * drawn in colour and a broken one - or a replacement naming a group the
 * pattern does not have - is marked and said under the rule; a TypeScript rule
 * opens an editor; and Save sends a TypeScript rule compiled, beside the
 * TypeScript it was written in.
 *
 * The server's half is FileSecretSyncTest. Here the calls are answered at the
 * page's edge, so nothing on the server is changed.
 */
import { BASE, open, record, finish } from './suite/harness.mjs';

const { browser, page } = await open({ viewport: { width: 1440, height: 1000 } });

const STATE = {
  directory: '/var/run/secrets/orknux', environmentNamed: ['GITHUB_*'], environment: ['GITHUB_TEST_TOKEN_PLAT'], available: true, rules: [],
  lastSyncedAt: new Date().toISOString(), files: 2, added: [], changed: [], removed: [],
  notes: ['README: no rule places it'], failure: null,
};
const sent = [];
await page.route('**/graphql', async (route) => {
  const body = route.request().postDataJSON() ?? {};
  const query = body.query ?? '';
  if (query.includes('query FileSecrets')) return route.fulfill({ json: { data: { fileSecrets: STATE } } });
  if (query.includes('PreviewFileSecretRules')) {
    sent.push(['preview', body.variables.rules]);
    const placed = body.variables.rules.some((rule) => rule.source === 'FILES');
    const env = body.variables.rules.some((rule) => rule.source === 'ENVIRONMENT');
    return route.fulfill({ json: { data: { previewFileSecretRules: [
      placed
        ? { path: 'engineering/production/DB_PASSWORD', source: 'FILES', rule: 1, workspaceId: '1', workspaceName: 'engineering', catalog: 'production', name: 'DB_PASSWORD', skipped: null }
        : { path: 'engineering/production/DB_PASSWORD', source: 'FILES', rule: null, workspaceId: null, workspaceName: null, catalog: null, name: null, skipped: 'no rule places it' },
      { path: 'README', source: 'FILES', rule: null, workspaceId: null, workspaceName: null, catalog: null, name: null, skipped: 'no rule places it' },
      env
        ? { path: 'GITHUB_TEST_TOKEN_PLAT', source: 'ENVIRONMENT', rule: 1, workspaceId: '1', workspaceName: 'engineering', catalog: 'environment', name: 'GITHUB_TEST_TOKEN_PLAT', skipped: null }
        : { path: 'GITHUB_TEST_TOKEN_PLAT', source: 'ENVIRONMENT', rule: null, workspaceId: null, workspaceName: null, catalog: null, name: null, skipped: 'no rule places it' },
    ] } } });
  }
  if (query.includes('SaveFileSecretRules')) {
    sent.push(['save', body.variables.rules]);
    const rules = body.variables.rules.map(({ scriptJs, ...rule }) => rule);
    return route.fulfill({ json: { data: { saveFileSecretRules: { ...STATE, rules, added: ['production/DB_PASSWORD'] } } } });
  }
  return route.continue();
});

await page.goto(`${BASE}/admin/external-secrets`, { waitUntil: 'domcontentloaded' });
const status = page.locator('[data-testid="file-secrets-status"]');
await status.waitFor({ timeout: 30_000 });
const said = (await status.innerText()).replace(/\s+/g, ' ');
record(said.includes('/var/run/secrets/orknux'), `the page names the mounted directory (${said.slice(0, 80)})`);
record(await page.locator('[data-testid="file-secrets-notes"]').isVisible(), 'and what the last read could not place, in the open');
const linked = await page.locator('a[href="/admin/external-secrets"]').count();
record(linked >= 1, `the Admin sidebar links to it as External Secrets (${linked})`);
const hint = await page.locator('h1').innerText();
record(!/kubernetes/i.test(said + hint), 'and names no Kubernetes');

const environment = (await page.locator('[data-testid="file-secrets-environment"]').innerText()).replace(/\s+/g, ' ');
record(environment.includes('GITHUB_TEST_TOKEN_PLAT') && !environment.includes('env:') && environment.includes('GITHUB_*'),
  `the environment variables the operator named are listed by their plain names (${environment})`);

const detected = page.locator('[data-testid="file-secrets-detected"]');
await detected.waitFor({ timeout: 10_000 });
record((await detected.innerText()).includes('2'), `the files in the directory are counted without asking (${await detected.innerText()})`);

await page.locator('[data-testid="add-regex-rule"]').click();
const rule = page.locator('[data-testid="file-secret-rule"]').first();
const pattern = rule.locator('[data-testid="rule-pattern"]');
record((await pattern.inputValue()) === '^([^/]+)/([^/]+)/([^/]+)$', 'a new rule starts from workspace/catalog/NAME');
const ruleHints = await rule.locator('button[aria-label^="About "]').count();
record(ruleHints >= 6, `every field of a rule - kind, description, pattern, workspace, catalog, name - says what it is in a (?) (${ruleHints})`);
await page.waitForFunction(() => document.querySelector('[data-testid="rule-count"]')?.textContent?.includes('1'), null, { timeout: 10_000 });
record((await rule.locator('[data-testid="rule-count"]').innerText()).includes('1'), `the rule says how many files it places (${await rule.locator('[data-testid="rule-count"]').innerText()})`);

// Drawn in colour: the groups are spans of their own under the transparent input.
const colours = await rule.evaluate((one) => {
  const layer = one.querySelector('[data-testid="rule-pattern"]')?.previousElementSibling;
  const spans = [...(layer?.querySelectorAll('span') ?? [])];
  return { spans: spans.length, colours: new Set(spans.map((span) => getComputedStyle(span).color)).size,
    typed: getComputedStyle(one.querySelector('[data-testid="rule-pattern"]')).color };
});
record(colours.spans >= 6 && colours.colours >= 3 && colours.typed === 'rgba(0, 0, 0, 0)', `the pattern is drawn in colour under a transparent input (${JSON.stringify(colours)})`);

await pattern.fill('^([^/]+)/(');
const error = rule.locator('[data-testid="rule-error"]');
await error.waitFor({ timeout: 5_000 });
record((await error.innerText()).includes('never closed') && (await pattern.getAttribute('aria-invalid')) === 'true',
  `a group left open is marked and said under the rule (${await error.innerText()})`);
await pattern.fill('^([^/]+)/([^/]+)$');
await rule.getByLabel(/^Name - /).fill('$3');
record((await error.innerText()).includes('$3'), `a replacement naming a group the pattern lacks is said too (${await error.innerText()})`);
await pattern.fill('^([^/]+)/([^/]+)/([^/]+)$');
await page.waitForTimeout(200);
record((await rule.locator('[data-testid="rule-error"]').count()) === 0, 'and both go once the pattern is right');

await rule.locator('[data-testid="rule-description"]').fill('Team secrets, by folder');
const room = await page.evaluate(() => {
  const rules = [...document.querySelectorAll('[data-testid="file-secret-rule"]')];
  const last = rules[rules.length - 1].getBoundingClientRect();
  const button = document.querySelector('[data-testid="add-regex-rule"]').getBoundingClientRect();
  return Math.round(button.top - last.bottom);
});
record(room >= 18, `the add buttons stand apart from the last rule (${room}px)`);

// Folding: one line saying what the rule does, and back.
await rule.locator('[data-testid="rule-fold"]').click();
record((await rule.getAttribute('data-open')) === 'no' && (await rule.locator('[data-testid="rule-pattern"]').count()) === 0,
  'a rule folds to one line');
const summary = (await rule.locator('[data-testid="rule-summary"]').innerText()).replace(/\s+/g, ' ');
record(summary.startsWith('Team secrets, by folder') && summary.includes('^([^/]+)/([^/]+)/([^/]+)$') && summary.includes('$1 / $2 / $3'),
  `which says what it is for, then what it does (${summary})`);
const folded = await rule.locator('[data-testid="rule-summary"]').evaluate((one) =>
  new Set([...one.querySelectorAll('span span')].map((span) => getComputedStyle(span).color)).size);
record(folded >= 3, `the folded pattern is coloured as the open one is (${folded} colours)`);
await rule.locator('[data-testid="rule-summary"]').click();
record((await rule.getAttribute('data-open')) === 'yes', 'and opens again when that line is clicked');

// A variable rule: in its own section, numbered from 1, matched against a plain name.
await page.locator('[data-testid="add-env-regex-rule"]').click();
const envRule = page.locator('[data-testid="env-secrets-rules"] [data-testid="file-secret-rule"]');
await envRule.locator('[data-testid="rule-pattern"]').waitFor({ timeout: 5_000 });
record((await envRule.count()) === 1 && (await envRule.getAttribute('data-source')) === 'ENVIRONMENT'
  && (await envRule.locator('[class*="position"]').first().innerText()).trim() === '1',
  'a variable rule sits in the variables section, numbered from 1');
record((await envRule.locator('[data-testid="rule-pattern"]').inputValue()) === '^(.+)$', 'and starts from the plain name, with no prefix to spell');
await envRule.getByLabel(/^Workspace - /).fill('engineering');
const envTable = page.locator('[data-testid="env-secrets-placements"] table');
await page.waitForFunction(() => document.querySelector('[data-testid="env-secrets-placements"] tr[data-placed="yes"]') !== null, null, { timeout: 10_000 });
record((await envTable.locator('tr[data-placed="yes"]').innerText()).includes('GITHUB_TEST_TOKEN_PLAT'), 'its own table says where each variable goes');
record((await page.locator('[data-testid="file-secrets-rules"] [data-testid="file-secret-rule"]').count()) === 1, 'and the file rules are untouched by it');
await envRule.locator('button[aria-label^="Remove rule"]').click();

await page.locator('[data-testid="add-script-rule"]').click();
const script = page.locator('[data-testid="file-secret-rule"]').nth(1);
await script.locator('.monaco-editor').waitFor({ timeout: 20_000 });
record((await script.locator('.monaco-editor').count()) === 1, 'a TypeScript rule opens an editor');
await page.locator('[data-testid="file-secrets-fold-all"]').click();
record((await page.locator('[data-testid="file-secrets-rules"] [data-testid="file-secret-rule"][data-open="no"]').count()) === 2, 'Collapse all folds every rule of its list');

const table = page.locator('[data-testid="file-secrets-placements"] table');
await table.waitFor({ timeout: 20_000 });
const skipped = (await table.locator('tr[data-placed="no"]').first().innerText()).replace(/\s+/g, ' ');
record(skipped.includes('no rule places it'), `the table says where each file goes, and why one goes nowhere (${skipped})`);
const width = await table.evaluate((one) => ({ scroll: one.scrollWidth, client: one.clientWidth }));
record(width.scroll <= width.client + 1, `inside its card (${JSON.stringify(width)})`);

await page.locator('[data-testid="file-secrets-save"]').click();
await page.waitForTimeout(800);
const saved = sent.find(([what]) => what === 'save')?.[1] ?? [];
record(saved.length === 2 && saved.every((one) => one.source === 'FILES') && saved[0].kind === 'REGEX' && saved[0].scriptJs === null && saved[0].description === 'Team secrets, by folder', `the rules are sent in order (${saved.map((one) => one.kind).join(', ')})`);
const compiled = saved[1]?.scriptJs ?? '';
record(saved[1]?.kind === 'SCRIPT' && /export default function place/.test(compiled) && !/: string/.test(compiled),
  `a TypeScript rule is sent compiled, its types gone (${compiled.slice(0, 60).replace(/\s+/g, ' ')})`);
record(saved[1]?.script?.includes('path: string') === true, 'beside the TypeScript it was written in');

await finish(browser);
