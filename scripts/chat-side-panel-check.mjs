/**
 * The panel on the right of a chat: subagents and boxes.
 *
 * Nothing in this chat can ask an agent or open a box - there is no door that
 * makes either without a model doing it - so what the server answers for the
 * panel is stood in for, by a route on the ChatSidePanel and ChatSubagentSteps
 * queries, and changed between reads where the check needs it to.
 *
 * First the empty chat: with no subagent and no box nothing is drawn at all -
 * no panel, no rail, no header toggle, and the log keeps its whole width. A
 * column of two "None yet" beside every chat was what was reported.
 *
 * Then with something in it. It takes its room from the log - the empty
 * right-hand side of a wide window - and never from the title bar or the
 * composer: the composer's width is read with the panel open and collapsed and
 * must be the same number, while the log is narrower by the panel's width. Its
 * left edge drags it wider and the width is kept. The collapse button on its
 * first heading folds it to a rail that counts what is behind it, a reload
 * keeps it collapsed, the rail opens it and a reload keeps that.
 *
 * Then a working subagent, whose answers change between reads: its doing line
 * and an opened row's steps must follow without a reload - the panel used to
 * read on a timer only while the chat's own turn ran, so an asked agent that
 * went on working showed its line and steps frozen. Once it is done the timer
 * stops, and while the tab is hidden it does not read.
 *
 * The model is on a `.invalid` host and is never called: nothing is sent into
 * the chat. Its own provider, model, agent and chat, swept after.
 */
import { BASE, USER, WORKSPACE, open, record, finish } from './suite/harness.mjs';

const stamp = Date.now();
const PREFIX = 'zzSidePanel';

const { browser, page, graphql } = await open({ viewport: { width: 1600, height: 1000 } });

const sweep = async () => {
  const held = await graphql(
    `query($w: ID!) {
       workspaceAgents(workspaceId: $w, size: 200) { content { id name } }
       modelProviders(workspaceId: $w) { id name }
       chatSessions(workspaceId: $w) { id title }
     }`,
    { w: WORKSPACE },
  );
  for (const old of held.chatSessions.filter((one) => (one.title ?? '').startsWith(PREFIX))) {
    await graphql(`mutation($id: ID!) { deleteChat(id: $id) }`, { id: old.id }).catch(() => undefined);
  }
  for (const old of held.workspaceAgents.content.filter((one) => one.name.startsWith(PREFIX))) {
    await graphql(`mutation($id: ID!) { deleteAgent(id: $id) }`, { id: old.id }).catch(() => undefined);
  }
  for (const old of held.modelProviders.filter((one) => one.name.startsWith(PREFIX))) {
    await graphql(`mutation($id: ID!) { removeModelProvider(id: $id) }`, { id: old.id }).catch(() => undefined);
  }
};
await sweep();

const provider = (await graphql(`mutation($input: CreateModelProviderInput!) { createModelProvider(input: $input) { id } }`, {
  input: { workspaceId: WORKSPACE, name: `${PREFIX} Provider ${stamp}`, endpoint: 'http://side-panel.example.invalid:8000/v1', secret: 'sk-test' },
})).createModelProvider;
const model = (await graphql(`mutation($input: CreateModelInput!) { createModel(input: $input) { id name } }`, {
  input: { providerId: provider.id, name: `${PREFIX}Model${stamp}`, modelId: 'stub', kind: 'CHAT' },
})).createModel;
const agent = (await graphql(`mutation($input: CreateAgentInput!) { createAgent(input: $input) { id name } }`, {
  input: { workspaceId: WORKSPACE, name: `${PREFIX} Agent ${stamp}`, type: 'LLM' },
})).createAgent;
await graphql(`mutation($id: ID!, $input: UpdateAgentInput!) { updateAgent(id: $id, input: $input) { id } }`, {
  id: agent.id,
  input: { name: agent.name, modelId: model.id },
});
const CHAT = (await graphql('mutation($input: StartChatInput!) { startChat(input: $input) { id } }', {
  input: { workspaceId: WORKSPACE, title: `${PREFIX} ${stamp}` },
})).startChat.id;
await graphql('mutation($id: ID!, $agent: ID!) { chooseChatAgent(id: $id, agentId: $agent) { id } }', { id: CHAT, agent: agent.id });

