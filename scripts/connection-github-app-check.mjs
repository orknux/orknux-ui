/**
 * A connection that signs in as a GitHub App (#79): picking GitHub App as an
 * HTTP connection's auth type asks for the App ID, the Installation ID and the
 * App's private key - a secret field with the reveal eye and the choice of a
 * workspace secret, like every credential - and Test sends all three for the
 * server to mint a token with, and says which account it reached.
 *
 * Canned: the test and create mutations are captured and answered here, so
 * what the dialog sends can be read exactly. Nothing reaches the database or
 * GitHub.
 */
import { BASE, WORKSPACE, open, record, finish, chooseOption } from './suite/harness.mjs';

const { browser, page } = await open({ viewport: { width: 1440, height: 900 } });

const KEY = '-----BEGIN RSA PRIVATE KEY-----\nMIIEtest\n-----END RSA PRIVATE KEY-----';
const tested = [];
const created = [];

await page.route('**/graphql', async (route) => {
  const body = route.request().postDataJSON() ?? {};
  const query = body.query ?? '';
  if (query.includes('testNewWorkspaceConnection')) {
    tested.push(body.variables?.input);
    return route.fulfill({
      json: { data: { testNewWorkspaceConnection: { status: 'CONNECTED', message: 'GitHub gave installation 42 of App 1234 a token on orknux (selected repositories)' } } },
    });
  }
  if (query.includes('createWorkspaceConnection')) {
    created.push(body.variables?.input);
    return route.fulfill({ json: { errors: [{ message: 'canned: not added' }] } });
  }
  return route.continue();
});

await page.goto(`${BASE}/workspace/${WORKSPACE}/integrations`, { waitUntil: 'domcontentloaded' });
await page.locator('button', { hasText: /^\+ Add Connection$/ }).click();
await page.waitForSelector('#workspace-connection-name', { timeout: 20_000 });
const dialog = page.locator('dialog[open]');
await chooseOption(page, dialog.locator('#workspace-connection-type'), 'HTTP');
await dialog.locator('#workspace-connection-name').fill('GitHub as an App');
await dialog.locator('#workspace-connection-url').fill('https://api.github.com');

// Before the App is chosen, none of its fields are there.
record((await dialog.locator('#workspace-connection-github-app-id').count()) === 0, 'a bearer token asks for no App id');
await chooseOption(page, dialog.locator('#workspace-connection-auth'), 'GITHUB_APP');
await page.waitForTimeout(200);

const appId = dialog.locator('#workspace-connection-github-app-id');
const installation = dialog.locator('#workspace-connection-github-installation');
record((await appId.count()) === 1 && (await installation.count()) === 1, 'GitHub App asks for the App ID and the Installation ID');
const keyLabel = (await dialog.locator('label[for="workspace-connection-secret"]').innerText().catch(() => '')).trim();
record(/Private key/.test(keyLabel), `the credential is the App's private key (${keyLabel})`);

const test = dialog.getByRole('button', { name: 'Test Connection' });
record(await test.isDisabled(), 'Test waits for the App id, the installation and the key');
await appId.fill('1234');
await installation.fill('42');
await dialog.locator('#workspace-connection-secret').fill(KEY);
await page.waitForTimeout(150);

// The key is masked like every credential, and its eye shows it.
const masked = await dialog.locator('#workspace-connection-secret').getAttribute('type');
const eye = dialog.locator('#workspace-connection-secret').locator('xpath=..').locator('button[aria-label]');
record(masked === 'password' && (await eye.count()) >= 1, `the private key is masked with an eye to show it (type=${masked})`);
// And it may be a workspace secret instead, as every credential may.
const source = dialog.getByRole('tablist', { name: /Where the Private key comes from/ });
record((await source.getByRole('tab', { name: 'Reference' }).count()) === 1, 'the key can be read from a workspace secret instead');

record(await test.isEnabled(), 'with all three, Test can be pressed');
await test.click();
const result = dialog.getByTestId('connection-draft-check');
await result.waitFor({ timeout: 5_000 }).catch(() => undefined);
const sent = tested.at(-1) ?? {};
record(
  sent.authType === 'GITHUB_APP' && sent.clientId === '1234' && sent.installationId === '42' && (sent.secret ?? '').replace(/\s/g, '') === KEY.replace(/\s/g, '') && sent.type === 'HTTP',
  `Test sends the App id, the installation and the key (${JSON.stringify({ ...sent, secret: sent.secret ? '[key]' : sent.secret })})`,
);
record(/installation 42 .* on orknux/.test((await result.textContent().catch(() => '')) ?? ''), 'and says which installation and account it reached');

// Changing the installation takes the answer away, since it no longer describes the form.
await installation.fill('43');
await page.waitForTimeout(200);
record((await result.count()) === 0, 'changing the installation clears the old answer');

// Add sends the same three.
await dialog.getByRole('button', { name: 'Add Connection' }).click();
await page.waitForTimeout(400);
const added = created.at(-1) ?? {};
record(added.authType === 'GITHUB_APP' && added.clientId === '1234' && added.installationId === '43', `Add Connection sends them too (${added.authType}, ${added.clientId}, ${added.installationId})`);

await finish(browser);
