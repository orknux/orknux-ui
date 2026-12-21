/**
 * The task log's header: how an ended task ended, and a row that lays out on a
 * phone. From the rc.8 cross-test:
 *
 *  - a Stopped task's header said "Finished" with a green dot, the colour of a
 *    task that did its work. It says Stopped now, in the grey the list gives
 *    Stopped, and a Failed one says Failed in red; Done keeps Finished in green;
 *  - at 390 px "What it is doing" stood on three lines, "27 lines" on two and
 *    "Auto scroll" on two, and Auto's value was squeezed to nothing so it read
 *    "Auto" alone. Each item keeps to one line and the row wraps between them;
 *  - a log of one line said "1 lines".
 *
 * Fabricated in the browser, as task-turn-check's tasks are: what is checked is
 * one screen given one answer, and a task stopped or failed on cue is not
 * something a check can hold a real model to.
 */
import { BASE, WORKSPACE, open, record, drawn, finish, shot } from './suite/harness.mjs';

const RUNNING = '99999941';
const STOPPED = '99999942';
const FAILED = '99999943';
const DONE = '99999944';

const ago = (seconds) => new Date(Date.now() - seconds * 1000).toISOString();

const base = {
  workspaceId: WORKSPACE,
  prompt: 'Do the thing.',
  agentId: null,
  agentName: 'gemini-helum',
  modelId: null,
  sessionId: '99999945',
  issueId: null,
  createdBy: 'alice',
  createdAt: ago(600),
  startedAt: ago(600),
  finishedAt: null,
  turnsSpent: 1,
  turnsAllowed: 40,
  roundsThisTurn: null,
  lastStepAt: ago(5),
  workedSeconds: 60,
  secondsAllowed: 7200,
  waitingUntil: null,
  outcome: null,
  endedBecause: null,
  requests: [],
  grants: [],
  messages: [],
  spent: null,
  paused: null,
  queuedBecause: null,
  queuePosition: null,
};
const ended = { finishedAt: ago(60), roundsThisTurn: null };
const tasks = {
  [RUNNING]: { ...base, id: RUNNING, title: 'zz Log header, running', status: 'RUNNING', roundsThisTurn: 3 },
  [STOPPED]: { ...base, ...ended, id: STOPPED, title: 'zz Log header, stopped', status: 'STOPPED', endedBecause: 'stopped' },
  [FAILED]: { ...base, ...ended, id: FAILED, title: 'zz Log header, failed', status: 'FAILED', endedBecause: 'failed' },
  [DONE]: { ...base, ...ended, id: DONE, title: 'zz Log header, done', status: 'DONE', outcome: 'Done.', endedBecause: 'finished' },
};

const line = (n) => ({ id: String(99990000 + n), kind: 'NOTE', actor: 'system', content: `Step ${n}.`, result: null, millis: null, at: ago(300 - n), decoratedBy: [] });
/** Twenty-seven lines for the running task, as the tester's had; one for the stopped one. */
const logs = { [RUNNING]: Array.from({ length: 27 }, (_, n) => line(n)), [STOPPED]: [line(100)], [FAILED]: [], [DONE]: [] };
let showing = RUNNING;

const { browser, page } = await open({ viewport: { width: 390, height: 900 } });
const json = (data) => ({ status: 200, contentType: 'application/json', body: JSON.stringify({ data }) });
await page.route('**/graphql', async (route) => {
  const body = route.request().postData() ?? '';
  if (body.includes('task(id: $id)')) {
    showing = String(JSON.parse(body).variables?.id ?? '');
    return route.fulfill(json({ task: tasks[showing] ?? null }));
  }
  if (body.includes('llmSessionEvents')) {
    const content = logs[showing] ?? [];
    return route.fulfill(json({ llmSessionEvents: { content, page: 0, size: 100, totalElements: content.length, totalPages: 1 } }));
  }
  if (body.includes('sessionScratchpads')) return route.fulfill(json({ sessionScratchpads: [] }));
  return route.continue();
});
await page.route('**/api/tasks/*/stream*', (route) =>
  route.fulfill({ status: 200, headers: { 'content-type': 'text/event-stream' }, body: 'event: end\ndata: {}\n\n' }),
);

/** Opens a task and waits for its log's header and count to be drawn. */
async function openTask(id, name) {
  await page.goto(`${BASE}/workspace/${WORKSPACE}/tasks/${id}`, { waitUntil: 'domcontentloaded' });
  if (!(await drawn(page, name))) await finish(browser);
  await page.locator('[data-testid="task-log-count"]').waitFor({ timeout: 20_000 }).catch(() => undefined);
  await page.waitForTimeout(500);
}

/**
 * Every item in the log's header, measured as drawn: how many lines its words
 * take, and whether it ends inside the card.
 */
