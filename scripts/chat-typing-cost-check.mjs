/**
 * Typing in a long chat formats no dates.
 *
 * Every keystroke draws the chat page again, and every line and tool call in
 * it carries a time. Each time was written with `toLocaleString(options)`,
 * which builds a new date formatter per call - about a millisecond each on a
 * 2020 laptop - so a chat of a few hundred lines lagged behind the keyboard.
 * The times now go through formatters made once, so typing formats nothing
 * through `Date`'s own methods at all; this counts those calls while typing.
 *
 * Makes one chat of its own, answers its messages, and deletes it.
 */
import { BASE, WORKSPACE, open, record, finish } from './suite/harness.mjs';

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 900 } });
const PREFIX = 'zz typing cost';

const sweep = async () => {
  const { chatSessions } = await graphql(
    `query($w: ID!) { chatSessions(workspaceId: $w) { id title } }`,
    { w: WORKSPACE },
  ).catch(() => ({ chatSessions: [] }));
  for (const old of chatSessions.filter((one) => (one.title ?? '').startsWith(PREFIX))) {
    await graphql(`mutation($id: ID!) { deleteChat(id: $id) }`, { id: old.id }).catch(() => undefined);
  }
};

await page.addInitScript(() => {
  window.__dateFormats = 0;
  for (const name of ['toLocaleString', 'toLocaleTimeString', 'toLocaleDateString']) {
    const original = Date.prototype[name];
    Date.prototype[name] = function (...args) {
      window.__dateFormats++;
      return original.apply(this, args);
    };
  }
});

try {
  const started = await graphql(`mutation($input: StartChatInput!) { startChat(input: $input) { id } }`, {
    input: { workspaceId: WORKSPACE, title: `${PREFIX} ${Date.now()}` },
  });
  const base = Date.now() - 3_600_000;
  const said = (role, content, actor, seconds) => ({
    role, content, actor, takes: [], thinking: null, thinkingMillis: null, at: new Date(base + seconds * 1000).toISOString(), attachments: [],
  });
  const lines = [];
  for (let turn = 0; turn < 40; turn++) {
    lines.push(said('user', `Question ${turn}`, 'alice', turn * 60));
    lines.push(said('tool', JSON.stringify({ name: 'memory_search', arguments: {}, result: {} }), 'memory_search', turn * 60 + 5));
    lines.push(said('assistant', `Answer ${turn}`, null, turn * 60 + 9));
  }

  await page.route('**/graphql', async (route) => {
    const body = route.request().postDataJSON() ?? {};
    if (!(body.query ?? '').includes('chatMessages')) return route.continue();
    return route.fulfill({ json: { data: { chatMessages: lines } } });
  });

  await page.goto(`${BASE}/chat/${started.startChat.id}`, { waitUntil: 'domcontentloaded' });
  await page.getByText('Answer 39').waitFor({ timeout: 20_000 });
  await page.waitForTimeout(1000);
  const box = page.getByRole('textbox', { name: 'Message' });
  await box.click();

  const before = await page.evaluate(() => window.__dateFormats);
  const typed = 'the quick brown fox';
  await box.pressSequentially(typed, { delay: 20 });
  await page.waitForTimeout(300);
  const during = (await page.evaluate(() => window.__dateFormats)) - before;

  record((await box.inputValue()) === typed, `what was typed is in the box (${JSON.stringify(await box.inputValue())})`);
  record(during === 0, `typing ${typed.length} keys into a chat of ${lines.length} lines formats no date through Date's methods (${during} calls)`);
  await box.fill('');
} finally {
  await sweep();
}

await finish(browser);
