/**
 * A plugin's preset of a built-in kind of connection - Gmail's SMTP and IMAP
 * servers - on the three screens that show one.
 *
 * A plugin may declare a preset rather than a kind of HTTP host: `basedOn:
 * 'SMTP'` and the provider's server. Add Connection offers it under its label;
 * choosing it opens the built-in kind's own form with the server filled in and
 * the host shown rather than typed, and what is saved is an ordinary SMTP or
 * IMAP connection carrying `preset: <id>`.
 *
 * What is asserted:
 *
 *   the dialog  - the Type menu offers each preset by its label under From
 *                 plugins; choosing Gmail (send) fills in smtp.gmail.com (read
 *                 only), STARTTLS and 587, names the connection, shows the
 *                 plugin's guide beside the form, and needs only a user name
 *                 and a password - the From is the user name where left empty;
 *                 what is sent is `type: SMTP`, `preset: gmail/gmail_smtp` and
 *                 that server. Gmail (inbox) fills in imap.gmail.com, TLS, 993
 *                 and INBOX; leaving the preset for plain SMTP frees the host
 *                 and empties it.
 *   the list    - a connection made from a preset reads as the preset's label,
 *                 not as Email (SMTP).
 *   the page    - its Type menu stands on the preset, the mail server is shown
 *                 locked rather than typed, and picking Email (SMTP) over it
 *                 frees the host and sends `preset: ""`.
 *
 * Canned, as plugin-connection-kind-check is: no fixture loads a plugin that
 * declares a preset, so `pluginConnectionPresets` is answered here, one of the
 * check's own SMTP connections is said to wear `gmail/gmail_smtp` on the way
 * back, and the create and update mutations are captured and answered rather
 * than sent on. What the server does with a preset - its host written in, a
 * mismatch refused - is PluginConnectionPresetsTest's.
 *
 * Its own connection, made and removed over GraphQL, and swept at the start in
 * case an earlier run was killed before it could remove it.
 */
import { BASE, WORKSPACE, drawn, open, record, finish, chooseOption, chosenOption, selectControl } from './suite/harness.mjs';

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 1000 } });

const PREFIX = 'zz preset check';
const STAMP = Date.now();
const WORN = `${PREFIX} gmail ${STAMP}`;

const PRESETS = [
  {
    id: 'gmail/gmail_smtp',
    name: 'gmail_smtp',
    label: 'Gmail (send)',
    description: 'Send as a Google account',
    guide: '## An app password\n\nGoogle takes **an app password** here, not the account\'s own.',
    basedOn: 'SMTP',
    url: 'smtp.gmail.com',
    smtpPort: 587,
    smtpSecurity: 'STARTTLS',
    mailFolder: null,
    pluginKey: 'gmail',
    pluginName: 'Gmail',
  },
  {
    id: 'gmail/gmail_imap',
    name: 'gmail_imap',
    label: 'Gmail (inbox)',
    description: null,
    guide: null,
    basedOn: 'IMAP',
    url: 'imap.gmail.com',
    smtpPort: 993,
    smtpSecurity: 'TLS',
    mailFolder: 'INBOX',
    pluginKey: 'gmail',
    pluginName: 'Gmail',
  },
];

let made = null;
const sent = { create: null, update: null };
let canned = false;

const answer = (route, data) =>
  route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data }) });

