/**
 * What an agent is doing, opened from "<Agent> is working…": its newest
 * activity is in view on opening, whichever way the list runs (#122, #63).
 *
 * - Newest first, until the reader says otherwise: the last step is at the
 *   top, a new one lands above it, in view.
 * - A reader scrolled away stays on the line they are reading when one arrives.
 * - The switch turns the order round: the last step is at the bottom, the
 *   panel is there, and follows.
 * - The choice is kept: after a reload the panel opens the way it was left.
 * - Another agent's turn opens on its own newest activity.
 * - The switch and Close stay inside the panel at 1280, 1600 and 390.
 *
 * The turn is replayed at the page's own stream, so neither a model nor its
 * speed decides whether the panel overflows. Makes its own channel.
 */
import { BASE, WORKSPACE, open, record, finish, shot } from './suite/harness.mjs';

const PREFIX = 'zzWorkOrder';
const { browser, page, graphql } = await open({ viewport: { width: 1280, height: 900 } });

async function sweep() {
  const found = await graphql('query ($w: ID!) { groupChats(workspaceId: $w) { id title } }', { w: WORKSPACE });
  for (const old of found.groupChats.filter((one) => one.title.startsWith(PREFIX))) {
    await graphql('mutation ($id: ID!) { deleteGroupChat(id: $id) }', { id: old.id }).catch(() => undefined);
  }
}

async function until(what, ms = 5000) {
  const stop = Date.now() + ms;
  while (Date.now() < stop) {
    if (await what().catch(() => false)) return true;
    await page.waitForTimeout(100);
  }
  return false;
}

const panel = page.locator('[data-testid="group-chat-work"]');
const body = panel.locator('header + div');
const working = page.locator('[data-testid="group-chat-working-agent"]');
const order = page.locator('[data-testid="group-chat-work-order"]');

/** Where the line reading exactly [text] is: whether all of it is inside the panel's list, its top, and its place among the steps. */
const step = (text) => body.evaluate((el, wanted) => {
  const lines = [...el.querySelectorAll('p')];
  const at = lines.findIndex((one) => one.textContent === wanted);
  if (at < 0) return null;
  const line = lines[at].getBoundingClientRect();
  const box = el.getBoundingClientRect();
  return { at, of: lines.length, top: Math.round(line.top), seen: line.top >= box.top - 1 && line.bottom <= box.bottom + 1, overflows: el.scrollHeight > el.clientHeight + 100 };
}, text);
const seen = (text) => until(async () => (await step(text))?.seen === true);
const next = (n) => page.evaluate((which) => window.nextStep(which), n);
const scrolled = async (by) => {
  await body.hover({ position: { x: 4, y: 4 } });
  await page.mouse.wheel(0, by);
  await page.waitForTimeout(400);
};
/** A line in the middle of what is shown, and how far it moves when step [n] arrives. */
const movedBy = async (n) => {
  const held = await body.evaluate((el) => {
    const box = el.getBoundingClientRect();
    return [...el.querySelectorAll('p')].find((one) => one.getBoundingClientRect().top > box.top + 40)?.textContent ?? null;
  });
  const before = await step(held);
  await next(n);
  await until(async () => (await step(`Step ${n}`)) !== null);
  await page.waitForTimeout(300);
  return { held, by: Math.abs((await step(held)).top - before.top) };
};

try {
  await sweep();
  const group = (await graphql('mutation ($input: CreateGroupChatInput!) { createGroupChat(input: $input) { id } }', {
    input: { workspaceId: WORKSPACE, title: `${PREFIX} ${Date.now()}`, agents: [] },
  })).createGroupChat;

  await page.addInitScript((id) => {
    const real = window.fetch.bind(window);
    window.fetch = async (input, init) => {
      if (input !== `/api/group-chats/${id}/follow`) return real(input, init);
      const stream = new ReadableStream({
        start(controller) {
          const send = (event, data) => controller.enqueue(new TextEncoder().encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
          const line = (agentId, n) => ({ agentId, n, event: 'said', payload: { text: `Step ${n}` } });
          send('state', {
            working: ['1', '2'].map((agentId) => ({
              agentId, name: `Worker ${agentId}`, sessionId: null,
              frames: Array.from({ length: 60 }, (_, n) => line(agentId, n)),
            })),
          });
          window.nextStep = (n) => send('work', line('1', n));
        },
      });
      return new Response(stream, { headers: { 'Content-Type': 'text/event-stream' } });
    };
  }, group.id);

  const opened = async () => {
    await page.goto(`${BASE}/chat/group/${group.id}`, { waitUntil: 'domcontentloaded' });
    await working.first().click({ timeout: 25_000 });
    await panel.waitFor();
  };

  await opened();
  const first = (await seen('Step 59')) ? await step('Step 59') : await step('Step 59');
  record(first?.seen && first.at === 0 && first.overflows, `a long turn opens on its newest activity, at the top (${JSON.stringify(first)})`);
  await next(60);
  record((await seen('Step 60')) && (await step('Step 60')).at === 0, 'a new step lands at the top, in view');
  await scrolled(500);
  const kept = await movedBy(61);
  record(kept.by <= 2 && !(await step('Step 61')).seen, `a reader scrolled back stays on their line when a step arrives (${JSON.stringify(kept)})`);

  for (const [width, height] of [[1280, 900], [1600, 950], [390, 844]]) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(400);
    const inside = await panel.evaluate((el) => {
      const box = el.getBoundingClientRect();
      const buttons = [...el.querySelectorAll('header button')].map((one) => one.getBoundingClientRect());
      return buttons.length === 2 && buttons[0].right <= buttons[1].left
        && buttons.every((one) => one.left >= box.left && one.right <= box.right && one.top >= box.top && one.right <= window.innerWidth);
    });
    record(inside, `at ${width} the switch and Close are inside the panel, side by side`);
    await page.screenshot({ path: shot(`group-chat-work-order-${width}.png`) });
  }
  await page.setViewportSize({ width: 1280, height: 900 });

  await order.click();
  await seen('Step 61');
  const last = await step('Step 61');
  record(last?.seen && last.at === last.of - 1, `turned round, the newest is at the bottom and in view (${JSON.stringify(last)})`);
  await next(62);
  record(await seen('Step 62'), 'and new steps are followed there');
  await scrolled(-10_000);
  const back = await movedBy(63);
  record(back.by <= 2, `and a reader scrolled back stays there too (${JSON.stringify(back)})`);

  await opened();
  await seen('Step 59');
  const again = await step('Step 59');
  record(again?.seen && again.at === again.of - 1, `after a reload it opens the way it was left (${JSON.stringify(again)})`);
  await scrolled(-10_000);
  await working.last().click();
  record(await seen('Step 59'), "another agent's turn opens on its own newest activity");
  await order.click();
  record((await seen('Step 59')) && (await step('Step 59')).at === 0, 'pressed again, the newest is back at the top');
} finally {
  await sweep();
}
await finish(browser);
