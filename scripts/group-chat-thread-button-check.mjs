/**
 * Reply in thread on one's own channel message sits below the message, at its right edge, and is not drawn on a
 * message that already has a thread - that one is opened from its "N replies" link (alice #873).
 *
 * On rc.16 it sat above the bubble beside the time, and stayed on a message with replies, next to the link.
 * Measured at 1280 and on a 390 phone. No model: the messages are said over GraphQL.
 */
import { BASE, WORKSPACE, open, record, finish, shot } from './suite/harness.mjs';

const PREFIX = 'zzThreadButton';
const stamp = Date.now();
const { browser, page, graphql } = await open({ viewport: { width: 1280, height: 900 } });

async function sweep() {
  const found = await graphql('query ($w: ID!) { groupChats(workspaceId: $w) { id title } }', { w: WORKSPACE });
  for (const old of found.groupChats.filter((one) => one.title.startsWith(PREFIX))) {
    await graphql('mutation ($id: ID!) { deleteGroupChat(id: $id) }', { id: old.id }).catch(() => undefined);
  }
}

try {
  await sweep();
  const id = (
    await graphql('mutation ($input: CreateGroupChatInput!) { createGroupChat(input: $input) { id } }', {
      input: { workspaceId: WORKSPACE, title: `${PREFIX} ${stamp}` },
    })
  ).createGroupChat.id;
  const say = async (text, parentIndex) =>
    (await graphql('mutation ($id: ID!, $t: String!, $p: Int) { sendGroupChatMessage(id: $id, text: $t, parentIndex: $p) { index } }', { id, t: text, p: parentIndex ?? null }))
      .sendGroupChatMessage.index;
  const threaded = await say(`has a thread ${stamp}`);
  await say('a reply in it', threaded);
  const bare = await say(`no thread yet ${stamp}`);

  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await page.goto(`${BASE}/chat/group/${id}`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-testid="group-chat-message"]', { timeout: 25_000 });
    await page.waitForTimeout(800);
    const row = (index) => page.locator(`[data-testid="group-chat-message"][data-index="${index}"]`);
    await row(bare).hover();
    const seen = await page.evaluate(({ bare, threaded }) => {
      const message = (index) => document.querySelector(`[data-testid="group-chat-message"][data-index="${index}"]`);
      const after = (index) => {
        // The button may be drawn as a sibling under the message rather than inside it.
        const own = message(index);
        const scope = own?.parentElement ?? document;
        return [...scope.querySelectorAll('[data-testid="group-chat-thread-reply"]')].filter((button) => {
          const mine = button.closest('[data-testid="group-chat-message"]');
          if (mine) return mine === own;
          // A sibling of the message: the nearest message before it is the one it belongs to.
          let previous = button.closest('div')?.previousElementSibling;
          while (previous && !previous.matches?.('[data-testid="group-chat-message"]')) previous = previous.previousElementSibling;
          return previous === own;
        });
      };
      const bubble = message(bare)?.querySelector('[data-testid="group-chat-text"]')?.getBoundingClientRect();
      const button = after(bare)[0]?.getBoundingClientRect();
      return {
        bareButtons: after(bare).length,
        threadedButtons: after(threaded).length,
        link: !!document.querySelector(`[data-testid="group-chat-thread-link"][data-index="${threaded}"]`),
        below: bubble && button ? button.top >= bubble.bottom - 1 : false,
        rightEdge: bubble && button ? Math.abs(button.right - bubble.right) <= 48 && button.left > bubble.left + bubble.width / 2 : false,
        bubble: bubble ? { top: Math.round(bubble.top), bottom: Math.round(bubble.bottom), left: Math.round(bubble.left), right: Math.round(bubble.right) } : null,
        button: button ? { top: Math.round(button.top), left: Math.round(button.left), right: Math.round(button.right) } : null,
      };
    }, { bare, threaded });
    await page.screenshot({ path: shot(`group-chat-thread-button-${width}.png`) });
    record(seen.bareButtons === 1, `at ${width} px one's own message with no thread has Reply in thread (${seen.bareButtons})`);
    record(seen.below && seen.rightEdge, `at ${width} px it is below the message, at its right edge (${JSON.stringify({ bubble: seen.bubble, button: seen.button })})`);
    record(seen.threadedButtons === 0 && seen.link, `at ${width} px a message that has a thread draws no Reply in thread, only its replies link (${seen.threadedButtons}, link ${seen.link})`);
  }
} catch (cause) {
  record(false, `the check stopped: ${cause?.message ?? cause}`);
} finally {
  await sweep().catch(() => undefined);
  await finish(browser);
}
