/**
 * A message to My Claude Code while no session is connected: the answer says
 * it was not sent and gives the start command as a block with Copy, and under
 * it the whole setup is drawn per operating system - Windows, and macOS and
 * Linux - each command with its own Copy, the tab switchable.
 *
 * Needs the signed-in person's Claude Code not to be connected, which it is
 * not on a test server. Makes its own chat and deletes it.
 */
import { BASE, WORKSPACE, open, record, finish } from './suite/harness.mjs';

const START = 'claude --dangerously-load-development-channels plugin:orknux@orknux';
const { browser, page, graphql } = await open({
  viewport: { width: 1400, height: 1000 },
  context: { permissions: ['clipboard-read', 'clipboard-write'] },
});

const { claudeCodeChat } = await graphql('query { claudeCodeChat { available connected } }');
if (claudeCodeChat.connected) {
  console.log('NOTE: a Claude Code is connected for this person; this check needs none.');
}
const CHAT = (await graphql('mutation($input: StartChatInput!) { startChat(input: $input) { id } }', {
  input: { workspaceId: WORKSPACE, title: `claude-connect-check ${Date.now()}` },
})).startChat.id;
await graphql('mutation($id: ID!) { chooseChatClaudeCode(id: $id) { id } }', { id: CHAT });

/** What a Copy button put on the clipboard. */
async function copied(button) {
  await page.evaluate(() => navigator.clipboard.writeText(''));
  await button.click();
  return page.evaluate(() => navigator.clipboard.readText());
}

try {
  await page.goto(`${BASE}/chat/${CHAT}`, { waitUntil: 'domcontentloaded' });
  const box = page.locator('#chat-composer');
  await box.waitFor({ timeout: 20_000 });
  await box.fill('hello');
  await box.press('Enter');

  const answer = page.getByText("Your Claude Code isn't connected", { exact: false }).first();
  record(await answer.waitFor({ timeout: 20_000 }).then(() => true, () => false), 'the answer says Claude Code is not connected');

  const block = page.locator('[data-testid="code-block"]', { hasText: START }).first();
  record((await block.count()) === 1, 'the answer gives the start command as a code block');
  if ((await block.count()) === 1) {
    const got = await copied(block.locator('[data-testid="code-copy"]'));
    record(got.trim() === START, `and its Copy copies it (${JSON.stringify(got.trim())})`);
  }

  const setup = page.locator('[data-testid="chat-claude-setup"]');
  record(await setup.waitFor({ timeout: 5_000 }).then(() => true, () => false), 'the setup is drawn under the answer');
  if ((await setup.count()) === 1) {
    for (const [tab, os, install] of [
      ['claude-steps-windows', 'windows', 'irm https://claude.ai/install.ps1 | iex'],
      ['claude-steps-unix', 'unix', 'curl -fsSL https://claude.ai/install.sh | bash'],
    ]) {
      await setup.locator(`[data-testid="${tab}"]`).click();
      const steps = setup.locator(`[data-os="${os}"]`);
      record((await steps.count()) === 1, `the ${os} tab switches the commands`);
      const commands = await steps.locator('pre').allInnerTexts();
      record(commands.some((one) => one.includes(install)), `${os}: Claude Code's own installer (${install})`);
      record(commands.some((one) => one.includes('/plugin install orknux@orknux')), `${os}: the plugin's install lines`);
      record(commands.some((one) => one.trim() === START), `${os}: the start command`);
      const startRow = steps.locator('pre', { hasText: START }).first().locator('xpath=..');
      const got = await copied(startRow.locator('button').first());
      record(got.trim() === START, `${os}: its Copy copies the start command`);
      const saved = os === 'windows' ? '$HOME\\.claude\\channels\\orknux\\.env' : '~/.claude/channels/orknux/.env';
      record(((await steps.innerText()) ?? '').includes(saved), `${os}: where the paired server is kept (${saved})`);
    }

    // The short way: one line for Claude Code, naming this server's guide and a fresh pairing link.
    const byClaude = setup.locator('[data-testid="claude-setup-by-claude"]');
    record((await byClaude.count()) === 1, 'the setup offers to let Claude Code do it');
    if ((await byClaude.count()) === 1) {
      await byClaude.locator('[data-testid="client-pairing-start"]').click();
      const line = byClaude.locator('[data-testid="client-pairing-link"]');
      const said = await line.waitFor({ timeout: 10_000 }).then(() => line.innerText(), () => '');
      record(/^Set up Orknux for me: follow https?:\/\/\S+\/clients\/claude\/setup\.md and pair with https?:\/\/\S+\/pair\/[A-Z0-9]{3}-[A-Z0-9]{3}$/i.test(said.trim()), `the line names the guide and a pairing link (${said.trim()})`);
      const guide = await page.request.get(`${BASE}/clients/claude/setup.md`);
      const text = await guide.text();
      record(guide.ok() && text.startsWith('# Set up Orknux in Claude Code') && !text.includes('{{'), `the guide it names is served, filled in (${guide.status()})`);
    }
  }
} finally {
  await graphql('mutation($id: ID!) { deleteChat(id: $id) }', { id: CHAT }).catch(() => undefined);
}

await finish(browser);
