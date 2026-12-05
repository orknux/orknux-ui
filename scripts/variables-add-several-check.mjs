/**
 * A catalog takes any number of new secrets and values in one go: "+ Add
 * Secret" pressed again while a new row is open opens a second row rather than
 * doing nothing, and Save writes every one of them, each with its value.
 *
 * It was one row: the first press opened it, every later press found it there
 * and did nothing, so somebody who had typed one secret and wanted a second
 * read the page as broken - and typing into "the new row" again only renamed
 * the first. Makes a catalog of its own and deletes it at the end.
 */
import { BASE, WORKSPACE, open, record, finish, shot } from './suite/harness.mjs';

const STAMP = Date.now().toString(36);
const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 900 } });

const { createVariableCatalog: catalog } = await graphql(
  `mutation($workspaceId: ID!, $name: String!) { createVariableCatalog(workspaceId: $workspaceId, name: $name) { id } }`,
  { workspaceId: WORKSPACE, name: `several_${STAMP}` },
);

const WANTED = {
  SECRET: [
    { name: `first_secret_${STAMP}`, value: 'one-secret' },
    { name: `second_secret_${STAMP}`, value: 'two-secret' },
  ],
  VALUE: [
    { name: `first_value_${STAMP}`, value: 'one-value' },
    { name: `second_value_${STAMP}`, value: 'two-value' },
  ],
};

try {
  await page.goto(`${BASE}/workspace/${WORKSPACE}/variables?catalog=${catalog.id}`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('h2#secrets', { timeout: 20_000 });

  for (const [kind, section, add] of [
    ['SECRET', 'secrets', '+ Add Secret'],
    ['VALUE', 'values', '+ Add Value'],
  ]) {
    const half = page.locator('section', { has: page.locator(`h2#${section}`) }).last();
    for (const [index, wanted] of WANTED[kind].entries()) {
      await half.getByRole('button', { name: add }).click();
      const names = half.getByLabel(`New ${kind === 'VALUE' ? 'value' : 'secret'} name`, { exact: true });
      await page.waitForTimeout(300);
      const rows = await names.count();
      record(rows === index + 1, rows === index + 1 ? `${add} pressed ${index + 1} time(s) shows ${rows} new row(s)` : `${add} pressed ${index + 1} time(s) shows ${rows} new row(s)`);
      await names.nth(Math.min(index, rows - 1)).fill(wanted.name);
      await half.getByLabel('New value', { exact: true }).nth(Math.min(index, rows - 1)).fill(wanted.value);
    }
  }
  await page.screenshot({ path: shot('variables-add-several-typed.png') });
  await page.getByTestId('variables-save').click();
  await page.waitForTimeout(2_000);

  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('h2#secrets', { timeout: 20_000 });
  await page.waitForTimeout(1_500);
  await page.screenshot({ path: shot('variables-add-several-saved.png') });

  // What the server holds, which is what a reload draws.
  const { workspaceVariables } = await graphql(
    `query($workspaceId: ID!, $catalogId: ID) {
       workspaceVariables(workspaceId: $workspaceId, catalogId: $catalogId, page: 0, size: 50) { content { name kind valueSet catalogId } }
     }`,
    { workspaceId: WORKSPACE, catalogId: catalog.id },
  );
  const variables = workspaceVariables.content;
  const drawn = await page.evaluate(() => [...document.querySelectorAll('input')].map((input) => input.value));
  for (const kind of ['SECRET', 'VALUE']) {
    for (const wanted of WANTED[kind]) {
      const seen = drawn.includes(wanted.name);
      const held = variables?.find((one) => one.name === wanted.name && one.catalogId === catalog.id) ?? null;
      const stored = held !== null && held.kind === kind && held.valueSet;
      record(seen && stored, seen && stored ? `${wanted.name} is there after a reload, with its value` : `${wanted.name}: drawn ${seen}, stored ${JSON.stringify(held)}`);
    }
  }
  const secretShown = drawn.includes('one-secret') || drawn.includes('two-secret');
  record(!secretShown, secretShown ? 'a saved secret is drawn in the clear after a reload' : 'the saved secrets are covered after a reload');

  // A name already taken is refused in words, under the row that was refused, and the row stays to be mended.
  const secrets = page.locator('section', { has: page.locator('h2#secrets') }).last();
  await secrets.getByRole('button', { name: '+ Add Secret' }).click();
  await secrets.getByLabel('New secret name', { exact: true }).last().fill(WANTED.SECRET[0].name);
  await secrets.getByLabel('New value', { exact: true }).last().fill('three-secret');
  await page.getByTestId('variables-save').click();
  const said = await page
    .waitForSelector('[data-row-error^="new:"]', { timeout: 10_000 })
    .then((el) => el.textContent(), () => null);
  const kept = await secrets.getByLabel('New secret name', { exact: true }).count();
  record(said !== null && said.trim() !== '' && kept === 1, said !== null ? `a taken name is refused under its row: "${said?.trim()}"` : 'a taken name was refused silently');
} finally {
  await graphql(`mutation($id: ID!) { deleteVariableCatalog(id: $id) }`, { id: catalog.id }).catch(() => undefined);
}

await finish(browser);
