/**
 * "Show that the bot is working" on a Slack trigger's own page.
 *
 * The mark itself - "is typing…" in the thread, or an hourglass - is the
 * server's, driven against a stand-in Slack by `TriggerWorkingTest`; a browser
 * cannot make Slack deliver a message. What is here is the setting: drawn on an
 * incoming trigger, on to start with - a new Slack trigger shows it unless told
 * not to - and saved both ways with the rest of the form intact.
 *
 * Its own scratch trigger on the workspace's first Slack connection, deleted at
 * the end. A workspace with no Slack connection has nothing to check.
 */
import { BASE, WORKSPACE, open, record, drawn, finish } from './suite/harness.mjs';

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 1000 } });
const NAME = `zz show working check ${Date.now()}`;

const stored = async (id) => (await graphql(`query($id: ID!) { trigger(id: $id) { name showWorking } }`, { id })).trigger;
const box = () => page.getByTestId('trigger-show-working');

let made = null;
try {
  const slack = (await graphql(`query($w: ID!) { workspaceConnections(workspaceId: $w) { id type } }`, { w: WORKSPACE })).workspaceConnections.find(
    (one) => one.type === 'SLACK',
  );
  if (slack === undefined) throw new Error('the workspace has no Slack connection to make a trigger on');
  made = (
    await graphql(
      `mutation($input: CreateTriggerInput!) { createTrigger(input: $input) { id } }`,
      { input: { workspaceId: WORKSPACE, name: NAME, type: 'INCOMING_CONNECTION', connectionId: slack.id, action: 'MENTION', enabled: false } },
    )
  ).createTrigger.id;
  record((await stored(made)).showWorking === true, 'a new Slack trigger starts with the mark');

  await page.goto(`${BASE}/workspace/${WORKSPACE}/triggers/${made}`, { waitUntil: 'domcontentloaded' });
  if (!(await drawn(page, 'the trigger settings page'))) throw new Error('the settings page never drew');
  await box().waitFor({ state: 'visible', timeout: 10_000 });
  record(await box().isChecked(), 'the page draws the setting, ticked');

  await box().uncheck();
  await page.getByRole('button', { name: 'Save Changes' }).click();
  await page.waitForSelector('text=Saved.', { timeout: 10_000 });
  record((await stored(made)).showWorking === false, 'unticking it and saving stores it');

  await page.reload({ waitUntil: 'domcontentloaded' });
  await box().waitFor({ state: 'visible', timeout: 10_000 });
  record(!(await box().isChecked()), 'and the page opens on it again');

  await box().check();
  await page.getByRole('button', { name: 'Save Changes' }).click();
  await page.waitForTimeout(1_000);
  const last = await stored(made);
  record(last.showWorking === true && last.name === NAME, 'and on again, with the rest of the form kept');
} catch (cause) {
  record(false, `the check stopped: ${cause instanceof Error ? cause.message : String(cause)}`);
} finally {
  if (made !== null) await graphql(`mutation($id: ID!) { deleteTrigger(id: $id) }`, { id: made }).catch(() => undefined);
}

await finish(browser);
