/**
 * A channel's composer offers what a one-to-one chat's does, one menu at a time.
 *
 * - `/` at the start of the box opens the server's commands - /workflow,
 *   /issue, /runs, /schedules - and not /goal, which is a one-to-one chat's
 *   own. The arrows move the highlight, Tab fills the box; a command typed in
 *   full runs on Enter, and its answer is drawn for the sender alone, with
 *   nothing said in the channel.
 * - A word starting with the workspace's command marker opens the skills -
 *   only once an agent is in the channel, since an agent is what reads the
 *   command - and Tab writes the skill's command in.
 * - `@` opens the names as before. The three never show together, the open
 *   one takes the arrows, Enter, Tab and Escape, and Escape closes it without
 *   clearing what was typed.
 * - Where the workspace has a Completion model, a pause draws a grey
 *   suggestion after the caret and Tab takes it; without one it is skipped,
 *   since what a model suggests cannot be known here.
 *
 * - An agent in it is drawn in the header's faces as its model's provider:
 *   the provider here is an Anthropic one, so Anthropic's mark, not the chip.
 *
 * Makes its own channel, its own model provider (at a `.invalid` address,
 * which nothing here ever calls) and its own agent, and posts into nothing
 * else: the one command run is /runs, which only reads.
 */
import { BASE, WORKSPACE, open, record, finish, shot } from './suite/harness.mjs';

const PREFIX = 'zzComposer';
const stamp = Date.now();

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 900 } });

/* ----------------------------------------------------------- the fixture */

async function sweep() {
  const found = await graphql(
    `query ($w: ID!) {
       modelProviders(workspaceId: $w) { id name }
       workspaceAgents(workspaceId: $w, page: 0, size: 200) { content { id name } }
       groupChats(workspaceId: $w) { id title }
     }`,
    { w: WORKSPACE },
  );
  for (const old of found.groupChats.filter((one) => one.title.startsWith(PREFIX))) {
    await graphql('mutation ($id: ID!) { deleteGroupChat(id: $id) }', { id: old.id }).catch(() => undefined);
  }
  for (const old of found.workspaceAgents.content.filter((one) => one.name.startsWith(PREFIX))) {
    await graphql('mutation ($id: ID!) { deleteAgent(id: $id) }', { id: old.id }).catch(() => undefined);
  }
  for (const old of found.modelProviders.filter((one) => one.name.startsWith(PREFIX))) {
    await graphql('mutation ($id: ID!) { removeModelProvider(id: $id) }', { id: old.id }).catch(() => undefined);
  }
}

async function until(what, ms) {
  const stop = Date.now() + ms;
  while (Date.now() < stop) {
    if (await what().catch(() => false)) return true;
    await page.waitForTimeout(150);
  }
  return false;
}

const INPUT = '[data-testid="group-chat-input"]';

/** Which of the three menus are drawn now, and the options of each, highlighted one marked. */
const menus = () =>
  page.evaluate(() => {
    const read = (id) => {
      const menu = document.querySelector(`[data-testid="${id}"]`);
      if (!menu) return null;
      return [...menu.querySelectorAll('[role="option"]')].map((one) => ({
        text: one.innerText.replace(/\s+/g, ' ').trim(),
        on: one.getAttribute('aria-selected') === 'true',
      }));
    };
    return { commands: read('group-chat-commands'), skills: read('group-chat-skills'), mentions: read('group-chat-mentions') };
  });

const drawnMenus = (now) => ['commands', 'skills', 'mentions'].filter((one) => now[one] !== null);
const draft = () => page.inputValue(INPUT);

/** Types [text] into an emptied box, a key at a time, as a person does. */
async function typeFresh(text) {
  await page.fill(INPUT, '');
  await page.focus(INPUT);
  await page.keyboard.type(text, { delay: 20 });
  await page.waitForTimeout(250);
}

