/**
 * After a Slack account is linked, the pages say so plainly. The linking page
 * turns into a success page - "Slack account linked", which Slack account and
 * which Orknux account, back to Slack - with no code left to copy and no New
 * code to link again. And on Preferences the linked accounts are a list of
 * their own, each a row in a box under the label, not a line of text that
 * reads as part of it.
 *
 * Slack is never reached: the code, and the link arriving, are answered by
 * the check, so nothing is linked and nothing is posted.
 */
import { BASE, USER, open, record, finish } from './suite/harness.mjs';

const { browser, page } = await open({ viewport: { width: 1280, height: 900 } });

const LINK = { id: '990001', slackTeamId: 'T0TEAM001', slackUserId: 'U0CHECK01', slackName: 'Check Person', linkedAt: new Date().toISOString() };
let arrived = false;

await page.route('**/graphql', async (route) => {
  const body = route.request().postData() ?? '';
  const answer = (data) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data }) });
  if (body.includes('startSlackLink')) {
    // The code is made; the link "arrives from Slack" on the next look.
    setTimeout(() => (arrived = true), 500);
    return answer({ startSlackLink: { code: 'K7QM4XPA', expiresAt: new Date(Date.now() + 600_000).toISOString(), message: 'link K7QM4XPA' } });
  }
  if (body.includes('mySlackLinks')) return answer({ mySlackLinks: arrived ? [LINK] : [] });
  return route.continue();
});

await page.goto(`${BASE}/link/slack`, { waitUntil: 'domcontentloaded' });
await page.getByTestId('slack-link-message').waitFor({ timeout: 15_000 }).catch(() => undefined);
record((await page.getByTestId('slack-link-message').textContent().catch(() => '')) === 'link K7QM4XPA', 'the page shows the line to send');

await page.getByTestId('slack-link-done').waitFor({ timeout: 15_000 }).catch(() => undefined);
const title = (await page.locator('h1').first().textContent().catch(() => '')) ?? '';
const done = (await page.getByTestId('slack-link-done').textContent().catch(() => '')) ?? '';
record(title === 'Slack account linked', `linked, the heading says so ("${title}")`);
record(done.includes('Check Person') && done.includes(USER), `it names the Slack account and the Orknux account ("${done}")`);
record((await page.getByTestId('slack-link-message').count()) === 0, 'no code is left to copy');
record((await page.getByTestId('slack-link-again').count()) === 0, 'and there is no New code to link again');
const intro = await page.getByText('Copy this line and paste it', { exact: false }).count();
record(intro === 0, 'nor the instructions for linking');

await page.goto(`${BASE}/preferences#slack`, { waitUntil: 'domcontentloaded' });
const row = page.locator('[data-testid="slack-link-list"] li[data-slack-link="U0CHECK01"]');
await row.waitFor({ timeout: 15_000 }).catch(() => undefined);
record((await row.count()) === 1, 'on Preferences the linked account is a row in a list');
if ((await row.count()) === 1) {
  const list = page.getByTestId('slack-link-list');
  const boxed = await list.evaluate((element) => {
    const style = getComputedStyle(element);
    return { border: style.borderTopWidth, background: style.backgroundColor };
  });
  record(boxed.border !== '0px', `the list is boxed apart from the label (border ${boxed.border}, ${boxed.background})`);
  const label = await page.getByText('Linked Slack accounts', { exact: true }).first().boundingBox();
  const box = await list.boundingBox();
  const gap = box && label ? box.y - (label.y + label.height) : -1;
  record(gap >= 8, `with room between the label and the list (${Math.round(gap)} px)`);
  const detail = (await row.textContent()) ?? '';
  record(detail.includes('Check Person') && detail.includes('U0CHECK01') && /unlink/i.test(detail), `the row holds the name, the Slack user and Unlink ("${detail}")`);
}

await finish(browser);
