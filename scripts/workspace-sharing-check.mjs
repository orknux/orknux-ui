/**
 * Workspace sharing: one workspace lends another a variable catalog, from the
 * Sharing card of its settings, and an agent in the other is offered it among
 * its own catalogs - under who lends it - and a grant of it saves. Stopping the
 * share takes it back. A share to every workspace is one row. A connection is
 * lent the same way: listed on the borrower's Integrations page, offered to its
 * agents under who lends it, and never with its credentials.
 *
 * Builds two workspaces of its own and removes them after, so it lends nothing
 * of anybody's.
 */
import { BASE, open, record, drawn, finish, chooseOption } from './suite/harness.mjs';

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 1000 } });

const stamp = Date.now();
const made = async (name) =>
  (await graphql('mutation ($n: String!) { createWorkspace(input: { name: $n }) { id } }', { n: name })).createWorkspace.id;
const lender = await made(`zzLender ${stamp}`);
const borrower = await made(`zzBorrower ${stamp}`);
const CATALOG = `Shared keys ${stamp}`;

try {
  await graphql('mutation ($w: ID!, $n: String!) { createVariableCatalog(workspaceId: $w, name: $n) { id } }', { w: lender, n: CATALOG });
  const agent = (
    await graphql('mutation ($w: ID!) { createAgent(input: { workspaceId: $w, name: "Borrowing", type: LLM }) { id } }', { w: borrower })
  ).createAgent;

  /* ---- lending it, from the lender's settings ---- */

  await page.goto(`${BASE}/workspace/${lender}/settings`, { waitUntil: 'domcontentloaded' });
  const card = page.getByTestId('workspace-sharing');
  await card.waitFor({ timeout: 15_000 });
  record((await card.locator('h2#sharing').textContent()) === 'Sharing', 'the settings have a Sharing card');

  await chooseOption(page, card.getByTestId('share-component'), { label: CATALOG });
  await chooseOption(page, card.getByTestId('share-workspace'), { label: `zzBorrower ${stamp}` });
  await card.getByRole('button', { name: 'Share', exact: true }).click();
  const given = card.getByTestId('share-given');
  await given.first().waitFor({ timeout: 10_000 });
  const line = (await given.first().innerText()).replace(/\s+/g, ' ');
  record(line.includes(CATALOG) && line.includes(`zzBorrower ${stamp}`), `the share is listed with what and with whom (${line})`);

  // The three pickers and the press on one row, level at their foot.
  const feet = await card.evaluate((el) =>
    [...el.querySelectorAll('[data-select]'), [...el.querySelectorAll('button')].find((one) => one.textContent === 'Share')]
      .map((one) => Math.round(one?.getBoundingClientRect().bottom ?? -1)),
  );
  record(feet.every((one) => Math.abs(one - feet[0]) <= 2), `the pickers and Share sit on one line (${feet.join(', ')})`);

  /* ---- every workspace at once ---- */

  // Offered whatever this person can see: one share, which reaches workspaces made later too.
  await chooseOption(page, card.getByTestId('share-component'), { label: CATALOG });
  await chooseOption(page, card.getByTestId('share-workspace'), { label: 'Every workspace' });
  await card.getByRole('button', { name: 'Share', exact: true }).click();
  await page.waitForFunction(() => [...document.querySelectorAll('[data-testid="share-given"]')].some((one) => one.textContent.includes('Every workspace')), null, { timeout: 20_000 }).catch(() => {});
  const rows = await card.getByTestId('share-given').evaluateAll((all) => all.map((one) => one.textContent.replace(/\s+/g, ' ')));
  record(rows.length === 1 && rows[0].includes('Every workspace'), `Every workspace is one share, folding in the one to the borrower (${JSON.stringify(rows)})`);
  // Back to the one share to the borrower, for the rest of the check.
  const { workspaceSharesGiven: lentOut } = await graphql('query ($w: ID!) { workspaceSharesGiven(workspaceId: $w) { id everyWorkspace } }', { w: lender });
  for (const one of lentOut.filter((share) => share.everyWorkspace)) {
    await graphql('mutation ($id: ID!) { removeWorkspaceShare(id: $id) }', { id: one.id });
  }
  await page.reload({ waitUntil: 'domcontentloaded' });
  await card.waitFor({ timeout: 15_000 });
  await chooseOption(page, card.getByTestId('share-component'), { label: CATALOG });
  await chooseOption(page, card.getByTestId('share-workspace'), { label: `zzBorrower ${stamp}` });
  await card.getByRole('button', { name: 'Share', exact: true }).click();
  await given.first().waitFor({ timeout: 10_000 });

  /* ---- using it, from the borrower's agent ---- */

  await page.goto(`${BASE}/workspace/${borrower}/agents/${agent.id}/settings`, { waitUntil: 'domcontentloaded' });
  await drawn(page, "the agent's settings");
  const secretList = page.locator('[data-grants="secret catalogs"]');
  const lent = secretList.locator(`[data-grant-name="${CATALOG}"]`);
  await lent.waitFor({ timeout: 15_000 }).catch(() => {});
  record((await lent.count()) === 1, "the borrower's agent is offered the lent catalog");
  const said = (await lent.innerText().catch(() => '')).replace(/\s+/g, ' ');
  record(said.includes(`from workspace zzLender ${stamp}`), `and says it is a workspace that lends it, and which (${said})`);

  await lent.locator('input[type="checkbox"]').click();
  await page.getByRole('button', { name: /^Save/ }).first().click();
  await page.waitForTimeout(1500);
  const { agent: saved } = await graphql('query ($id: ID!) { agent(id: $id) { secretCatalogs } }', { id: agent.id });
  record(saved.secretCatalogs.some((one) => one.startsWith('share:')), `the grant saves, by the share (${saved.secretCatalogs.join(', ')})`);

  /* ---- taking it back ---- */

  await page.goto(`${BASE}/workspace/${lender}/settings`, { waitUntil: 'domcontentloaded' });
  await card.waitFor({ timeout: 15_000 });
  await card.getByTestId('share-given').first().getByRole('button', { name: 'Stop sharing' }).click();
  await page.waitForFunction(() => document.querySelectorAll('[data-testid="share-given"]').length === 0, null, { timeout: 10_000 }).catch(() => {});
  record((await card.getByTestId('share-given').count()) === 0, 'Stop sharing takes the row away');
  const { agent: after } = await graphql('query ($id: ID!) { agent(id: $id) { secretCatalogs } }', { id: agent.id });
  record(after.secretCatalogs.length === 0, `and the grant from the borrower's agent (${after.secretCatalogs.join(', ')})`);

  /* ---- the page's Save Changes makes a share chosen and not pressed ---- */

  const save = page.getByRole('button', { name: 'Save Changes' });
  await chooseOption(page, card.getByTestId('share-component'), { label: CATALOG });
  await chooseOption(page, card.getByTestId('share-workspace'), { label: `zzBorrower ${stamp}` });
  record(await save.isEnabled(), 'a share chosen and not pressed is an unsaved change: Save Changes is on');
  await save.click();
  await card.getByTestId('share-given').first().waitFor({ timeout: 10_000 }).catch(() => {});
  record((await card.getByTestId('share-given').count()) === 1, 'and Save Changes makes it, rather than ignoring it');
  record(await save.isDisabled(), 'leaving nothing unsaved');

  await card.getByTestId('share-given').first().getByRole('button', { name: 'Stop sharing' }).click();
  await page.waitForFunction(() => document.querySelectorAll('[data-testid="share-given"]').length === 0, null, { timeout: 10_000 }).catch(() => {});
  await chooseOption(page, card.getByTestId('share-component'), { label: CATALOG });
  await save.click();
  const refusal = page.getByRole('alert').filter({ hasText: 'Sharing' });
  await refusal.waitFor({ timeout: 10_000 }).catch(() => {});
  record(await refusal.isVisible(), `half a share is refused in words at Save, not dropped ("${await refusal.innerText().catch(() => '')}")`);
  await page.getByRole('button', { name: 'Discard' }).click();
  await page.waitForTimeout(300);
  record(
    (await card.getByTestId('share-component').textContent()).includes('Choose') && await save.isDisabled(),
    'Discard clears what was chosen',
  );

  /* ---- a connection, lent without its credentials ---- */

  const CONNECTION = `Billing API ${stamp}`;
  const connection = (await graphql(
    `mutation ($w: ID!, $n: String!) { createWorkspaceConnection(input: { workspaceId: $w, name: $n, type: HTTP, url: "http://billing.invalid",
       authType: BEARER_TOKEN, secret: "tok-never-shown", headers: [{ name: "X-Api-Key", value: "key-never-shown" }] }) { id } }`,
    { w: lender, n: CONNECTION },
  )).createWorkspaceConnection;
  await page.reload({ waitUntil: 'domcontentloaded' });
  await card.waitFor({ timeout: 15_000 });
  await chooseOption(page, card.locator('[data-select]').first(), { label: 'Connection' });
  await chooseOption(page, card.getByTestId('share-component'), { label: CONNECTION });
  await chooseOption(page, card.getByTestId('share-workspace'), { label: `zzBorrower ${stamp}` });
  await card.getByRole('button', { name: 'Share', exact: true }).click();
  await page.waitForFunction((n) => [...document.querySelectorAll('[data-testid="share-given"]')].some((one) => one.textContent.includes(n)), CONNECTION, { timeout: 10_000 }).catch(() => {});
  record((await card.getByTestId('share-given').filter({ hasText: CONNECTION }).count()) === 1, 'a connection can be shared from the same card');

  await page.goto(`${BASE}/workspace/${borrower}/integrations`, { waitUntil: 'domcontentloaded' });
  const sharedRow = page.locator(`[data-testid="shared-connections"] [data-shared-connection="${CONNECTION}"]`);
  await sharedRow.waitFor({ timeout: 15_000 }).catch(() => {});
  const sharedSaid = (await sharedRow.innerText().catch(() => '')).replace(/\s+/g, ' ');
  record(sharedSaid.includes(`Shared by workspace zzLender ${stamp}`), `the borrower's Integrations page lists it, and who lends it (${sharedSaid})`);
  record((await sharedRow.locator('a').count()) === 0, 'with nothing to open: its page is the owner\'s');

  await page.goto(`${BASE}/workspace/${borrower}/agents/${agent.id}/settings`, { waitUntil: 'domcontentloaded' });
  await drawn(page, "the agent's settings");
  const offered = page.locator(`[data-grants="connections"] [data-grant-name="${CONNECTION}"]`);
  await offered.waitFor({ timeout: 15_000 }).catch(() => {});
  record((await offered.count()) === 1, "the borrower's agent is offered the lent connection");
  await offered.locator('input[type="checkbox"]').click();
  await page.getByRole('button', { name: /^Save/ }).first().click();
  await page.waitForTimeout(1500);
  const { agent: granted } = await graphql('query ($id: ID!) { agent(id: $id) { connectionIds } }', { id: agent.id });
  record(granted.connectionIds.includes(connection.id), `and a grant of it saves (${granted.connectionIds.join(', ')})`);
  const html = await page.content();
  record(!html.includes('tok-never-shown') && !html.includes('key-never-shown'), "the borrower's pages never carry the connection's credentials");
} finally {
  for (const id of [borrower, lender]) await graphql('mutation ($id: ID!) { deleteWorkspace(id: $id) }', { id }).catch(() => {});
}

await finish(browser);
