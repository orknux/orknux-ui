/**
 * A box's Details are asked with the saved token, and Test connection with the
 * one in the field. A token typed and tested but not saved passed the test
 * while Details beside it said the box wanted a valid bearer token, and
 * nothing said why the two disagreed.
 *
 *   saved    - Details that fail with nothing typed say only why they failed
 *   typed    - with a token typed and not saved, they also say Details use the
 *              saved one and that saving uses the typed one
 *
 * Makes a box at an address that never resolves, so Details always fail, and
 * removes it.
 */
import { BASE, open, record, finish, drawn } from './suite/harness.mjs';

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 1000 } });
const NAME = `zz-token-${Date.now()}`;

let made = null;
try {
  made = (await graphql(
    'mutation ($input: BoxInput!) { createBox(input: $input) { id } }',
    { input: { name: NAME, label: 'zz', address: 'http://zz-box.invalid:8080', token: 'zz-saved' } },
  )).createBox.id;

  await page.goto(`${BASE}/admin/boxes/${made}`, { waitUntil: 'domcontentloaded' });
  await drawn(page, NAME);
  const error = page.locator('[data-box-info-error]');
  const hint = page.locator('[data-box-info-unsaved-token]');
  record(await error.waitFor({ timeout: 20_000 }).then(() => true, () => false), 'saved: Details at an unreachable box say they failed');
  record((await hint.count()) === 0, 'saved: with nothing typed, nothing is said about an unsaved token');

  await page.locator('#box-token').fill('zz-typed');
  const before = await hint.innerText().catch(() => '');
  record(before.includes('saved token') && before.includes('Refresh'), `typed: the refusal says it was the saved token, and that Refresh asks with the typed one (${before})`);
  const asked = page.waitForRequest((request) => request.url().includes('/graphql') && (request.postData() ?? '').includes('zz-typed'), { timeout: 10_000 });
  await page.getByRole('button', { name: 'Refresh' }).click();
  record(await asked.then(() => true, () => false), 'typed: Refresh asks the box with the token in the field');
  await error.waitFor({ timeout: 20_000 }).catch(() => {});
  const said = await hint.innerText().catch(() => '');
  record(said.includes('in the field, not saved'), `typed: then it says the typed token was asked with (${said})`);
  const below = await page.evaluate(() => {
    const e = document.querySelector('[data-box-info-error]')?.getBoundingClientRect();
    const h = document.querySelector('[data-box-info-unsaved-token]')?.getBoundingClientRect();
    return e && h ? h.top >= e.bottom : false;
  });
  record(below, 'typed: the note is drawn under the refusal');

  await page.locator('#box-token').fill('');
  record((await hint.count()) === 0, 'cleared: the note goes with the typed token');
} finally {
  if (made !== null) await graphql(`mutation { deleteBox(id: "${made}") }`).catch(() => {});
}

await finish(browser);
