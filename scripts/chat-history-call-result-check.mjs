/**
 * A tool call read back out of a chat's history shows what it returned.
 *
 * A call watched live drew its result; the same call after a reload drew only
 * its arguments, because the history the page reads carried the calls and not
 * what they got back. Now it carries the recorded result, and the call line
 * says "Returned" and shows it when opened. A call nothing was recorded for
 * shows no result rather than "Running".
 *
 * Canned: the chat's history is answered here with two calls, so nothing
 * needs a model. The chat itself is real and deleted at the end.
 */
import { BASE, WORKSPACE, open, record, finish } from './suite/harness.mjs';

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 900 } });
const { startChat } = await graphql('mutation($w: ID!) { startChat(input: { workspaceId: $w, title: "zz history call" }) { id } }', { w: WORKSPACE });
const chatId = startChat.id;

const HISTORY = [
  { role: 'user', content: 'Which repositories are there?', actor: null, takes: [], thinking: null, thinkingMillis: null, at: null, attachments: [], link: null, result: null },
  { role: 'tool', content: '{"owner":"orknux"}', actor: 'github_listRepos', takes: [], thinking: null, thinkingMillis: null, at: null, attachments: [], link: null, result: '{"repos":[{"name":"orknux-server"}]}' },
  { role: 'tool', content: '{"query":"fix"}', actor: 'github_searchCommits', takes: [], thinking: null, thinkingMillis: null, at: null, attachments: [], link: null, result: null },
  { role: 'assistant', content: 'There is orknux-server.', actor: null, takes: [], thinking: null, thinkingMillis: null, at: null, attachments: [], link: null, result: null },
];

await page.route('**/graphql', async (route) => {
  const query = route.request().postDataJSON()?.query ?? '';
  if (query.includes('chatMessages(')) {
    const answered = await route.fetch();
    const json = await answered.json();
    if (json.data) json.data.chatMessages = HISTORY;
    return route.fulfill({ response: answered, json });
  }
  return route.continue();
});

try {
  await page.goto(`${BASE}/chat/${chatId}`, { waitUntil: 'domcontentloaded' });
  const lines = page.getByTestId('call-line');
  await lines.first().waitFor({ timeout: 20_000 }).catch(() => undefined);
  record(await lines.count() === 2, `both calls are drawn (${await lines.count()})`);

  const listed = lines.nth(0);
  const state = (await listed.locator('button').first().innerText().catch(() => '')).replace(/\s+/g, ' ');
  record(/returned/i.test(state), `a call with a recorded result says it returned (${state})`);
  await listed.locator('button').first().click().catch(() => undefined);
  await page.waitForTimeout(300);
  const body = await listed.innerText().catch(() => '');
  record(body.includes('orknux-server'), 'and opened, shows what came back');

  const pending = lines.nth(1);
  const pendingState = (await pending.innerText().catch(() => '')).replace(/\s+/g, ' ');
  record(!/running/i.test(pendingState) && await pending.getAttribute('data-running') !== 'true',
    `one nothing was recorded for is not drawn as still running (${pendingState})`);
} finally {
  await graphql('mutation($id: ID!) { deleteChat(id: $id) }', { id: chatId }).catch(() => undefined);
}

await finish(browser);
