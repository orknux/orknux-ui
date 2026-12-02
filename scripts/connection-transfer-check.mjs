/**
 * A connection goes out as a file and comes back in, from the Integrations page.
 *
 * Each connection row has an Export beside its settings, which asks whether
 * the credentials go too and saves that connection in a file named after it:
 * by default without them, and with them as plain text when chosen. The Connections card's Import reads such a file back: the connection
 * is added, and the line under the heading links it as needing a credential.
 *
 * Makes its own connection, and removes it.
 */
import { BASE, WORKSPACE, open, record, finish } from './suite/harness.mjs';

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 1000 } });
const stamp = Date.now();
const NAME = `zz export ${stamp}`;
const SECRET = `tok-${stamp}-secret`;

async function cleanup() {
  const { workspaceConnections } = await graphql('query($w: ID!) { workspaceConnections(workspaceId: $w) { id name } }', { w: WORKSPACE }).catch(() => ({ workspaceConnections: [] }));
  for (const held of (workspaceConnections ?? []).filter((one) => one.name === NAME)) {
    await graphql('mutation($id: ID!) { disconnectWorkspaceConnection(id: $id) }', { id: held.id }).catch(() => undefined);
  }
}

try {
  await graphql(`mutation($w: ID!) { createWorkspaceConnection(input: {
      workspaceId: $w, name: "${NAME}", type: HTTP, url: "http://export.invalid/api", authType: BEARER_TOKEN, secret: "${SECRET}"
    }) { id } }`, { w: WORKSPACE });
  await page.goto(`${BASE}/workspace/${WORKSPACE}/integrations`, { waitUntil: 'domcontentloaded' });
  await page.getByTestId('connections-import').waitFor({ timeout: 20_000 });

  await page.getByPlaceholder('Search connections...').fill(NAME);
  const button = page.locator(`[data-testid="connection-export"][aria-label="Export ${NAME}"]`);
  await button.waitFor({ timeout: 10_000 }).catch(() => undefined);
  const placed = await button.evaluate((held) => {
    const settings = held.parentElement?.querySelector('a[href*="/integrations/connections/"]');
    if (!settings) return null;
    const a = held.getBoundingClientRect();
    const b = settings.getBoundingClientRect();
    return { centres: Math.round(Math.abs((a.top + a.height / 2) - (b.top + b.height / 2))), height: Math.round(a.height), settingsHeight: Math.round(b.height), before: a.right <= b.left };
  }).catch(() => null);
  record(placed !== null && placed.centres <= 1 && placed.height === placed.settingsHeight && placed.before,
    `a connection row offers Export beside its settings (${JSON.stringify(placed)})`);

  /** Export through the row's dialog, with or without the credentials; the downloaded text, and the download. */
  async function exportVia(choice) {
    await button.click().catch(() => undefined);
    const dialog = page.getByTestId('connection-export-dialog');
    await dialog.waitFor({ timeout: 10_000 }).catch(() => undefined);
    await page.getByTestId(choice).check().catch(() => undefined);
    const waitingFor = page.waitForEvent('download', { timeout: 10_000 }).catch(() => null);
    await page.getByTestId('connection-export-download').click().catch(() => undefined);
    const got = await waitingFor;
    // The dialog closes once the file is written; reopening before then finds the old one, choice and all.
    await dialog.waitFor({ state: 'hidden', timeout: 10_000 }).catch(() => undefined);
    let body = '';
    if (got !== null) {
      const chunks = [];
      for await (const chunk of await got.createReadStream()) chunks.push(chunk);
      body = Buffer.concat(chunks).toString('utf8');
    }
    return { got, body };
  }
  const withKeys = await exportVia('connection-export-with');
  record(withKeys.body.includes(SECRET) && JSON.parse(withKeys.body || '{}').connections?.[0]?.credentialNeeded === false,
    'Export with credentials writes them into the file, and marks none as needed');
  const defaultChoice = await (async () => {
    // Read at the moment the dialog opens, not once it has settled: a choice reset only
    // after opening shows the last export's for a render, which a slow machine catches.
    await page.evaluate(() => {
      const dialog = document.querySelector('[data-testid="connection-export-dialog"]');
      window.__exportOpenedWith = null;
      new MutationObserver((_, watcher) => {
        if (!dialog.open) return;
        window.__exportOpenedWith = dialog.querySelector('[data-testid="connection-export-without"]').checked;
        watcher.disconnect();
      }).observe(dialog, { attributes: true, attributeFilter: ['open'] });
    }).catch(() => undefined);
    await button.click().catch(() => undefined);
    await page.getByTestId('connection-export-dialog').waitFor({ timeout: 10_000 }).catch(() => undefined);
    const atOpening = await page.evaluate(() => window.__exportOpenedWith).catch(() => null);
    const checked = atOpening === true && await page.getByTestId('connection-export-without').isChecked().catch(() => false);
    await page.keyboard.press('Escape');
    return checked;
  })();
  record(defaultChoice, 'the dialog starts at Without credentials');

  const { got: download, body: exportedText } = await exportVia('connection-export-without');
  const text = exportedText;
  const file = text ? JSON.parse(text) : null;
  record(file?.format === 'orknux-integrations' && file.connections?.length === 1 && file.connections[0].name === NAME
    && download?.suggestedFilename() === `${NAME.replace(/[^\w.-]+/g, '-')}.orkx.json`,
    `Export saves that connection in a file named after it (${download?.suggestedFilename()})`);
  record(text !== '' && !text.includes(SECRET) && file.connections[0].credentialNeeded === true,
    'and leaves its credential behind, marked as needed');

  await cleanup();
  await page.reload({ waitUntil: 'domcontentloaded' });
  const importer = page.getByTestId('connections-import');
  await importer.waitFor({ timeout: 20_000 });
  const inHeader = await importer.evaluate((held) => held.closest('section')?.querySelector('h2')?.textContent ?? null);
  record(inHeader === 'Connections', `the Connections card has an Import (${inHeader})`);
  const choosing = page.waitForEvent('filechooser', { timeout: 10_000 });
  await importer.click();
  await (await choosing).setFiles({ name: download?.suggestedFilename() ?? 'connection.orkx.json', mimeType: 'application/json', buffer: Buffer.from(text) });
  const note = page.getByTestId('integrations-template-note');
  await note.waitFor({ timeout: 10_000 }).catch(() => undefined);
  const said = (await note.innerText().catch(() => '')).trim();
  const needs = await page.locator(`[data-needs-credential="${NAME}"]`).count();
  record(said.includes('1 connections added') && needs === 1, `Import brings it back and asks for its credential (${said})`);
  await page.getByPlaceholder('Search connections...').fill(NAME);
  await page.waitForTimeout(600);
  const row = await page.locator(`[data-testid="connection-export"][aria-label="Export ${NAME}"]`).count();
  record(row === 1, 'and the connection is listed again');

  await page.getByTestId('connections-import-file').setInputFiles({ name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from('{}') });
  const error = page.getByTestId('connections-transfer-error');
  await error.waitFor({ timeout: 10_000 }).catch(() => undefined);
  const refused = (await error.innerText().catch(() => '')).trim();
  record(refused === 'That is not an integrations file.', `a file that is not one is refused in words (${refused})`);
} finally {
  await cleanup();
}

await finish(browser);
