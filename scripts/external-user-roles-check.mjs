/**
 * An external user - somebody the directory or the identity provider vouches
 * for - is given roles on top of what their groups give them, from their page
 * under Admin > Users.
 *
 * The page always meant to allow it and the server refused the whole save with
 * "comes from the identity provider and cannot be edited here", so no role
 * could be added for anybody signed in through LDAP. The roles their groups
 * give are drawn ticked and locked, so the box reads as "these, plus".
 *
 * Needs an external user who has signed in at least once. The role it ticks is
 * unticked again at the end, so the user is left as found.
 */
import { BASE, open, record, finish } from './suite/harness.mjs';

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 900 } });
const ask = graphql;

const { users } = await ask('query { users { id username type roles { id } providerRoles { id name } } }');
const external = users.filter((user) => user.type === 'EXTERNAL');
const person = external.find((user) => user.providerRoles.length > 0) ?? external[0];
// A role of the check's own, so there is always one they do not hold yet; deleted at the end.
const { createRole: made } = await ask(
  'mutation($i: RoleInput!) { createRole(input: $i) { id name } }',
  { i: { name: `zz Check extra ${Date.now()}`, description: 'Made by external-user-roles-check; deleted when it ends.' } },
);
const { roles } = await ask('query { roles { id name builtin } }');

if (person === undefined) {
  record(false, 'there is an external user to give a role to (somebody has to have signed in through the provider)');
} else {
  const held = new Set([...person.roles.map((role) => role.id), ...person.providerRoles.map((role) => role.id)]);
  const extra = roles.find((role) => role.id === made.id);
  await page.goto(`${BASE}/admin/users/${person.id}`, { waitUntil: 'domcontentloaded' });
  const box = (id) => page.locator('fieldset label', {
    has: page.getByText(roles.find((role) => role.id === id).name, { exact: true }),
  }).locator('input[type=checkbox]').first();
  await page.locator('fieldset input[type=checkbox]').first().waitFor({ timeout: 20_000 });

  for (const given of person.providerRoles) {
    const input = box(given.id);
    record(await input.isChecked() && await input.isDisabled(), `${given.name}, from their directory groups, is ticked and locked`);
  }
  if (person.providerRoles.length === 0) console.log(`(${person.username} has no roles from their groups to show locked)`);

  if (extra === undefined) {
    record(false, 'there is a role they do not hold yet, to give them');
  } else {
    await box(extra.id).check();
    await page.getByRole('button', { name: 'Save Changes' }).click();
    await page.waitForTimeout(1200);
    const refused = await page.getByText('cannot be edited here').count();
    record(refused === 0, `saving a role for ${person.username} is not refused as an edit of the provider's user`);

    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.locator('fieldset input[type=checkbox]').first().waitFor({ timeout: 20_000 });
    record(await box(extra.id).isChecked() && !(await box(extra.id).isDisabled()),
      `${extra.name}, given here, is still ticked after a reload, and can be taken away again`);

    await box(extra.id).uncheck();
    await page.getByRole('button', { name: 'Save Changes' }).click();
    await page.waitForTimeout(1200);
    const after = await ask(`query { user(id: ${person.id}) { roles { id } } }`);
    record(!after.user.roles.some((role) => role.id === extra.id), 'and taking it away is saved too');
  }
}

await ask('mutation($id: ID!) { deleteRole(id: $id) }', { id: made.id }).catch(() => undefined);
await finish(browser);
