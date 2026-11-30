/**
 * A plugin's kind of connection that can show a client certificate - Kafka,
 * for a cluster with mutual TLS - is given a certificate box and a private-key
 * field; a kind that cannot is given neither.
 *
 * The Add dialog sends both as typed, the certificate with its line breaks;
 * the settings page shows the stored certificate whole and the key only as
 * stored, sends the certificate back on Save and leaves the key alone until
 * a new one is typed.
 *
 * Canned: the kinds, the create and the update are answered here, so what the
 * page sends can be read exactly. Nothing reaches the database.
 */
import { BASE, WORKSPACE, open, record, finish, chooseOption } from './suite/harness.mjs';

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 900 } });

const CERTIFICATE = '-----BEGIN CERTIFICATE-----\nMIIBszCCAVmgAwIBAgIU\nAAAA\n-----END CERTIFICATE-----';
const KEY = '-----BEGIN PRIVATE KEY-----MIIEvQIBADANBgkqhkiG9w0BAQEFAASC-----END PRIVATE KEY-----';

const SECURED = {
  id: 'streams/cluster', name: 'cluster', label: 'Stream cluster', description: null,
  urlPlaceholder: 'broker-1:9093', defaultUrl: null, guide: null, checks: false, clientCertificate: true,
  fields: [], pluginKey: 'streams', pluginName: 'Streams',
};
const PLAIN = { ...SECURED, id: 'streams/plain', name: 'plain', label: 'Plain streams', clientCertificate: false };

const created = [];
const updated = [];
let stored = null;

await page.route('**/graphql', async (route) => {
  const body = route.request().postDataJSON() ?? {};
  const query = body.query ?? '';
  if (query.includes('pluginConnectionTypes')) {
    const answered = await route.fetch();
    const json = await answered.json();
    if (json.data) json.data.pluginConnectionTypes = [SECURED, PLAIN];
    return route.fulfill({ response: answered, json });
  }
  if (query.includes('createWorkspaceConnection')) {
    created.push(body.variables?.input);
    return route.fulfill({ json: { errors: [{ message: 'canned: not created' }] } });
  }
  if (stored !== null && query.includes('updateWorkspaceConnection')) {
    updated.push(body.variables?.input);
    return route.fulfill({ json: { data: { updateWorkspaceConnection: stored } } });
  }
  if (stored !== null && query.includes('workspaceConnection(')) {
    return route.fulfill({ json: { data: { workspaceConnection: stored } } });
  }
  return route.continue();
});

await page.goto(`${BASE}/workspace/${WORKSPACE}/integrations`, { waitUntil: 'domcontentloaded' });
await page.locator('button', { hasText: /^\+ Add Connection$/ }).click();
await page.waitForSelector('#workspace-connection-name', { timeout: 20_000 });
const dialog = page.locator('dialog[open]');

await chooseOption(page, dialog.locator('#workspace-connection-type'), 'streams/plain');
await page.waitForTimeout(300);
record(await dialog.locator('[data-client-certificate]').count() === 0, 'a kind that cannot show a certificate is offered none');

await chooseOption(page, dialog.locator('#workspace-connection-type'), 'streams/cluster');
await page.waitForTimeout(300);
const certificateBox = dialog.locator('#workspace-connection-client-certificate');
const keyBox = dialog.locator('#workspace-connection-client-key');
record(await certificateBox.count() === 1 && await keyBox.count() === 1, 'a kind that can is offered a certificate box and a key field');
record(await certificateBox.evaluate((box) => box.tagName) === 'TEXTAREA', 'the certificate is a box of several lines');
record(await dialog.locator('[role=tablist][aria-label="Where the Client certificate comes from"]').count() === 1,
  'the certificate can be read from a workspace secret, as its key can');
const sizes = await dialog.evaluate((element) => {
  const name = element.querySelector('#workspace-connection-name').closest('div').getBoundingClientRect();
  const box = element.querySelector('#workspace-connection-client-certificate').getBoundingClientRect();
  return { name: Math.round(name.width), box: Math.round(box.width), left: Math.round(Math.abs(name.left - box.left)), height: Math.round(box.height) };
});
record(Math.abs(sizes.name - sizes.box) <= 1 && sizes.left <= 1, `it lines up with the form's other boxes (${JSON.stringify(sizes)})`);
record(sizes.height >= 70, `and shows several lines at once (${sizes.height}px)`);

