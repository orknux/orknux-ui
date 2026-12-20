/**
 * An MCP server's custom header can read one of the workspace's variables, as
 * a connection's can.
 *
 * On the server's page a header row switches to Reference and picks a
 * variable; saved, the server holds the variable's id and no value, the page
 * names the variable after a reload, and what the variable holds is nowhere on
 * the page. A Reference with nothing picked is refused at Save in words naming
 * the header. The Add Server dialog offers the same switch.
 *
 * Makes its own catalog, variable and server, and removes them.
 */
import { BASE, WORKSPACE, open, record, finish } from './suite/harness.mjs';

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 1000 } });

const stamp = Date.now();
const SECRET = `mh-secret-${stamp}`;
const NAME = `MH_KEY_${stamp}`;
const catalog = (await graphql('mutation($w: ID!, $n: String!) { createVariableCatalog(workspaceId: $w, name: $n) { id } }', { w: WORKSPACE, n: `zz mcp headers ${stamp}` }))
  ?.createVariableCatalog;
const variable = (await graphql(
  'mutation($i: CreateVariableInput!) { createVariable(input: $i) { id } }',
  { i: { workspaceId: WORKSPACE, catalogId: catalog?.id, name: NAME, type: 'STRING', kind: 'SECRET', value: SECRET } },
))?.createVariable;
const made = (await graphql(
  `mutation($w: ID!, $n: String!) { createMcpServer(input: { workspaceId: $w, name: $n, address: "https://mcp.invalid/mcp",
     headers: [{ name: "X-Tenant", value: "acme" }] }) { id } }`,
  { w: WORKSPACE, n: `zz mcp header vars ${stamp}` },
))?.createMcpServer;

try {
  await page.goto(`${BASE}/workspace/${WORKSPACE}/integrations/servers/${made.id}`, { waitUntil: 'domcontentloaded' });
  await page.getByLabel('Header 1 value').waitFor({ timeout: 20_000 }).catch(() => undefined);
  record((await page.getByLabel('Header 1 value').inputValue().catch(() => '')) === 'acme', 'the server\'s page shows its typed header');

  await page.getByRole('button', { name: 'Add Header' }).click();
  await page.getByLabel('Header 2 name').fill('X-Api-Key');
  const source = page.getByRole('group', { name: 'Header 2 source' });
  record((await source.count()) === 1, 'a header row offers Value and Reference');
  await source.getByRole('button', { name: 'Reference' }).click().catch(() => undefined);
  const save = page.getByRole('button', { name: 'Save Changes' });
  await save.click();
  const refusal = page.getByRole('alert');
  await refusal.first().waitFor({ timeout: 5_000 }).catch(() => undefined);
  const said = await refusal.first().innerText().catch(() => '');
  record(said.includes('X-Api-Key'), `a Reference with nothing chosen is refused, naming the header ("${said}")`);

  await page.getByRole('button', { name: 'Header 2 variable' }).click().catch(() => undefined);
  await page.getByRole('combobox').last().fill(NAME).catch(() => undefined);
  await page.getByRole('option', { name: new RegExp(NAME) }).first().click().catch(() => undefined);
  await save.click();
  await page.waitForTimeout(1000);

  const { mcpServers } = await graphql('query($w: ID!) { mcpServers(workspaceId: $w) { id headers { name value variableId variableName } } }', { w: WORKSPACE });
  const held = (mcpServers ?? []).find((one) => one.id === made.id);
  const key = held?.headers?.find((one) => one.name === 'X-Api-Key');
  record(key?.variableId === variable?.id && key?.value === '' && key?.variableName === NAME,
    `saved, the server holds the variable and no value (${JSON.stringify(key)})`);
  record(held?.headers?.find((one) => one.name === 'X-Tenant')?.value === 'acme', 'and the typed header is kept');

  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.getByLabel('Header 1 value').waitFor({ timeout: 20_000 }).catch(() => undefined);
  await page.waitForTimeout(500);
  const body = await page.locator('main').innerText().catch(() => '');
  record(body.includes(NAME), 'after a reload the row names the variable');
  record(!(await page.content()).includes(SECRET), 'and what the variable holds is nowhere on the page');

  // The add dialog: the same switch on a new row.
  await page.goto(`${BASE}/workspace/${WORKSPACE}/integrations`, { waitUntil: 'domcontentloaded' });
  // The workspace's own card: Private MCP Servers under it has a + Add Server too.
  await page.locator('#mcp-servers').locator('xpath=ancestor::section[1]').getByRole('button', { name: '+ Add Server', exact: true }).click({ timeout: 20_000 }).catch(() => undefined);
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Add Header' }).click({ timeout: 10_000 }).catch(() => undefined);
  record((await dialog.getByRole('group', { name: 'Header 1 source' }).count()) === 1, 'the Add Server dialog offers Value and Reference too');
  await page.keyboard.press('Escape');
} finally {
  if (made?.id) await graphql('mutation($id: ID!) { removeMcpServer(id: $id) }', { id: made.id }).catch(() => undefined);
  if (variable?.id) await graphql('mutation($id: ID!) { deleteVariable(id: $id) }', { id: variable.id }).catch(() => undefined);
  if (catalog?.id) await graphql('mutation($id: ID!) { deleteVariableCatalog(id: $id) }', { id: catalog.id }).catch(() => undefined);
}

await finish(browser);