await page.route('**/graphql', async (route) => {
  try {
    const body = route.request().postDataJSON() ?? {};
    const query = String(body.query ?? '');
    const variables = body.variables ?? {};
    if (!canned) return await route.continue();

    if (query.includes('pluginConnectionPresets')) {
      return await answer(route, { pluginConnectionPresets: PRESETS });
    }
    if (query.includes('mutation CreateWorkspaceConnection')) {
      sent.create = variables.input;
      return await answer(route, {
        createWorkspaceConnection: { ...(await stored(made)), id: '999997', name: variables.input.name, preset: variables.input.preset ?? null },
      });
    }
    if (query.includes('mutation UpdateWorkspaceConnection')) {
      sent.update = variables.input;
      const held = await stored(variables.id);
      return await answer(route, {
        updateWorkspaceConnection: { ...held, preset: variables.input.preset === '' ? null : 'gmail/gmail_smtp' },
      });
    }
    if (query.includes('workspaceConnections(') || query.includes('workspaceConnection(')) {
      const real = await route.fetch();
      const parsed = await real.json();
      const wear = (one) => (one !== null && one.name === WORN ? { ...one, preset: 'gmail/gmail_smtp' } : one);
      if (parsed.data?.workspaceConnections !== undefined) {
        parsed.data.workspaceConnections = parsed.data.workspaceConnections.map(wear);
      }
      if (parsed.data?.workspaceConnection !== undefined) {
        parsed.data.workspaceConnection = wear(parsed.data.workspaceConnection);
      }
      return await route.fulfill({ response: real, body: JSON.stringify(parsed) });
    }
    return await route.continue();
  } catch {
    // The page is done with; whatever this was is no longer being read.
  }
});

/** The stored connection, as the real server holds it, for a canned answer to stand on. */
async function stored(id) {
  const data = await graphql(
    `query($id: ID!) { workspaceConnection(id: $id) {
      id workspaceId name type pluginType preset url description urlOverride grantNewAgents effectiveUrl authType headers { name value } inherited secretSet
      secretVariableId secretVariableName secretVariableCatalog secretVariableMissing
      appTokenSet appTokenVariableId appTokenVariableName appTokenVariableCatalog appTokenVariableMissing
      userTokenSet userTokenVariableId userTokenVariableName userTokenVariableCatalog userTokenVariableMissing
      smtpPort smtpUsername smtpFrom smtpSecurity mailFolder status lastCheckMessage lastCheckedAt } }`,
    { id },
  );
  return data.workspaceConnection;
}

/** The rows a Type menu offers, each with its group heading; read open and closed again. */
const options = async (selector) => {
  const control = await selectControl(page, selector);
  if ((await control.getAttribute('aria-expanded')) !== 'true') await control.click();
  const menu = page.locator(`[id="${await control.getAttribute('aria-controls')}"]`);
  await menu.waitFor({ timeout: 5000 });
  const rows = await menu.evaluate((list) => {
    let group = null;
    const out = [];
    for (const row of list.children) {
      if (row.getAttribute('role') === 'presentation') group = row.textContent.trim();
      else if (row.getAttribute('role') === 'option') out.push({ value: row.getAttribute('data-value') ?? '', text: row.textContent.trim(), group });
    }
    return out;
  });
  await control.focus();
  await page.keyboard.press('Escape');
  await menu.waitFor({ state: 'detached', timeout: 5000 }).catch(() => undefined);
  return rows;
};

/** Waits until a Type menu offers a value - the presets arrive after the core kinds. */
const offers = async (selector, value) => {
  for (let tries = 0; tries < 20; tries += 1) {
    if ((await options(selector)).some((one) => one.value === value)) return;
    await page.waitForTimeout(500);
  }
};

