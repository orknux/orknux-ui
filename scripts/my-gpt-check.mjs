/**
 * My GPT, end to end but for Codex itself: a chat handed to the person's own
 * Codex says how to connect it while it is not; connected - by this file, which
 * pairs with a real code and speaks the bridge's half of `/api/codex` - it takes
 * the message, shows what Codex runs, puts an approval in the chat as a card and
 * the reply under it. Always allow opens the rule to be read and changed before
 * it is kept. Preferences draws nothing of it in a browser; in the desktop app,
 * stood in for here, it draws the section and what is pressed reaches the app.
 *
 * Makes its own chat and client, and removes both.
 */
import { BASE, WORKSPACE, open, record, finish, shot } from './suite/harness.mjs';

const { browser, context, page, graphql } = await open({ viewport: { width: 1600, height: 1000 } });
const wait = (ms) => new Promise((done) => { setTimeout(done, ms); });
const start = async (title) => {
  const { startChat } = await graphql('mutation($input: StartChatInput!) { startChat(input: $input) { id } }', { input: { workspaceId: WORKSPACE, title } });
  return startChat.id;
};
// A bridge of an earlier run's is let go of a little after it went.
for (let tries = 0; tries < 60 && (await graphql('query { codexChat { connected } }')).codexChat.connected; tries += 1) await wait(1000);
const CHAT = await start(`my-gpt-check ${Date.now()}`);
const COMMAND = './mvnw test -Dtest=ParserTest';
let bridge = null;
let polling = true;