await sweep();
try {
  const workspace = (
    await graphql('query ($w: ID!) { workspace(id: $w) { commandMarker commandMarkerDefault completionAvailable completionPauseMillis } }', { w: WORKSPACE })
  ).workspace;
  const marker = workspace.commandMarker ?? workspace.commandMarkerDefault;
  const group = (
    await graphql('mutation ($input: CreateGroupChatInput!) { createGroupChat(input: $input) { id } }', {
      input: { workspaceId: WORKSPACE, title: `${PREFIX} ${stamp}` },
    })
  ).createGroupChat;

  await page.goto(`${BASE}/chat/group/${group.id}`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector(INPUT, { state: 'visible', timeout: 25_000 });
  await page.waitForTimeout(1200);

  /* ---------------------------------------------------------- slash menu */

  await typeFresh('/');
  let now = await menus();
  const names = (now.commands ?? []).map((one) => one.text.split(' ')[0]);
  record(
    ['/workflow', '/issue', '/runs', '/schedules'].every((one) => names.includes(one)) && !names.includes('/goal'),
    `a slash at the start offers the server's commands, and not /goal (${names.join(', ')})`,
  );
  record(JSON.stringify(drawnMenus(now)) === JSON.stringify(['commands']), `and only that menu is drawn (${drawnMenus(now).join(', ')})`);
  const first = now.commands?.findIndex((one) => one.on);
  await page.keyboard.press('ArrowDown');
  now = await menus();
  const moved = now.commands?.findIndex((one) => one.on);
  record(first === 0 && moved === 1, `the arrows move the highlight in the open menu (${first} -> ${moved})`);
  await page.keyboard.press('Tab');
  record((await draft()) === `${names[1]}${names[1] === '/runs' || names[1] === '/schedules' ? '' : ' '}`, `Tab fills the box with the highlighted command ("${await draft()}")`);

  await typeFresh('/ru');
  await page.keyboard.press('Escape');
  now = await menus();
  record(drawnMenus(now).length === 0 && (await draft()) === '/ru', `Escape puts the menu away and keeps what was typed ("${await draft()}")`);

  const before = await page.locator('[data-testid="group-chat-message"]').count();
  await typeFresh('/runs');
  await page.keyboard.press('Enter');
  const answered = await until(async () => (await page.locator('[data-testid="group-chat-command-answer"]').count()) === 1, 15_000);
  record(answered, '/runs typed in full runs on Enter, and its answer is drawn in the channel');
  const said = await page.locator('[data-testid="group-chat-command-answer"]').innerText().catch(() => '');
  record(/Only you can see this|Widzisz to tylko ty/.test(said), `for the sender alone, and said so ("${said.split('\n')[0]}")`);
  record(
    (await page.locator('[data-testid="group-chat-message"]').count()) === before &&
      (await graphql('query ($id: ID!) { groupChatMessages(id: $id) { index } }', { id: group.id })).groupChatMessages.length === 0,
    'nothing was said in the channel',
  );

  /* ---------------------------------------------------------- skill menu */

  await typeFresh(`see ${marker}`);
  now = await menus();
  record(now.skills === null, `with no agent in the channel, ${marker} offers no skills: nobody would read the command`);

  const provider = (
    await graphql('mutation ($input: CreateModelProviderInput!) { createModelProvider(input: $input) { id } }', {
      input: { workspaceId: WORKSPACE, name: `${PREFIX}Provider${stamp}`, type: 'ANTHROPIC', endpoint: 'https://zz-composer.invalid', secret: 'sk-scratch' },
    })
  ).createModelProvider;
  const model = (
    await graphql('mutation ($input: CreateModelInput!) { createModel(input: $input) { id } }', {
      input: { providerId: provider.id, name: `${PREFIX}Model${stamp}`, modelId: 'stub', kind: 'CHAT' },
    })
  ).createModel;
  const agent = (await graphql('mutation ($m: ID!) { createAgentForModel(modelId: $m) { id } }', { m: model.id })).createAgentForModel;
  await graphql('mutation ($id: ID!, $input: UpdateAgentInput!) { updateAgent(id: $id, input: $input) { id } }', {
    id: agent.id,
    input: { name: `${PREFIX}Agent${stamp}`, modelId: model.id },
  });
  await graphql('mutation ($id: ID!, $a: ID!) { addGroupChatAgent(id: $id, agentId: $a, replies: MENTIONED) { id } }', { id: group.id, a: agent.id });
  // The page reads the workspace's agents once; read again, it knows this one's skills.
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector(INPUT, { state: 'visible', timeout: 25_000 });
  await page.waitForTimeout(1500);

  // Its face in the header is its provider's mark: an Anthropic model, so Anthropic's, drawn and not a chip.
  const faces = await page.evaluate(() =>
    [...document.querySelectorAll('[data-testid="group-chat-faces"] [data-agent-avatar]')].map((one) => ({
      kind: one.getAttribute('data-agent-avatar'),
      anthropic: one.querySelector('[data-provider-logo="ANTHROPIC"] svg path') !== null,
      size: Math.round(one.getBoundingClientRect().width),
    })),
  );
  record(
    faces.length === 1 && faces[0].kind === 'provider' && faces[0].anthropic && faces[0].size >= 24,
    `the agent's face in the header is Anthropic's mark (${JSON.stringify(faces)})`,
  );

  await typeFresh(`see ${marker}`);
  now = await menus();
  const skill = now.skills?.[0]?.text.split(' ')[0] ?? null;
  record(skill !== null && skill.startsWith(marker), `with an agent in it, a word starting with ${marker} offers the skills it reaches (${(now.skills ?? []).length}, first ${skill})`);
  record(JSON.stringify(drawnMenus(now)) === JSON.stringify(['skills']), `and only that menu is drawn (${drawnMenus(now).join(', ')})`);
  await page.keyboard.press('Tab');
  record((await draft()) === `see ${skill} `, `Tab writes the skill's command in ("${await draft()}")`);
  await page.screenshot({ path: shot('group-chat-composer-skills.png') });

  await typeFresh(`see ${marker}`);
  await page.keyboard.press('Escape');
  record((await menus()).skills === null && (await draft()) === `see ${marker}`, 'Escape puts the skills away and keeps the word');

  /* ------------------------------------------------------------ @ menu */

  await typeFresh('@');
  now = await menus();
  record(JSON.stringify(drawnMenus(now)) === JSON.stringify(['mentions']), `@ opens the names, and only them (${drawnMenus(now).join(', ')})`);
  // @all and @online (#46) are offered before the members; the agent is the third.
  const groups = await page.locator('[data-testid="group-chat-mention"]').evaluateAll((all) => all.slice(0, 2).map((one) => one.getAttribute('data-group')));
  record(groups.join() === 'all,online', `@ offers @all and @online before the names (${groups.join()})`);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  const agentName = `${PREFIX}Agent${stamp}`;
  record((await draft()).startsWith(`@${agentName}`), `Enter takes the highlighted name, not the message ("${await draft()}")`);
  record((await page.locator('[data-testid="group-chat-message"]').count()) === before, 'and nothing was sent');

  // The name taken in is tinted in the box as it is typed, as a command is in a chat, and nothing else is.
  await page.keyboard.type('what do you think');
  await page.waitForTimeout(300);
  const tinted = await page.evaluate(() => {
    const marks = [...document.querySelectorAll('[data-composer-mention]')];
    const box = document.querySelector('textarea');
    const one = marks[0]?.getBoundingClientRect();
    const area = box?.getBoundingClientRect();
    return {
      count: marks.length,
      text: marks.map((mark) => mark.textContent),
      background: marks[0] ? getComputedStyle(marks[0]).backgroundColor : null,
      inside: one && area ? one.left >= area.left - 1 && one.top >= area.top - 1 && one.bottom <= area.bottom + 1 : false,
    };
  });
  record(
    tinted.count === 1 && tinted.text[0] === `@${agentName}` && tinted.background !== null && !/rgba\(0, 0, 0, 0\)|transparent/.test(tinted.background) && tinted.inside,
    `the mention in the box is tinted where the box draws it, and only the mention (${JSON.stringify(tinted)})`,
  );

  /* -------------------------------------------------------- completion */

  if (!workspace.completionAvailable) {
    console.log('SKIP: sentence completion - this workspace has no Completion model, so nothing is ever suggested');
  } else {
    await typeFresh('Could we');
    const shown = await until(async () => (await page.locator('[data-testid="group-chat-suggestion"]').count()) === 1, workspace.completionPauseMillis + 20_000);
    if (!shown) {
      console.log('SKIP: sentence completion - the Completion model suggested nothing in time');
    } else {
      const words = await page.locator('[data-testid="group-chat-suggestion"]').innerText();
      await page.keyboard.press('Tab');
      record((await draft()) === `Could we${words}`, `Tab takes the grey suggestion into the box ("${await draft()}")`);
      await typeFresh('/');
      record((await page.locator('[data-testid="group-chat-suggestion"]').count()) === 0, 'and no suggestion is drawn while a menu is open');
    }
  }
} finally {
  /* ------------------------------------------------------------ tidy up */
  await sweep().catch(() => undefined);
  await finish(browser);
}