try {
  /* ------------------------------------------------------------- fixture */

  const stale = await graphql(`query($id: ID!) { workspaceConnections(workspaceId: $id) { id name } }`, { id: WORKSPACE });
  for (const old of stale.workspaceConnections.filter((held) => held.name.startsWith(PREFIX))) {
    await graphql(`mutation($id: ID!) { disconnectWorkspaceConnection(id: $id) }`, { id: old.id }).catch(() => undefined);
    console.log(`swept connection ${old.name} (#${old.id}) from an earlier run`);
  }
  // A plain SMTP connection to Gmail; the canned answers say it was made from the preset.
  made = (
    await graphql(
      `mutation($input: CreateWorkspaceConnectionInput!) { createWorkspaceConnection(input: $input) { id preset } }`,
      {
        input: {
          workspaceId: WORKSPACE, name: WORN, type: 'SMTP', url: 'smtp.gmail.com', smtpPort: 587,
          smtpSecurity: 'STARTTLS', smtpFrom: 'someone@example.invalid', authType: 'NONE',
        },
      },
    )
  ).createWorkspaceConnection.id;
  record(made !== null, `${WORN} is made`);

  canned = true;

  /* ------------------------------------------------------------- the list */

  await page.goto(`${BASE}/workspace/${WORKSPACE}/integrations`, { waitUntil: 'domcontentloaded' });
  if (await drawn(page, 'integrations')) {
    // By search: the list is paged by name, and a scratch name sorts past the first page on a workspace with many.
    await page.getByLabel('Search connections').fill(WORN).catch(() => undefined);
    const link = page.locator('main a', { hasText: WORN });
    await link.first().waitFor({ timeout: 20_000 }).catch(() => undefined);
    const row = (await link.first().locator('xpath=..').innerText().catch(() => '')).replace(/\s+/g, ' ');
    record(
      row.includes('Gmail (send)') && !row.includes('Email (SMTP)'),
      `list: a connection made from a preset reads as the preset (${row.slice(0, 90)})`,
    );

    /* ------------------------------------------------------- the dialog */

    await page.locator('button', { hasText: /^\+ Add Connection$/ }).click();
    await page.waitForSelector('#workspace-connection-name', { timeout: 20_000 });
    await offers('#workspace-connection-type', 'gmail/gmail_smtp');
    const offered = await options('#workspace-connection-type');
    const preset = offered.find((one) => one.value === 'gmail/gmail_smtp');
    record(
      preset?.text === 'Gmail (send)' && preset?.group === 'From plugins',
      `dialog: the preset is offered by its label under From plugins (${preset?.text} / ${preset?.group})`,
    );
    record(offered.some((one) => one.value === 'gmail/gmail_imap' && one.text === 'Gmail (inbox)'), 'dialog: and the inbox one beside it');

    const dialog = page.locator('dialog[open]');
    await chooseOption(page, '#workspace-connection-type', 'gmail/gmail_smtp');
    await page.waitForTimeout(400);
    const host = dialog.locator('#workspace-connection-url');
    record((await host.inputValue()) === 'smtp.gmail.com', `dialog: the host is filled in (${await host.inputValue()})`);
    record(await host.evaluate((one) => one.readOnly), 'dialog: and shown, not typed');
    record(
      (await chosenOption(page, '#workspace-connection-security')) === 'STARTTLS' &&
        (await dialog.locator('#workspace-connection-port').inputValue()) === '587',
      `dialog: STARTTLS on 587 (${await chosenOption(page, '#workspace-connection-security')}, ${await dialog.locator('#workspace-connection-port').inputValue()})`,
    );
    record(
      (await dialog.locator('#workspace-connection-name').inputValue()) === 'Gmail (send)',
      `dialog: the connection is named after the preset (${await dialog.locator('#workspace-connection-name').inputValue()})`,
    );
    const guide = page.getByTestId('connection-guide');
    const guideText = (await guide.innerText().catch(() => '')).replace(/\s+/g, ' ');
    record(
      guideText.includes('Setting up Gmail (send)') && (await guide.locator('strong', { hasText: 'an app password' }).count()) === 1,
      `dialog: the plugin's guide is beside the form (${guideText.slice(0, 70)})`,
    );
    record((await dialog.locator('#workspace-connection-auth').count()) === 0, 'dialog: and it is the SMTP form, with no Auth Type');

    const submit = dialog.locator('button[type="submit"]');
    record(!(await submit.isEnabled()), 'dialog: not addable before the account is given');
    await dialog.locator('#workspace-connection-name').fill(`${PREFIX} sent ${STAMP}`);
    await dialog.locator('#workspace-connection-username').fill('me@gmail.com');
    await dialog.locator('#workspace-connection-password').waitFor({ timeout: 5000 }).catch(() => undefined);
    await dialog.locator('#workspace-connection-password').fill('abcd efgh ijkl mnop');
    await page.waitForTimeout(300);
    record(await submit.isEnabled(), 'dialog: a user name and a password are all it needs');
    await submit.click();
    await page.waitForTimeout(1500);
    record(sent.create !== null, 'dialog: the create mutation was sent');
    record(
      sent.create?.type === 'SMTP' && sent.create?.preset === 'gmail/gmail_smtp' && (sent.create?.pluginType ?? null) === null,
      `dialog: it sends type SMTP and preset gmail/gmail_smtp (${sent.create?.type}, ${sent.create?.preset}, ${sent.create?.pluginType})`,
    );
    record(
      sent.create?.url === 'smtp.gmail.com' && sent.create?.smtpPort === 587 && sent.create?.smtpSecurity === 'STARTTLS',
      `dialog: with the preset's server (${sent.create?.url}:${sent.create?.smtpPort} ${sent.create?.smtpSecurity})`,
    );
    record(
      sent.create?.smtpFrom === 'me@gmail.com' && sent.create?.smtpUsername === 'me@gmail.com',
      `dialog: and the account as its From (${sent.create?.smtpFrom})`,
    );

    // The inbox preset, and leaving a preset again.
    await page.goto(`${BASE}/workspace/${WORKSPACE}/integrations`, { waitUntil: 'domcontentloaded' });
    await drawn(page, 'integrations again');
    await page.locator('button', { hasText: /^\+ Add Connection$/ }).click();
    await page.waitForSelector('#workspace-connection-name', { timeout: 20_000 });
    await offers('#workspace-connection-type', 'gmail/gmail_imap');
    await chooseOption(page, '#workspace-connection-type', 'gmail/gmail_imap');
    await page.waitForTimeout(400);
    const inbox = page.locator('dialog[open]');
    record(
      (await inbox.locator('#workspace-connection-url').inputValue()) === 'imap.gmail.com' &&
        (await chosenOption(page, '#workspace-connection-security')) === 'TLS' &&
        (await inbox.locator('#workspace-connection-port').inputValue()) === '993' &&
        (await inbox.locator('#workspace-connection-folder').inputValue()) === 'INBOX',
      'dialog: the inbox preset fills in imap.gmail.com, TLS, 993 and INBOX',
    );
    record(
      !(await inbox.locator('#workspace-connection-folder').evaluate((one) => one.readOnly)),
      'dialog: and the folder stays the person\'s to change',
    );
    await chooseOption(page, '#workspace-connection-type', 'SMTP');
    await page.waitForTimeout(400);
    const freed = inbox.locator('#workspace-connection-url');
    record(
      (await freed.inputValue()) === '' && !(await freed.evaluate((one) => one.readOnly)),
      `dialog: leaving the preset for Email (SMTP) frees the host and empties it ("${await freed.inputValue()}")`,
    );
    await page.keyboard.press('Escape');
  }

  /* ------------------------------------------------------------- the page */

  await page.goto(`${BASE}/workspace/${WORKSPACE}/integrations/connections/${made}`, { waitUntil: 'domcontentloaded' });
  await page.locator('#connection-type').waitFor({ state: 'visible', timeout: 20_000 });
  await offers('#connection-type', 'gmail/gmail_smtp');
  await page.waitForTimeout(400);
  record(
    (await chosenOption(page, '#connection-type')) === 'gmail/gmail_smtp',
    `page: the Type menu stands on the preset (${await chosenOption(page, '#connection-type')})`,
  );
  const main = (await page.locator('main').innerText()).replace(/\s+/g, ' ');
  record(
    (await page.locator('#connection-url').count()) === 0 && main.includes('smtp.gmail.com'),
    'page: the mail server is shown, not typed',
  );
  await chooseOption(page, '#connection-type', 'SMTP');
  await page.waitForTimeout(400);
  record((await page.locator('#connection-url').count()) === 1, 'page: picking Email (SMTP) over the preset frees the host');
  await page.getByTestId('save-bar').getByRole('button', { name: 'Save Changes', exact: true }).click();
  await page.waitForTimeout(1500);
  record(sent.update?.preset === '', `page: and saving sends preset "" to take it off (${JSON.stringify(sent.update?.preset)})`);
} finally {
  canned = false;
  await page.unroute('**/graphql').catch(() => {});
  const left = await graphql(`query($id: ID!) { workspaceConnections(workspaceId: $id) { id name } }`, { id: WORKSPACE })
    .catch(() => ({ workspaceConnections: [] }));
  for (const old of left.workspaceConnections.filter((held) => held.name.startsWith(PREFIX))) {
    await graphql(`mutation($id: ID!) { disconnectWorkspaceConnection(id: $id) }`, { id: old.id }).catch(() => undefined);
  }
}

await finish(browser);
