/**
 * A workspace starts with a skill catalog of its own.
 *
 * The Skills page of a workspace used to say "No catalogs yet." until somebody
 * pressed +, and listed only the plugins' catalogs - so a skill written in
 * Orknux had nowhere to go. Every workspace now arrives with "Workspace skills".
 *
 * Measured on a workspace made for the purpose, because the one the suite uses
 * has long had catalogs of its own: the page lists the catalog instead of the
 * empty note, the catalog's Delete is not offered while it is the only one - and
 * the page says why in words - and a second catalog gives Delete back.
 *
 * Makes a workspace and removes it.
 */
import { BASE, open, drawn, record, finish } from './suite/harness.mjs';

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 1000 } });

const made = await graphql(
  `mutation($input: CreateWorkspaceInput!) { createWorkspace(input: $input) { id } }`,
  { input: { name: `zz skill catalog ${Date.now()}`, description: 'Made by workspace-skill-catalog-check.mjs.' } },
);
const fresh = made.createWorkspace.id;

try {
  await page.goto(`${BASE}/workspace/${fresh}/skills`, { waitUntil: 'domcontentloaded' });
  record(await drawn(page, 'the skills page of a fresh workspace'), 'the skills page is on screen');

  const row = page.locator('[data-catalog-row="Workspace skills"]');
  await row.first().waitFor({ timeout: 20_000 }).catch(() => undefined);
  record((await row.count()) === 1, 'the fresh workspace lists its own catalog, Workspace skills');
  record(
    (await page.getByText('No catalogs yet.').count()) === 0,
    'and no longer says "No catalogs yet."',
  );

  const heading = await page.locator('h1', { hasText: 'Workspace skills' }).count();
  record(heading > 0, 'it is the catalog open');

  const del = page.locator('button[aria-label^="Delete "]').first();
  record((await del.count()) === 1 && (await del.isDisabled()), 'while it is the only one, its Delete is not offered');
  record(
    (await page.locator('[data-last-catalog-note]').count()) === 1,
    'and the page says why, in words',
  );

  const refused = await graphql(`mutation($id: ID!) { deleteSkillCatalog(id: $id) }`, {
    id: (await graphql(`query($w: ID!) { skillCatalogs(workspaceId: $w) { id } }`, { w: fresh })).skillCatalogs[0].id,
  }).then(
    () => null,
    (cause) => String(cause?.message ?? cause),
  );
  record(refused !== null && refused.includes('only skill catalog'), 'the server refuses it too, saying what to do instead');

  await graphql(`mutation($w: ID!, $n: String!) { createSkillCatalog(workspaceId: $w, name: $n) { id } }`, {
    w: fresh,
    n: 'Second',
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator('[data-catalog-row="Second"]').first().waitFor({ timeout: 20_000 });
  await page.locator('[data-catalog-row="Workspace skills"]').first().click();
  await page.locator('h1', { hasText: 'Workspace skills' }).first().waitFor({ timeout: 20_000 });
  const again = page.locator('button[aria-label^="Delete "]').first();
  record((await again.count()) === 1 && (await again.isEnabled()), 'with another catalog beside it, Delete is back');
  record((await page.locator('[data-last-catalog-note]').count()) === 0, 'and the note is gone');
} finally {
  await graphql(`mutation($id: ID!) { deleteWorkspace(id: $id) }`, { id: fresh }).catch(() => undefined);
}

await finish(browser);