await dialog.locator('#workspace-connection-name').fill('Certificate check');
await dialog.locator('#workspace-connection-url').fill('broker-1:9093');
await certificateBox.fill(CERTIFICATE);
await keyBox.fill(KEY);
await dialog.locator('button[type=submit]').click();
await page.waitForTimeout(800);
const sent = created.at(-1) ?? {};
record(sent.clientCertificate === CERTIFICATE, `Add sends the certificate with its line breaks (${JSON.stringify(sent.clientCertificate)})`);
record(sent.clientKey === KEY, 'and the key');
await page.keyboard.press('Escape');

// The settings page of a connection of that kind: a real row, worn as the canned kind.
const { workspaceConnections } = await graphql('query($w: ID!) { workspaceConnections(workspaceId: $w) { id } }', { w: WORKSPACE });
const real = workspaceConnections[0];
if (real === undefined) {
  record(false, 'the workspace has a connection to open the settings page of');
} else {
  const full = await page.evaluate(async (id) => {
    const answer = await fetch('/graphql', {
      method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ query: 'query($id: ID!) { workspaceConnection(id: $id) { id workspaceId name type pluginType url description urlOverride grantNewAgents effectiveUrl authType headers { name value } pluginFields { name value } inherited secretSet secretVariableId secretVariableName secretVariableCatalog secretVariableMissing appTokenSet appTokenVariableId appTokenVariableName appTokenVariableCatalog appTokenVariableMissing userTokenSet userTokenVariableId userTokenVariableName userTokenVariableCatalog userTokenVariableMissing clientCertificate clientCertificateVariableId clientCertificateVariableName clientCertificateVariableCatalog clientCertificateVariableMissing clientKeySet clientKeyVariableId clientKeyVariableName clientKeyVariableCatalog clientKeyVariableMissing clientKeyPasswordSet clientKeyPasswordVariableId clientKeyPasswordVariableName clientKeyPasswordVariableCatalog clientKeyPasswordVariableMissing smtpPort smtpUsername smtpFrom smtpSecurity status lastCheckMessage lastCheckedAt } }', variables: { id } }),
    });
    return (await answer.json()).data?.workspaceConnection ?? null;
  }, real.id);
  stored = { ...full, type: 'HTTP', pluginType: 'streams/cluster', authType: 'NONE', clientCertificate: CERTIFICATE, clientCertificateVariableId: null, clientKeySet: true, clientKeyVariableId: null, clientKeyPasswordSet: false, clientKeyPasswordVariableId: null };
  await page.goto(`${BASE}/workspace/${WORKSPACE}/integrations/connections/${real.id}`, { waitUntil: 'domcontentloaded' });
  const shown = page.locator('#connection-client-certificate');
  await shown.waitFor({ timeout: 20_000 }).catch(() => undefined);
  record(await shown.inputValue().catch(() => '') === CERTIFICATE, 'the settings page shows the stored certificate whole');
  const key = page.locator('#connection-client-key');
  record(await key.getAttribute('type') === 'password' && (await key.inputValue()) !== KEY, 'and the key only as stored, never its value');

  await shown.fill(`${CERTIFICATE}\n`);
  const save = page.getByRole('button', { name: /^Save/ }).first();
  await save.click().catch(() => undefined);
  await page.waitForTimeout(900);
  const first = updated.at(-1) ?? {};
  record(first.clientCertificate === CERTIFICATE, `Save sends the certificate back, trimmed (${JSON.stringify(first.clientCertificate)})`);
  record(!('clientKey' in first) && !('clientKeyVariableId' in first), `and leaves the stored key alone (${JSON.stringify(Object.keys(first))})`);

  await key.click();
  await key.fill(KEY);
  await save.click().catch(() => undefined);
  await page.waitForTimeout(900);
  record(updated.at(-1)?.clientKey === KEY, 'a new key typed is sent');
}

await finish(browser);
