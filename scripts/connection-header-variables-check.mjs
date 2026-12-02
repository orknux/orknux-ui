/**
 * A connection's custom header can read one of the workspace's variables.
 *
 * On an existing connection's page - which had no headers editor before - a
 * header row switches to Reference and picks a variable; saved, the server
 * holds the variable's id and no value, the page shows the variable's name after
 * a reload, and what the variable holds is nowhere on the page. A Reference with
 * nothing picked is refused at Save in words naming the header.
 *
 * Makes its own catalog, variable and connection, and removes them.
 */
import { BASE, WORKSPACE, open, record, finish } from './suite/harness.mjs';

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 1000 } });

const stamp = Date.now();
const SECRET = `hv-secret-${stamp}`;
const NAME = `HV_KEY_${stamp}`;
const catalog = (await graphql('mutation($w: ID!, $n: String!) { createVariableCatalog(workspaceId: $w, name: $n) { id } }', { w: WORKSPACE, n: `zz headers ${stamp}` }))
  ?.createVariableCatalog;
const variable = (await graphql(
  'mutation($i: CreateVariableInput!) { createVariable(input: $i) { id } }',
  { i: { workspaceId: WORKSPACE, catalogId: catalog?.id, name: NAME, type: 'STRING', kind: 'SECRET', value: SECRET } },
))?.createVariable;
const made = (await graphql(
  `mutation($w: ID!, $n: String!) { createWorkspaceConnection(input: { workspaceId: $w, name: $n, type: HTTP, url: "https://example.invalid",
     headers: [{ name: "X-Tenant", value: "acme" }] }) { id } }`,
  { w: WORKSPACE, n: `zz header vars ${stamp}` },
))?.createWorkspaceConnection;

try {
  await page.goto(`${BASE}/workspace/${WORKSPACE}/integrations/connections/${made.id}`, { waitUntil: 'domcontentloaded' });
  const block = page.getByTestId('connection-headers');
  await block.waitFor({ timeout: 20_000 }).catch(() => undefined);
  record((await block.count()) === 1, 'an existing connection\'s page has its custom headers');
  record((await page.getByLabel('Header 1 value').inputValue().catch(() => '')) === 'acme', 'with the typed one shown');

  // Add a row, switch it to Reference, and leave it unchosen: refused at Save, by name.
  await block.getByRole('button', { name: 'Add Header' }).click();
  await page.getByLabel('Header 2 name').fill('X-Api-Key');
  await page.getByRole('group', { name: 'Header 2 source' }).getByRole('button', { name: 'Reference' }).click();
  const save = page.getByRole('button', { name: 'Save Changes' });
  await save.click();
  const refusal = page.getByRole('alert');
  await refusal.first().waitFor({ timeout: 5_000 }).catch(() => undefined);
  const said = await refusal.first().innerText().catch(() => '');
  record(said.includes('X-Api-Key'), `a Reference with nothing chosen is refused, naming the header ("${said}")`);

  // Pick the variable.
  await page.getByRole('button', { name: 'Header 2 variable' }).click().catch(() => undefined);
  await page.getByRole('combobox').last().fill(NAME).catch(() => undefined);
  await page.getByRole('option', { name: new RegExp(NAME) }).first().click().catch(() => undefined);
  await save.click();
  await page.waitForTimeout(1000);

  const { workspaceConnection: held } = await graphql('query($id: ID!) { workspaceConnection(id: $id) { headers { name value variableId variableName } } }', { id: made.id });
  const key = held?.headers?.find((one) => one.name === 'X-Api-Key');
  record(key?.variableId === variable?.id && key?.value === '' && key?.variableName === NAME,
    `saved, the server holds the variable and no value (${JSON.stringify(key)})`);
  record(held?.headers?.find((one) => one.name === 'X-Tenant')?.value === 'acme', 'and the typed header is kept');

  await page.reload({ waitUntil: 'domcontentloaded' });
  await block.waitFor({ timeout: 20_000 }).catch(() => undefined);
  await page.waitForTimeout(500);
  const text = await block.innerText().catch(() => '');
  record(text.includes(NAME), `after a reload the row names the variable (${text.replace(/\s+/g, ' ').slice(0, 160)})`);
  record(!(await page.content()).includes(SECRET), 'and what the variable holds is nowhere on the page');
} finally {
  if (made?.id) await graphql('mutation($id: ID!) { disconnectWorkspaceConnection(id: $id) }', { id: made.id }).catch(() => undefined);
  if (variable?.id) await graphql('mutation($id: ID!) { deleteVariable(id: $id) }', { id: variable.id }).catch(() => undefined);
  if (catalog?.id) await graphql('mutation($id: ID!) { deleteVariableCatalog(id: $id) }', { id: catalog.id }).catch(() => undefined);
}

await finish(browser);
