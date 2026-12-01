/**
 * Somebody who signs in with a password this installation holds changes it on
 * Preferences, and signs in with the new one afterwards.
 *
 * The server had `changeMyPassword` and no screen called it, so nobody could
 * replace a password an administrator had given them. The account it uses has
 * a hyphen in its name, which is the other half of the same report.
 *
 * Users cannot be deleted, so the account is one fixed name, given a fresh
 * password by the administrator at the start of every run.
 */
import { BASE, open, record, finish, chromium } from './suite/harness.mjs';

const NAME = 'zz-password-check';
const FIRST = 'first-password-1234';
const SECOND = 'second-password-5678';

const { browser, graphql } = await open({ viewport: { width: 1440, height: 1000 } });

const found = await graphql('query($s: String) { users(search: $s) { id username } }', { s: NAME });
let id = found.users.find((user) => user.username === NAME)?.id;
if (id === undefined) {
  id = (await graphql('mutation($i: UserInput!) { createUser(input: $i) { id } }', { i: { username: NAME } })).createUser.id;
}
await graphql('mutation($id: ID!, $p: String!) { setUserPassword(id: $id, password: $p) { id } }', { id, p: FIRST });

const signIn = async (context, password) =>
  (await context.request.post(`${BASE}/api/session`, { data: { username: NAME, password } })).status();

const own = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
record((await signIn(own, FIRST)) === 200, `${NAME}, a name with hyphens, signs in with the password an administrator gave`);
const page = await own.newPage();
await page.goto(`${BASE}/preferences`, { waitUntil: 'domcontentloaded' });
const card = page.getByTestId('preferences-password');
await card.waitFor({ timeout: 20_000 }).catch(() => undefined);
record(await card.isVisible(), 'Preferences has a Password card for somebody who signs in with one held here');

const button = card.getByRole('button', { name: 'Change Password' });
record(await button.isDisabled(), 'Change Password waits until the fields are filled');
await card.locator('#password-current').fill(FIRST);
await card.locator('#password-new').fill(SECOND);
await card.locator('#password-again').fill(`${SECOND}x`);
const waiting = await card.locator('[data-missing-fields]').getAttribute('data-missing-fields');
record(await button.isDisabled() && /typed the same twice/.test(waiting ?? ''), `and says a mistyped repeat is what it waits for ("${waiting}")`);
await card.locator('#password-again').fill(SECOND);
await button.click();
await card.getByText('Password changed').waitFor({ timeout: 10_000 }).catch(() => undefined);
record(await card.getByText('Password changed').isVisible(), 'pressing it says the password was changed');
record(await card.locator('#password-current').inputValue() === '', 'and empties the fields');

const later = await browser.newContext();
record((await signIn(later, FIRST)) !== 200, 'the old password no longer signs in');
record((await signIn(later, SECOND)) === 200, 'the new one does');

// A wrong current password is refused in words.
await card.locator('#password-current').fill('not-the-password');
await card.locator('#password-new').fill(FIRST);
await card.locator('#password-again').fill(FIRST);
await button.click();
await card.getByRole('alert').waitFor({ timeout: 10_000 }).catch(() => undefined);
record(await card.getByRole('alert').isVisible(), `a wrong current password is refused on the card ("${await card.getByRole('alert').innerText().catch(() => '')}")`);

// Somebody whose password is a directory's is offered nothing to change.
const { users } = await graphql('query { users { username type } }');
const outside = users.find((user) => user.type === 'EXTERNAL');
if (outside !== undefined && outside.username === (process.env.ORKNUX_USER ?? 'alice')) {
  const mine = await (await browser.contexts()[0].newPage());
  await mine.goto(`${BASE}/preferences`, { waitUntil: 'domcontentloaded' });
  await mine.getByRole('heading', { name: 'Profile' }).waitFor({ timeout: 20_000 }).catch(() => undefined);
  record(await mine.getByTestId('preferences-password').count() === 0, `${outside.username}, signed in through the directory, has no Password card`);
}

await own.close();
await later.close();
void chromium;
await finish(browser);
