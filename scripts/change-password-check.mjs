/**
 * Somebody who signs in with a password this installation holds changes it on
 * Preferences, with the page's Save, and signs in with the new one afterwards.
 *
 * The server had `changeMyPassword` and no screen called it, so nobody could
 * replace a password an administrator had given them. The card that came first
 * had a button of its own, which the page's Save went past - three filled
 * fields counted as nothing unsaved - and said what it waited for only on
 * hover. Now typing is an unsaved change, either the card's Change Password or
 * the page's Save makes it, what is lacking is said in words on the card, and
 * Discard clears it. The account has a hyphen in
 * its name, which is the other half of the first report.
 *
 * Users cannot be deleted, so the account is one fixed name, given a fresh
 * password by the administrator at the start of every run.
 */
import { BASE, open, record, finish } from './suite/harness.mjs';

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

const save = page.getByRole('button', { name: 'Save', exact: true });
const waiting = card.getByTestId('password-waiting');
const change = card.getByRole('button', { name: 'Change Password' });
record(await change.isDisabled(), 'the card keeps its own Change Password, off until the fields are right');
record(await save.isDisabled() && await waiting.count() === 0, 'untouched, nothing is unsaved and nothing is said');

await card.locator('#password-current').fill(FIRST);
await card.locator('#password-new').fill(SECOND);
await card.locator('#password-again').fill(`${SECOND}x`);
const said = await waiting.innerText().catch(() => '');
record(/typed the same twice/.test(said), `a mistyped repeat is said in words on the card, not on hover ("${said}")`);
record(await save.isEnabled(), 'typing is an unsaved change: Save is on');
await save.click();
const alert = card.getByRole('alert');
await alert.waitFor({ timeout: 10_000 }).catch(() => undefined);
record(/not changed/.test(await alert.innerText().catch(() => '')), `Save refuses half a change in words ("${await alert.innerText().catch(() => '')}")`);
const later = await browser.newContext();
record((await signIn(later, FIRST)) === 200, 'and the password is as it was');

await card.locator('#password-again').fill(SECOND);
record(await waiting.count() === 0 && await alert.count() === 0 && await change.isEnabled(), 'all three right, nothing more is asked for and Change Password is on');
await save.click();
await card.getByText('Password changed').waitFor({ timeout: 10_000 }).catch(() => undefined);
record(await card.getByText('Password changed').isVisible(), "the page's Save changes it, and says so");
record(await card.locator('#password-current').inputValue() === '' && await save.isDisabled(), 'and empties the fields, leaving nothing unsaved');
record((await signIn(later, FIRST)) !== 200, 'the old password no longer signs in');
record((await signIn(later, SECOND)) === 200, 'the new one does');

// The card's own button changes it too, alone.
await card.locator('#password-current').fill(SECOND);
await card.locator('#password-new').fill(FIRST);
await card.locator('#password-again').fill(FIRST);
await change.click();
await card.getByText('Password changed').waitFor({ timeout: 10_000 }).catch(() => undefined);
record((await signIn(later, FIRST)) === 200 && await save.isDisabled(), 'Change Password on the card changes it as well, leaving nothing unsaved');

// A wrong current password is refused in words.
await card.locator('#password-current').fill('not-the-password');
await card.locator('#password-new').fill(SECOND);
await card.locator('#password-again').fill(SECOND);
await save.click();
await alert.waitFor({ timeout: 10_000 }).catch(() => undefined);
record(await alert.isVisible(), `a wrong current password is refused on the card ("${await alert.innerText().catch(() => '')}")`);

// Discard clears it.
await page.getByRole('button', { name: 'Discard' }).click();
await card.waitFor({ timeout: 10_000 }).catch(() => undefined);
await page.waitForTimeout(500);
record(await card.locator('#password-current').inputValue() === '' && await save.isDisabled(), 'Discard clears what was typed');

// Somebody whose password is a directory's is offered nothing to change.
const { users } = await graphql('query { users { username type } }');
const outside = users.find((user) => user.type === 'EXTERNAL');
if (outside !== undefined && outside.username === (process.env.ORKNUX_USER ?? 'alice')) {
  const mine = await browser.contexts()[0].newPage();
  await mine.goto(`${BASE}/preferences`, { waitUntil: 'domcontentloaded' });
  await mine.getByRole('heading', { name: 'Profile' }).waitFor({ timeout: 20_000 }).catch(() => undefined);
  record(await mine.getByTestId('preferences-password').count() === 0, `${outside.username}, signed in through the directory, has no Password card`);
}

await own.close();
await later.close();
await finish(browser);
