/**
 * Quick actions finds a model provider, by its name and by what kind it is.
 *
 * Typing "anthr" offered the Models page and the two models reached through
 * Anthropic, and not Anthropic itself: the box fetched the workspace's models
 * but never its providers, so the one thing on the Models page with a page of
 * its own could not be gone to by name.
 *
 * The provider is this check's own - a llama.cpp one at a `.invalid` address
 * that can never answer - and it is removed again. What is measured is that
 * its name finds it, that its type does ("llama.cpp", which is all somebody
 * who does not remember what they called it knows), that the row says
 * "Provider · llama.cpp" and carries the vendor's mark, and that Enter lands on
 * the provider's own page.
 */
import { BASE, WORKSPACE, open, record, finish } from './suite/harness.mjs';

const PREFIX = 'zzPaletteProvider';
const stamp = Date.now();
const NAME = `${PREFIX}${stamp}`;
const BOX = 'input[aria-label="Quick actions"]';
let channelId = null;

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 1000 } });

async function sweep() {
  const found = await graphql('query ($w: ID!) { modelProviders(workspaceId: $w) { id name } }', { w: WORKSPACE });
  for (const old of found.modelProviders.filter((one) => one.name.startsWith(PREFIX))) {
    await graphql('mutation($id: ID!) { removeModelProvider(id: $id) }', { id: old.id }).catch(() => undefined);
  }
}

/** The rows offered for [typed], as label, where, and whether a provider mark is drawn. */
async function offeredFor(typed) {
  await page.fill(BOX, '');
  await page.click(BOX);
  await page.fill(BOX, typed);
  await page.waitForSelector('ul[role="listbox"]', { timeout: 10_000 }).catch(() => {});
  // The palette matches on what it already fetched, so the row is drawn at once or not at all - but the names arrive once, on first open.
  await page
    .waitForFunction(
      (name) => [...document.querySelectorAll('ul[role="listbox"] [role="option"]')].some((row) => row.textContent?.includes(name)),
      NAME,
      { timeout: 10_000 },
    )
    .catch(() => {});
  return page.$$eval('ul[role="listbox"] [role="option"]', (rows) =>
    rows.map((row) => {
      const spans = [...row.children].filter((one) => one.tagName === 'SPAN');
      return {
        label: spans[1]?.textContent?.trim() ?? '',
        where: spans[2]?.textContent?.trim() ?? '',
        logo: row.querySelector('[data-provider-logo]')?.getAttribute('data-provider-logo') ?? null,
      };
    }),
  );
}

try {
  await sweep();
  const provider = (
    await graphql('mutation ($input: CreateModelProviderInput!) { createModelProvider(input: $input) { id } }', {
      input: { workspaceId: WORKSPACE, name: NAME, type: 'LLAMA_CPP', endpoint: 'http://palette-provider.invalid' },
    })
  ).createModelProvider;

  await page.goto(`${BASE}/workspace/${WORKSPACE}`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector(BOX, { timeout: 20_000 });

  /* ---- by name ---- */
  // A channel, made before the palette first opens - it reads its names once.
  const channel = (
    await graphql('mutation ($input: CreateGroupChatInput!) { createGroupChat(input: $input) { id } }', {
      input: { workspaceId: WORKSPACE, title: `${PREFIX}Channel${stamp}` },
    })
  ).createGroupChat;
  channelId = channel.id;
  const byName = await offeredFor(NAME);
  const row = byName.find((one) => one.label === NAME);
  record(row !== undefined, `typing its name finds the provider (${JSON.stringify(byName.map((one) => one.label))})`);
  record(row?.where === 'Provider · llama.cpp', `the row says what it is: "${row?.where}"`);
  record(row?.logo === 'LLAMA_CPP', `and carries the provider's mark (${row?.logo})`);

  /* ---- by type ---- */
  const byType = await offeredFor('llama.cpp');
  record(
    byType.some((one) => one.label === NAME),
    `typing its type, llama.cpp, finds it too (${JSON.stringify(byType.map((one) => `${one.label} / ${one.where}`))})`,
  );
  const byRawType = await offeredFor('llama_cpp');
  record(byRawType.some((one) => one.label === NAME), 'and so does the type as the API spells it, llama_cpp');

  /* ---- Enter opens it ---- */
  // Channels are found too, and open in Chat.
  const byChannel = await offeredFor(`${PREFIX}Channel${stamp}`);
  const channelRow = byChannel.find((one) => one.label === `${PREFIX}Channel${stamp}`);
  record(channelRow !== undefined, `typing a channel's title finds it (${JSON.stringify(byChannel.map((one) => one.label))})`);

  const again = await offeredFor(NAME);
  const index = again.findIndex((one) => one.label === NAME);
  for (let step = 0; step < index; step += 1) await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  const landed = await page
    .waitForURL((url) => url.pathname === `/workspace/${WORKSPACE}/models/providers/${provider.id}`, { timeout: 10_000 })
    .then(() => true)
    .catch(() => false);
  record(landed, `Enter opens the provider's page (${new URL(page.url()).pathname})`);


  // And it opens in Chat.
  const byChannelAgain = await offeredFor(`${PREFIX}Channel${stamp}`);
  if (byChannelAgain.some((one) => one.label === `${PREFIX}Channel${stamp}`)) {
    const at = byChannelAgain.findIndex((one) => one.label === `${PREFIX}Channel${stamp}`);
    for (let step = 0; step < at; step += 1) await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await page.waitForURL(/\/chat\/group\//, { timeout: 10_000 }).catch(() => undefined);
    record(new URL(page.url()).pathname === `/chat/group/${channelId}`, `Enter opens the channel (${new URL(page.url()).pathname})`);
  }
} finally {
  if (channelId !== null) await graphql('mutation($id: ID!) { deleteGroupChat(id: $id) }', { id: channelId }).catch(() => undefined);
  await sweep().catch(() => undefined);
}

await finish(browser);