const panel = page.locator('[data-chat-side-panel="open"]');
const rail = page.locator('[data-chat-side-panel="collapsed"]');
const anyPanel = page.locator('[data-chat-side-panel]');
const headerToggle = page.locator('[data-chat-side-toggle="header"]');
const railToggle = page.locator('[data-chat-side-toggle="rail"]');
const collapse = page.locator('[data-chat-side-toggle="collapse"]');
const composer = page.locator('form:has(#chat-composer)').first();
const log = page.locator('[class*="logRow"] > [class*="log"]').first();

const width = async (locator) => (await locator.boundingBox())?.width ?? -1;
const settle = () => page.waitForTimeout(500);
const chatOpen = async () => {
  await page.goto(`${BASE}/chat/${CHAT}`, { waitUntil: 'domcontentloaded' });
  await page.locator('#chat-composer').waitFor({ state: 'visible', timeout: 20_000 });
  await page.waitForTimeout(1200);
};

/* ---- what the server is made to answer, changed as the check goes ---- */
const LONG = `mvn -q -pl app -am test -Dtest=${'VeryLongTestClassName'.repeat(8)} -Dsurefire.failIfNoSpecifiedTests=false`;
const subagentOf = (sessionId, status, doing, doingKind, providerType = null) => ({
  sessionId, title: `task ${sessionId}`, agentName: `Builder ${sessionId}`, modelName: 'stub', providerName: null, providerType, icon: null,
  status, doing, doingKind, depth: 1, startedAt: '2026-12-19T10:00:00Z', lastActivityAt: '2026-12-19T10:01:00Z',
  inputTokens: 1200, outputTokens: 300, url: `/workspace/${WORKSPACE}/sessions/${sessionId}`,
});
const boxOf = (id) => ({
  id, name: `box-${id}`, label: null, url: `/workspace/${WORKSPACE}/boxes/${id}`,
  sessions: [{ id: `${id}1`, status: 'ACTIVE', active: true, openedAt: '2026-12-19T10:00:00Z', lastUsedAt: null, openedBy: 'Builder', lastCommand: 'ls -la', lastCommandAt: null, commandRunning: false, url: `/workspace/${WORKSPACE}/boxes/${id}` }],
});
const stepOf = (kind, title, summary, second, running = false) => ({ kind, title, summary, at: `2026-12-19T10:00:${String(second).padStart(2, '0')}Z`, running });

let answer = { subagents: [], boxes: [] };
let steps = [];
let panelReads = 0;
let stepsAsked = 0;
const stub = async (route) => {
  const body = route.request().postData() ?? '';
  if (body.includes('query ChatSidePanel')) {
    panelReads += 1;
    return route.fulfill({ json: { data: { chatSidePanel: answer } } });
  }
  if (body.includes('query ChatSubagentSteps')) {
    stepsAsked += 1;
    return route.fulfill({ json: { data: { chatSubagentSteps: steps } } });
  }
  return route.fallback();
};
await page.route('**/graphql', stub);