const measureHeader = () =>
  page.evaluate(() => {
    const card = document.querySelector('[data-testid="task-log"]');
    const head = card?.firstElementChild;
    if (!card || !head) return null;
    const right = card.getBoundingClientRect().right;
    const items = [head.firstElementChild, ...(head.lastElementChild?.children ?? [])].filter(Boolean);
    // The most lines any one run of words inside it takes: "27 lines" on two is a break, a label and its
    // value set at different sizes side by side is not.
    const rows = (element) => {
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      let most = 0;
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (!node.textContent?.trim() || getComputedStyle(node.parentElement).visibility === 'hidden') continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        const tops = new Set([...range.getClientRects()].filter((r) => r.width > 0).map((r) => Math.round(r.top)));
        most = Math.max(most, tops.size);
      }
      return most;
    };
    const auto = head.querySelector('button[role="combobox"]');
    const value = auto?.querySelector('[class*="value"]');
    return {
      items: items.map((element) => ({
        text: (element.textContent ?? '').trim().slice(0, 24),
        lines: rows(element),
        inside: element.getBoundingClientRect().right <= right + 0.5,
      })),
      // The chosen option's own words, which the box cuts with an ellipsis rather than overflowing.
      auto: auto ? (() => { const chosen = [...(value?.children ?? [])].find((span) => getComputedStyle(span).visibility !== 'hidden'); return { text: chosen?.textContent?.trim() ?? '', value: Math.round(chosen?.clientWidth ?? 0), needs: Math.round(chosen?.scrollWidth ?? 0) }; })() : null,
      overflow: document.documentElement.scrollWidth - window.innerWidth,
    };
  });

/* -------------------------------------------------------- a phone, running */

await openTask(RUNNING, 'the running task at 390 px');
const phone = await measureHeader();
const broken = phone?.items.filter((item) => item.lines > 1 || !item.inside) ?? [];
record(phone !== null && phone.items.length >= 4 && broken.length === 0, `at 390 px every item in the log header is one line, inside the card (${JSON.stringify(broken.length ? broken : phone?.items)})`);
record(phone?.auto !== null && phone?.auto !== undefined && phone.auto.value > 0 && phone.auto.value >= phone.auto.needs, `and Auto shows its whole value (${JSON.stringify(phone?.auto)})`);
record(phone !== null && phone.overflow <= 0, `and nothing pushes the page sideways (${phone?.overflow} px)`);
const many = (await page.locator('[data-testid="task-log-count"]').innerText()).trim();
record(/^(27 lines|Wierszy: 27)$/.test(many), `twenty-seven lines say so ("${many}")`);
await page.locator('[data-testid="task-log"]').screenshot({ path: shot('task-log-header-390.png') });

/* ------------------------------------------------------- how it ended */

const colourOf = (value) =>
  page.evaluate((css) => {
    const probe = document.createElement('span');
    probe.style.color = css;
    document.body.append(probe);
    const colour = getComputedStyle(probe).color;
    probe.remove();
    return colour;
  }, value);
const success = await colourOf('var(--color-success)');
const danger = await colourOf('var(--color-danger)');
const secondary = await colourOf('var(--color-text-secondary)');
const watching = () =>
  page.locator('[data-testid="task-watching"]').evaluate((element) => ({
    text: (element.textContent ?? '').trim(),
    colour: getComputedStyle(element).color,
    dot: getComputedStyle(element, '::before').backgroundColor,
  }));

await page.setViewportSize({ width: 1280, height: 900 });
await openTask(STOPPED, 'the stopped task');
const stopped = await watching();
record(
  /^(Stopped|Zatrzymany)$/.test(stopped.text) && stopped.colour === secondary && stopped.dot === secondary && stopped.colour !== success,
  `a Stopped task's log says Stopped, in the list's grey and not green (${JSON.stringify(stopped)}, grey ${secondary})`,
);
const one = (await page.locator('[data-testid="task-log-count"]').innerText()).trim();
record(/^(1 line|1 wiersz)$/.test(one), `a log of one line says "1 line" ("${one}")`);
await page.locator('[data-testid="task-log"]').screenshot({ path: shot('task-log-header-stopped.png') });

await openTask(FAILED, 'the failed task');
const failed = await watching();
record(/^(Failed|Nie powiodło się)$/.test(failed.text) && failed.colour === danger && failed.dot === danger, `a Failed one says Failed, in red (${JSON.stringify(failed)})`);

await openTask(DONE, 'the done task');
const done = await watching();
record(/^(Finished|Zakończono)$/.test(done.text) && done.colour === success, `a Done one still says Finished, in green (${JSON.stringify(done)})`);

await finish(browser);