/** The bridge's half: polls until something named `action` comes, dropping nothing. */
const came = [];
async function poll(headers) {
  while (polling) {
    const answer = await fetch(`${BASE}/api/codex/next?wait=5&client=Codex&version=1.0.0&capabilities=files`, { headers }).catch(() => null);
    if (answer?.status === 200) came.push(await answer.json());
    else if (answer?.status !== 204) await wait(300);
  }
}
async function next(action) {
  for (let tries = 0; tries < 150; tries += 1) {
    const at = came.findIndex((one) => one.action === action);
    if (at >= 0) return came.splice(at, 1)[0].arguments;
    await wait(100);
  }
  return null;
}
const post = (where, body) => fetch(`${BASE}${where}`, { method: 'POST', headers: { ...bridge, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

try {
  await page.goto(`${BASE}/chat/${CHAT}`, { waitUntil: 'domcontentloaded' });
  const box = page.locator('#chat-composer');
  await box.waitFor({ timeout: 20_000 });
  await page.getByTestId('chat-picker').click();
  const entry = page.getByRole('option', { name: /My GPT/ }).or(page.locator('button', { hasText: 'My GPT' })).first();
  await entry.waitFor({ timeout: 10_000 });
  await page.screenshot({ path: shot('my-gpt-picker.png') });
  await entry.click();
  const mark = page.locator('[data-testid="chat-own-mark"][data-own="CODEX"]');
  record(await mark.waitFor({ timeout: 10_000 }).then(() => true, () => false), 'the picker hands the chat to My GPT, and the header shows its mark');
  record((await page.getByTestId('chat-own-status').getAttribute('data-connected')) === 'false', 'and says it is not connected');

  await box.fill('Why does the parser test fail?');
  await box.press('Enter');
  const steps = page.getByTestId('chat-own-setup');
  record(await steps.waitFor({ timeout: 20_000 }).then(() => true, () => false), 'while it is not connected, the answer has the steps under it');
  await steps.getByTestId('client-pairing-start').click();
  const command = (await steps.getByTestId('client-pairing-link').innerText({ timeout: 10_000 })).trim();
  record(/^npx @orknux\/codex https?:\/\/\S+\/pair\/[A-Z0-9]{3}-[A-Z0-9]{3}$/.test(command), `the command has the pairing link in it: ${command.replace(/pair\/.*/, 'pair/…')}`);
  await page.screenshot({ path: shot('my-gpt-connect.png') });

  const paired = await fetch(`${BASE}/api/clients/pair`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: command.split('/').pop(), client: 'Codex', name: 'my-gpt-check' }),
  });
  bridge = { Authorization: `Bearer ${(await paired.json()).credential}` };
  record(paired.ok, 'and its code connects a bridge');
  void poll(bridge);
  await wait(500);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator('[data-testid="chat-own-status"][data-connected="true"]').waitFor({ timeout: 20_000 }).catch(() => undefined);
  record((await page.getByTestId('chat-own-status').getAttribute('data-connected')) === 'true', 'connected, the header says so');

  await box.fill('Why does the parser test fail?');
  await box.press('Enter');
  const message = await next('message');
  record(message?.text === 'Why does the parser test fail?' && String(message.chat_id) === CHAT, 'the message reaches the bridge, with its chat');

  await post('/api/codex/activity', { chat_id: CHAT, phase: 'start', id: 'c1', tool: 'Command', summary: 'rg -n ParserTest' });
  record(await page.locator('[data-own-activity]').waitFor({ timeout: 10_000 }).then(() => true, () => false), 'what Codex runs is said while it runs');
  await post('/api/codex/activity', { chat_id: CHAT, phase: 'end', id: 'c1', tool: 'Command', summary: 'src/test/ParserTest.kt:12' });

  const asked = await post('/api/codex/approvals', { chat_id: CHAT, question: 'Codex wants to run a command', subject: COMMAND, detail: 'To see the failure itself.', rule: '\\./mvnw test( .*)?' });
  record(asked.status === 201, `the approval is taken (${asked.status})`);
  const card = page.locator('[data-interaction-kind="codex.approval"][data-interaction-open="true"]');
  await card.waitFor({ timeout: 15_000 });
  record((await card.locator('[data-approval-subject]').innerText()).trim() === COMMAND, 'the card shows the command whole');
  record((await card.locator('[data-interaction-option]').count()) === 4, 'with Allow, Allow in this chat, Always allow and Refuse');
  await page.screenshot({ path: shot('my-gpt-card.png') });
  await card.locator('[data-interaction-option="allow-always"]').click();
  const rule = card.locator('[data-approval-rule]');
  record((await rule.inputValue()) === '\\./mvnw test( .*)?', 'Always allow opens the suggested rule instead of keeping it');
  record(came.length === 0, 'and nothing is allowed by opening it');
  await page.screenshot({ path: shot('my-gpt-rule.png') });
  await rule.fill('\\./mvnw test -Dtest=.*');
  await card.locator('[data-approval-keep]').click();
  const decided = await next('approval');
  record(decided?.decision === 'allow-always' && decided.rule === '\\./mvnw test -Dtest=.*', `the rule as changed goes to the bridge (${JSON.stringify(decided)})`);
  const outcome = page.locator('[data-interaction-kind="codex.approval"] [data-interaction-outcome]');
  await outcome.waitFor({ timeout: 10_000 });
  record(/Always allowed: \\\.\/mvnw test -Dtest=\.\*/.test(await outcome.innerText()), 'and the card says what is allowed from now on');

  await post('/api/codex/replies', { chat_id: CHAT, text: 'The parser drops the last token when the input has no newline at its end.' });
  record(await page.getByText('drops the last token').first().waitFor({ timeout: 15_000 }).then(() => true, () => false), 'the reply is drawn');
  await wait(800);
  await page.screenshot({ path: shot('my-gpt-reply.png') });

  await box.fill('Fix it.');
  await box.press('Enter');
  await next('message');
  await page.getByRole('button', { name: 'Stop', exact: true }).first().click();
  record(String((await next('stop'))?.chat_id) === CHAT, 'Stop reaches the bridge');

  await page.setViewportSize({ width: 390, height: 844 });
  await post('/api/codex/approvals', { chat_id: CHAT, question: 'Codex wants to run a command', subject: `git commit -m "${'a long message '.repeat(12).trim()}"`, detail: '', rule: 'git commit( .*)?' });
  await card.waitFor({ timeout: 15_000 });
  await card.locator('[data-interaction-option="allow-always"]').click();
  await card.scrollIntoViewIfNeeded();
  const wide = await card.evaluate((one) => ({ own: one.scrollWidth - one.clientWidth, right: one.getBoundingClientRect().right, page: window.innerWidth }));
  record(wide.own <= 0 && wide.right <= wide.page, `on a phone the card stays on the page (${JSON.stringify(wide)})`);
  await page.screenshot({ path: shot('my-gpt-phone.png') });

  // Preferences: nothing in a browser, the section in the desktop app.
  await page.setViewportSize({ width: 1280, height: 1000 });
  await page.goto(`${BASE}/preferences`, { waitUntil: 'domcontentloaded' });
  await page.getByTestId('preferences-clients').waitFor({ timeout: 20_000 });
  record((await page.getByTestId('preferences-my-gpt').count()) === 0, 'in a browser Preferences has no My GPT section');

  await context.addInitScript(() => {
    let held = { installed: true, account: { signedIn: false, email: null, plan: null }, paired: false, connected: false, user: '', folder: '', may: 'read', approves: 'ask', rules: [], error: null };
    const listeners = new Set();
    const now = (changes) => { held = { ...held, ...changes }; listeners.forEach((one) => one(held)); return Promise.resolve(held); };
    window.__gpt = { links: [], sets: [] };
    window.orknuxDesktop = {
      tabShortcuts() {}, recordingKeys() {}, appVersion: () => '1.8.5',
      myGpt: {
        state: () => Promise.resolve(held),
        connect: (link) => { window.__gpt.links.push(link); return now({ paired: true, connected: true, user: 'alice', folder: '/home/alice/projects/orknux' }); },
        disconnect: () => now({ paired: false, connected: false }),
        chooseFolder: () => now({ folder: '/home/alice/projects/another' }),
        signIn: () => now({ account: { signedIn: true, email: 'alice@example.com', plan: 'plus' } }),
        signOut: () => now({ account: { signedIn: false, email: null, plan: null } }),
        set: (changes) => { window.__gpt.sets.push(changes); return now(changes); },
        onState: (one) => { listeners.add(one); return () => listeners.delete(one); },
      },
    };
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  const section = page.getByTestId('preferences-my-gpt');
  await section.waitFor({ timeout: 20_000 });
  await section.locator('[data-my-gpt-connect]').click();
  await section.locator('[data-testid="my-gpt"][data-connected="true"]').waitFor({ timeout: 10_000 });
  const links = await page.evaluate(() => window.__gpt.links);
  record(links.length === 1 && new RegExp(`^${BASE.replace(/[.]/g, '\\.')}/pair/[A-Z0-9]{3}-[A-Z0-9]{3}$`).test(links[0]), 'in the desktop app Connect hands it a pairing link of this server');
  await section.getByRole('button', { name: 'Sign in with ChatGPT' }).click();
  record(/alice@example\.com, Plus plan/.test(await section.locator('[data-my-gpt="account"]').innerText()), 'the account and its plan are named once signed in');

  await section.locator('[data-my-gpt-add-rule]').click();
  await section.locator('[data-my-gpt-rule] input').fill('git (');
  record(await section.locator('[data-my-gpt-save-rules]').isDisabled(), 'a pattern that is no regular expression cannot be saved');
  await section.locator('[data-my-gpt-rule] input').fill('git (status|diff|log).*');
  record((await page.evaluate(() => window.__gpt.sets.length)) === 0, 'a rule being typed is not yet one');
  await section.scrollIntoViewIfNeeded();
  await page.screenshot({ path: shot('my-gpt-preferences.png') });
  await section.locator('[data-my-gpt-save-rules]').click();
  const sets = await page.evaluate(() => window.__gpt.sets);
  record(JSON.stringify(sets) === JSON.stringify([{ rules: [{ pattern: 'git (status|diff|log).*', then: 'allow' }] }]), `saved, it reaches the app (${JSON.stringify(sets)})`);

  await section.getByLabel('Who approves', { exact: true }).last().click();
  await page.getByRole('option', { name: 'Automatic review' }).click();
  record(await section.locator('[data-my-gpt-unused]').isVisible(), 'with Automatic review the rules are said not to be used');
  await page.setViewportSize({ width: 390, height: 844 });
  await section.locator('[data-testid="my-gpt-rules"]').scrollIntoViewIfNeeded();
  await wait(600);
  const over = await section.evaluate((one) => [...one.querySelectorAll('*')].filter((it) => it.getBoundingClientRect().right > window.innerWidth + 0.5).length);
  record(over === 0, `on a phone nothing of it leaves the page (${over})`);
  await page.screenshot({ path: shot('my-gpt-preferences-phone.png') });
} finally {
  polling = false;
  if (bridge !== null) await post('/api/codex/bye?client=Codex', {}).catch(() => undefined);
  await graphql('mutation($id: ID!) { deleteChat(id: $id) }', { id: CHAT }).catch((failed) => record(false, `the chat was not deleted: ${failed.message}`));
  const { myClients } = await graphql('query { myClients { id name } }');
  for (const one of myClients.filter((it) => it.name === 'my-gpt-check')) await graphql('mutation($id: ID!) { disconnectClient(id: $id) }', { id: one.id });
}
await finish(browser);