try {
  // A choice an earlier run left would decide what is drawn first; this check starts from none.
  await page.goto(`${BASE}/chat/${CHAT}`, { waitUntil: 'domcontentloaded' });
  await page.evaluate((user) => {
    try {
      window.localStorage.removeItem(`orknux.chatSidePanel.${user}`);
      window.localStorage.removeItem('orknux.chatSidePanel.width');
    } catch {
      // Nothing kept is the state wanted.
    }
  }, USER);

  /* ---- nothing to show: nothing drawn ---- */
  await chatOpen();
  const logEmpty = await width(log);
  record(panelReads >= 1, `the panel's query was asked even with nothing to show (${panelReads} reads)`);
  record((await anyPanel.count()) === 0, 'with no subagent and no box neither the panel nor its rail is drawn');
  record((await headerToggle.count()) === 0, "and the header's panel toggle is not drawn either");
  record((await page.getByText('None yet', { exact: true }).count()) === 0, 'no "None yet" anywhere');

  /* ---- something to show: open by default on a wide window ---- */
  answer = { subagents: [subagentOf('900', 'DONE', 'All tests pass.', 'ANSWER', 'ANTHROPIC')], boxes: [boxOf('77')] };
  await chatOpen();
  record((await panel.count()) === 1, 'with a subagent and a box, at 1600px the panel is open without being asked');

  /* ---- an asked agent is drawn as its model's provider: Anthropic's mark, not the chip ---- */
  {
    const face = page.locator('[data-chat-subagent-row="900"] [data-testid="chat-subagent-avatar"]');
    const drawn = await face.locator('[data-provider-logo="ANTHROPIC"] svg path').count();
    const box = await face.boundingBox();
    record(
      drawn > 0 && box !== null && Math.abs(box.width - 24) <= 1 && Math.abs(box.height - 24) <= 1,
      `the subagent on an Anthropic model draws Anthropic's mark as its 24px face (${drawn} paths, ${Math.round(box?.width ?? -1)}x${Math.round(box?.height ?? -1)})`,
    );
  }
  record((await headerToggle.count()) === 1, "and the header's toggle is drawn");
  const label = await collapse.getAttribute('aria-label').catch(() => null);
  const title = await collapse.getAttribute('title').catch(() => null);
  const collapseBox = await collapse.boundingBox();
  record(
    label === 'Collapse the panel' && title === 'Collapse the panel' && collapseBox !== null && collapseBox.width >= 20 && collapseBox.height >= 20,
    `its heading carries a collapse button you can see ("${label}", ${Math.round(collapseBox?.width ?? -1)}x${Math.round(collapseBox?.height ?? -1)})`,
  );

  /* ---- it takes room from the log, never from the composer ---- */
  const panelBox = await panel.boundingBox();
  const composerOpen = await width(composer);
  const logOpen = await width(log);
  record(panelBox !== null && Math.abs(panelBox.width - 300) <= 2, `the panel is about 300px wide (${Math.round(panelBox?.width ?? -1)})`);
  record(logEmpty - logOpen >= 250, `what it takes comes off the log, which had it all while there was nothing (${Math.round(logEmpty)} then, ${Math.round(logOpen)} now)`);

  /* ---- its left edge drags it wider, within bounds, and the width is kept ---- */
  {
    const edge = page.locator('[data-chat-side-resizer]');
    const at = await edge.boundingBox();
    if (at === null) {
      record(false, 'the panel has an edge to drag');
    } else {
      await page.mouse.move(at.x + at.width / 2, at.y + 200);
      await page.mouse.down();
      await page.mouse.move(at.x + at.width / 2 - 120, at.y + 200, { steps: 6 });
      await page.mouse.up();
      const dragged = await width(panel);
      record(Math.abs(dragged - 420) <= 4, `dragging its left edge 120px out makes it about 420px wide (${Math.round(dragged)})`);
      await page.mouse.move(at.x - 120 + at.width / 2, at.y + 200);
      await page.mouse.down();
      await page.mouse.move(at.x - 900, at.y + 200, { steps: 6 });
      await page.mouse.up();
      record(Math.round(await width(panel)) <= 640, `and never past 640px (${Math.round(await width(panel))})`);
      await page.reload({ waitUntil: 'domcontentloaded' });
      await panel.waitFor({ state: 'visible', timeout: 20_000 });
      record(Math.abs((await width(panel)) - 640) <= 4, `the width is kept after a reload (${Math.round(await width(panel))})`);
      await page.locator('[data-chat-side-resizer]').dblclick();
      record(Math.abs((await width(panel)) - 300) <= 2, `a double click puts it back to 300px (${Math.round(await width(panel))})`);
    }
  }

  /* ---- the collapse button folds it to a rail that counts what is behind it ---- */
  await collapse.click();
  await settle();
  record((await panel.count()) === 0 && (await rail.count()) === 1, 'the collapse button folds it to a rail');
  const railLabel = await railToggle.getAttribute('aria-label').catch(() => null);
  record(railLabel === 'Show the panel', `the rail's button says what it does ("${railLabel}")`);
  const counted = [
    (await page.locator('[data-chat-side-rail-count="subagents"]').innerText().catch(() => '')).trim(),
    (await page.locator('[data-chat-side-rail-count="boxes"]').innerText().catch(() => '')).trim(),
  ];
  record(counted[0] === '1' && counted[1] === '1', `and counts a subagent and a box (${JSON.stringify(counted)})`);
  const railWidth = await width(rail);
  record(railWidth > 0 && railWidth <= 40, `the rail is slim (${Math.round(railWidth)}px)`);
  const composerClosed = await width(composer);
  record(
    composerOpen > 0 && Math.abs(composerOpen - composerClosed) <= 1,
    `the composer is as wide with the panel open as collapsed (${Math.round(composerOpen)} and ${Math.round(composerClosed)})`,
  );

  /* ---- the choice is remembered ---- */
  await chatOpen();
  record((await panel.count()) === 0 && (await rail.count()) === 1, 'collapsed, it stays collapsed after a reload');
  await railToggle.click();
  await settle();
  record((await panel.count()) === 1, "the rail's button opens it again");
  await chatOpen();
  record((await panel.count()) === 1, 'opened, it stays open after a reload');
  await headerToggle.click();
  await settle();
  record((await panel.count()) === 0 && (await rail.count()) === 1, "the header's toggle collapses it too");
  await headerToggle.click();
  await settle();
  record((await panel.count()) === 1, 'and opens it again');

  /* ---- a subagent's doing line, and its steps opened out ---- */
  const DOING = `orkbox_exec · ${LONG}`.slice(0, 119) + '…';
  answer = { subagents: [subagentOf('901', 'WORKING', DOING, 'TOOL'), subagentOf('902', 'WAITING', null, null)], boxes: [] };
  steps = [
    stepOf('THINKING', 'Thinking', 'List the files, then run the tests.', 10),
    stepOf('TOOL', 'orkbox_exec', 'ls -la', 20),
    stepOf('TOOL', 'orkbox_exec', LONG.slice(0, 199) + '…', 30, true),
  ];
  stepsAsked = 0;
  await chatOpen();
  {
    const doing = page.locator('[data-chat-subagent-row="901"] [data-chat-subagent-doing="TOOL"]');
    await doing.waitFor({ state: 'visible', timeout: 10_000 }).catch(() => undefined);
    const drawn = await doing.evaluate((node) => {
      const style = getComputedStyle(node);
      const argument = node.querySelector('[class*="doingArgument"]');
      return {
        text: node.textContent ?? '',
        height: node.getBoundingClientRect().height,
        lineHeight: parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.5,
        cut: node.scrollWidth > node.clientWidth,
        ellipsis: style.textOverflow,
        mono: argument === null ? '' : getComputedStyle(argument).fontFamily,
      };
    }).catch(() => null);
    record(drawn !== null && drawn.text.startsWith('orkbox_exec · mvn -q'), `the working agent's row says what it is doing ("${drawn?.text.slice(0, 40)}…")`);
    record(
      drawn !== null && drawn.height <= drawn.lineHeight * 1.5,
      `in one line (${Math.round(drawn?.height ?? -1)}px high, a line is ${Math.round(drawn?.lineHeight ?? -1)}px)`,
    );
    record(drawn !== null && drawn.cut && drawn.ellipsis === 'ellipsis', 'cut with an ellipsis where it is longer than the panel');
    record(drawn !== null && /mono/i.test(drawn.mono), `its argument in the code face (${drawn?.mono})`);
    const waiting = (await page.locator('[data-chat-subagent-row="902"] [data-chat-subagent-doing="WAITING"]').innerText().catch(() => '')).trim();
    record(waiting === 'Waiting for a slot', `the waiting one says so ("${waiting}")`);
    record(stepsAsked === 0, 'no steps are asked for while no row is opened');

    const row = page.locator('[data-chat-subagent-row="901"]');
    const list = page.locator('[data-chat-subagent-steps="901"]');
    await row.click({ position: { x: 40, y: 10 } });
    await list.waitFor({ state: 'visible', timeout: 10_000 }).catch(() => undefined);
    const listed = await list.locator('[data-chat-subagent-step]').count();
    record(listed === 3, `clicking the row opens out its steps (${listed} drawn)`);
    record((await row.getAttribute('aria-expanded')) === 'true' && stepsAsked >= 1, "and says it is open, having asked for that row's steps");
    record(
      (await list.locator('[data-chat-subagent-step][data-running="true"]').count()) === 1
        && (await list.locator('[data-running="true"] [class*="pulse"]').count()) === 1,
      'the step still going has its pulsing dot, and only that one',
    );
    record((await page.locator('[data-chat-subagent-steps="902"]').count()) === 0, 'the other row stays closed');

    /* ---- it keeps up while the agent works, with no reload and no turn running ---- */
    await page.evaluate(() => {
      window.__sidePanelSameLoad = true;
    });
    answer = { subagents: [subagentOf('901', 'WORKING', 'orkbox_exec · npm run build', 'TOOL'), subagentOf('902', 'WORKING', 'Reading the logs', 'ANSWER')], boxes: [] };
    steps = [
      stepOf('TOOL', 'orkbox_exec', 'ls -la', 20),
      stepOf('TOOL', 'orkbox_exec', LONG.slice(0, 199) + '…', 30),
      stepOf('THINKING', 'Thinking', 'The tests pass; build it.', 40),
      stepOf('TOOL', 'orkbox_exec', 'npm run build', 50, true),
    ];
    const followed = await page
      .waitForFunction(
        () => (document.querySelector('[data-chat-subagent-row="901"] [data-chat-subagent-doing]')?.textContent ?? '').includes('npm run build'),
        undefined,
        { timeout: 8000 },
      )
      .then(() => true)
      .catch(() => false);
    record(followed, 'the doing line follows the working agent without a reload');
    await page
      .waitForFunction(() => document.querySelectorAll('[data-chat-subagent-steps="901"] [data-chat-subagent-step]').length === 4, undefined, { timeout: 8000 })
      .catch(() => undefined);
    const lastStep = (await list.locator('[data-chat-subagent-step]').last().innerText().catch(() => '')).trim();
    record(
      (await list.locator('[data-chat-subagent-step]').count()) === 4 && lastStep.includes('npm run build'),
      `and so do the opened row's steps, newest last ("${lastStep.replace(/\s+/g, ' ').slice(0, 40)}")`,
    );
    const atEnd = await list.evaluate((node) => node.scrollHeight - node.scrollTop - node.clientHeight <= 4).catch(() => false);
    record(atEnd, 'the newest step is in view');
    record(await page.evaluate(() => window.__sidePanelSameLoad === true), 'on the same page load');
    record((await row.getAttribute('aria-expanded')) === 'true', 'with the row still opened out');

    /* ---- hidden, it does not read ---- */
    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    const hiddenFrom = panelReads;
    await page.waitForTimeout(6000);
    record(panelReads - hiddenFrom === 0, `while the tab is hidden it does not read (${panelReads - hiddenFrom} reads in 6s)`);
    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await page.waitForTimeout(500);
    record(panelReads - hiddenFrom >= 1, 'and reads at once when it is shown again');

    /* ---- done, it stops ---- */
    answer = { subagents: [subagentOf('901', 'DONE', 'Built.', 'ANSWER'), subagentOf('902', 'DONE', 'Nothing in the logs.', 'ANSWER')], boxes: [] };
    await page.waitForTimeout(3500);
    const doneFrom = panelReads;
    await page.waitForTimeout(7000);
    record(panelReads - doneFrom === 0, `once every agent is done the timer stops (${panelReads - doneFrom} reads in 7s)`);

    await row.click({ position: { x: 40, y: 10 } });
    await settle();
    record((await list.count()) === 0 && (await row.getAttribute('aria-expanded')) === 'false', 'clicking the row again closes it');
  }

  /* ---- below 1200px it is not drawn until asked ---- */
  await page.evaluate((user) => {
    try {
      window.localStorage.removeItem(`orknux.chatSidePanel.${user}`);
    } catch {
      // As above.
    }
  }, USER);
  await page.setViewportSize({ width: 1100, height: 1000 });
  await chatOpen();
  record((await panel.count()) === 0 && (await rail.count()) === 0, 'at 1100px neither the panel nor its rail is drawn');
  await headerToggle.click();
  await settle();
  record((await panel.count()) === 1, "and the header's toggle opens it there on request");
  await collapse.click();
  await settle();
  record((await panel.count()) === 0, 'and its collapse button closes it again');
} finally {
  await page.unroute('**/graphql', stub).catch(() => undefined);
  await sweep();
}

await finish(browser);
