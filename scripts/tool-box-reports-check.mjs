/**
 * Admin > Reports > Tools and Boxes: a row per tool (or box) and agent, and,
 * opened, the sessions behind it as links, a page at a time.
 *
 *   picker   - Tools and Boxes are in the Report picker, and the address says which
 *   tools    - rows drawn; one opened lists its sessions, each a link to the transcript
 *   boxes    - the same, where any box was opened in the period; otherwise it says none was
 *   columns  - each row names its workspace, as a link; an agent that still
 *              exists is a link to its settings, and a box to its page
 *   tokens   - Tools draws the tokens each tool's results took and what its
 *              definition costs, as numbers (or a dash for an unknown definition),
 *              sortable, with a tile for the total; Boxes draws none of it
 *   type     - Tools has a Type filter listing where its tools come from, with
 *              counts; choosing one leaves only rows of that type
 *   export   - every report - Usage, Ratings, Errors, Flags, Tools, Boxes -
 *              downloads as .csv and as .xlsx
 *
 * Reads what the installation already holds over the last 30 days; nothing is written.
 * What it holds depends on the checks before this one: where every agent in the
 * report has been removed since, the first row is answered here as if its agent
 * still existed, so the link is looked at on every run.
 */
import { BASE, open, record, finish, drawn } from './suite/harness.mjs';

const { browser, page } = await open({ viewport: { width: 1440, height: 1000 } });

/** How many rows the page was last given whose agent still exists. */
let livingAgents = 0;
await page.route('**/graphql', async (route) => {
  if (!(route.request().postDataJSON()?.query ?? '').includes('agentWorkspaceId')) return route.fallback();
  const response = await route.fetch();
  const json = await response.json();
  const rows = Object.values(json?.data ?? {})[0]?.rows ?? [];
  const living = () => rows.filter((row) => row.agentId !== null && row.agentWorkspaceId !== null).length;
  if (living() === 0) {
    const row = rows.find((one) => one.agent !== null && one.workspaceId !== null);
    if (row !== undefined) Object.assign(row, { agentId: '1', agentWorkspaceId: row.workspaceId });
  }
  livingAgents = living();
  return route.fulfill({ response, json });
});

async function opened(kind) {
  await page.goto(`${BASE}/admin/reports?report=${kind}`, { waitUntil: 'domcontentloaded' });
  await drawn(page, `the ${kind} report`);
  const card = page.getByTestId(`${kind}-report`);
  if (!record(await card.waitFor({ timeout: 20_000 }).then(() => true, () => false), `${kind}: the report is drawn`)) return;
  await page.waitForTimeout(1500);

  const rows = card.getByTestId('use-row');
  const count = await rows.count();
  if (count === 0) {
    const said = (await card.innerText()).replace(/\s+/g, ' ');
    record(/No (tool was called|box was opened) in this period/.test(said), `${kind}: with nothing used, it says so (${said.slice(0, 120)})`);
    return;
  }
  const first = rows.first();
  const subject = await first.getAttribute('data-subject');
  record(subject !== null && subject !== '', `${kind}: a row names what was used (${subject}, ${count} rows)`);
  record((await first.locator('button[aria-expanded="false"]').count()) === 1, `${kind}: rows start folded`);

  await first.locator('button[aria-expanded]').click();
  const sessions = card.getByTestId('use-sessions');
  if (!record(await sessions.waitFor({ timeout: 15_000 }).then(() => true, () => false), `${kind}: opening a row lists its sessions`)) return;
  const links = await sessions.locator('a[href*="/sessions/"]').evaluateAll((all) => all.map((one) => one.getAttribute('href')));
  record(links.length >= 1 && links.length <= 5, `${kind}: up to five session links on the first page (${links.length}: ${links.slice(0, 2).join(', ')})`);
  record(links.every((href) => /^\/workspace\/\d+\/sessions\/\d+$/.test(href)), `${kind}: each links to a session's transcript`);

  /* Columns. */
  const heads = await card.locator('thead th').evaluateAll((all) => all.map((one) => (one.textContent ?? '').trim().toLowerCase()));
  record(heads.some((one) => one.startsWith('workspace')), `${kind}: there is a Workspace column (${heads.join(' | ')})`);
  const places = await card.getByTestId('use-workspace-link').evaluateAll((all) => all.map((one) => one.getAttribute('href')));
  record(places.length > 0 && places.every((href) => /^\/workspace\/\d+$/.test(href)), `${kind}: the workspace is a link (${places.slice(0, 2).join(', ')})`);
  const agents = await card.getByTestId('use-agent-link').evaluateAll((all) => all.map((one) => one.getAttribute('href')));
  record(agents.length > 0 && agents.length === livingAgents && agents.every((href) => /^\/workspace\/\d+\/agents\/\d+\/settings$/.test(href)), `${kind}: an agent that still exists is a link to its settings, and no other is (${agents.length} of ${livingAgents}: ${agents[0]})`);
  // The tool's or box's name opens its sessions, so its page is an arrow beside it; an agent's or workspace's name is the link itself.
  const icons = await card.getByTestId('use-subject-link').evaluateAll((all) => all.map((one) => ({ text: (one.textContent ?? '').trim(), icon: one.querySelector('svg, img, span') !== null, tab: one.getAttribute('target') })));
  record(kind === 'tools' && icons.length === 0 ? true : icons.length > 0 && icons.every((one) => one.text === '' && one.icon && one.tab === '_blank'), `${kind}: a ${kind === 'tools' ? 'tool' : 'box'} with a page has the grants lists' arrow, opening a new tab (${icons.length})`);
  const named = await card.locator('[data-testid="use-agent-link"], [data-testid="use-workspace-link"]').evaluateAll((all) => all.map((one) => (one.textContent ?? '').trim()));
  record(named.length > 0 && named.every((one) => one !== ''), `${kind}: an agent's and a workspace's name is the link itself (${named.slice(0, 2).join(', ')})`);
  /* Tokens: the Tools report alone, estimated from characters - what the model wrote to call (output), what came back (input), the declaration (input). */
  const TOKEN_HEAD = /call tokens|answer tokens|per call|definition/;
  const tokenHeads = heads.filter((one) => TOKEN_HEAD.test(one));
  if (kind === 'tools') {
    record(
      tokenHeads.length === 5 &&
        /^call tokens \(output\)/.test(tokenHeads[0]) && /^output per call/.test(tokenHeads[1]) &&
        /^answer tokens \(input\)/.test(tokenHeads[2]) && /^input per call/.test(tokenHeads[3]) &&
        /^definition tokens \(input, every request\)/.test(tokenHeads[4]),
      `tools: Call tokens (output), Output per call, Answer tokens (input), Input per call and Definition tokens (input, every request), in that order (${tokenHeads.join(' | ')})`,
    );
    const cells = await card
      .locator('[data-testid="use-call-tokens"], [data-testid="use-average-call-tokens"], [data-testid="use-result-tokens"], [data-testid="use-average-tokens"], [data-testid="use-definition-tokens"]')
      .evaluateAll((all) => all.map((one) => (one.textContent ?? '').trim()));
    record(cells.length === count * 5 && cells.every((one) => /^(\d+(\.\d)?[KM]?|—)$/.test(one)), `tools: every row draws its five token cells as numbers (${cells.slice(0, 10).join(', ')})`);
    const sortable = await card.locator('thead th[aria-sort], thead th [aria-sort]').evaluateAll((all) => all.map((one) => (one.textContent ?? '').trim().toLowerCase()));
    record(sortable.filter((one) => TOKEN_HEAD.test(one)).length === 5, `tools: the token columns sort (${sortable.join(' | ')})`);
    // Each token heading says in its help which side of the model it is: output for the call, input for the answer and the declaration.
    const helps = await card.locator('thead th [data-help]').evaluateAll((all) => all.map((one) => ({ head: (one.textContent ?? '').trim().toLowerCase(), help: one.getAttribute('data-help') ?? '' })));
    const helpOf = (pattern) => helps.find((one) => pattern.test(one.head))?.help ?? '';
    record(/wrote to call the tool.*output tokens/i.test(helpOf(/^call tokens/)), `tools: Call tokens' help says it is what the model wrote, output (${helpOf(/^call tokens/)})`);
    record(/sent back.*input on every later round/i.test(helpOf(/^answer tokens/)), `tools: Answer tokens' help says the model reads it as input on every later round (${helpOf(/^answer tokens/)})`);
    record(/every request.*input/i.test(helpOf(/^definition/)), `tools: Definition's help says it is input on every request (${helpOf(/^definition/)})`);
    const titled = await card.locator('thead th button[data-help]').first().getAttribute('title');
    record(titled !== null && titled.startsWith(helps[0]?.help ?? '\u0000'), `tools: hovering a token heading shows its help (${(titled ?? '').slice(0, 60)})`);
    const tile = (await card.innerText()).replace(/\s+/g, ' ');
    record(/Call tokens.*output.*estimated from characters/i.test(tile), 'tools: a tile totals the call tokens, says they are output and estimated from characters');
    record(/Answer tokens.*input.*estimated from characters/i.test(tile), 'tools: a tile totals the answer tokens, says they are input and estimated from characters');
  } else {
    record(tokenHeads.length === 0, `boxes: no token columns (${heads.join(' | ')})`);
    record((await card.locator('thead th [data-help]').count()) === 0, 'boxes: no heading carries token help');
  }
  if (kind === 'boxes') {
    const boxes = await card.getByTestId('use-subject-link').evaluateAll((all) => all.map((one) => one.getAttribute('href')));
    record(boxes.length > 0 && boxes.every((href) => /^\/admin\/boxes\/[^/]+$/.test(href)), `boxes: a box is a link to its page (${boxes[0]})`);
  }

  /* Type. */
  if (kind === 'tools') {
    const type = card.locator('label', { hasText: /^Type/i }).locator('[data-select]');
    await type.click();
    const menu = page.locator('[role="listbox"]').last();
    await menu.waitFor({ timeout: 5_000 }).catch(() => undefined);
    const choices = await menu.locator('[role="option"]').evaluateAll((all) => all.map((one) => ({ value: one.getAttribute('data-value'), text: (one.textContent ?? '').trim() })));
    await page.keyboard.press('Escape');
    record(choices.length >= 2 && choices.slice(1).every((one) => /\(\d+\)$/.test(one.text ?? '')), `tools: Type lists where tools come from, with counts (${choices.map((one) => one.text).join(' | ')})`);
    const picked = choices.find((one) => one.value === 'BUILT_IN') ?? choices[1];
    if (picked !== undefined) {
      await type.click();
      await page.locator(`[role="listbox"] [role="option"][data-value="${picked.value}"]`).click();
      await page.waitForTimeout(1500);
      const kinds = await card.locator('[data-use-origin]').evaluateAll((all) => [...new Set(all.map((one) => one.getAttribute('data-use-origin')))]);
      record(kinds.length === 1 && kinds[0] === picked.value, `tools: choosing ${picked.value} leaves only its rows (${kinds.join(', ')})`);
      await type.click();
      await page.locator('[role="listbox"] [role="option"][data-value=""]').click();
      await page.waitForTimeout(800);
    }
  }
}

/** A report's Export: a .csv and a .xlsx, each a real file with its header. */
async function exported(kind, testId) {
  await page.goto(`${BASE}/admin/reports?report=${kind}`, { waitUntil: 'domcontentloaded' });
  await drawn(page, `the ${kind} report`);
  const box = page.locator('[data-report-export]').first();
  if (!record(await box.waitFor({ timeout: 20_000 }).then(() => true, () => false), `export: ${kind} has Export`)) return;
  for (const format of ['csv', 'xlsx']) {
    const [download] = await Promise.all([
      page.waitForEvent('download', { timeout: 30_000 }).catch(() => null),
      box.locator('[data-report-export-open]').click().then(() => box.locator(`[data-report-export-format="${format}"]`).click()),
    ]);
    const saved = download === null ? null : await download.path().catch(() => null);
    const bytes = saved === null ? Buffer.alloc(0) : (await import('node:fs')).readFileSync(saved);
    const ok = format === 'csv'
      ? bytes.length > 0 && bytes.toString('utf8').replace(/^\uFEFF/, '').split(/\r?\n/)[0].includes(',')
      : bytes.length > 0 && bytes[0] === 0x50 && bytes[1] === 0x4b;
    record(ok, `export: ${kind} downloads as .${format} (${download?.suggestedFilename() ?? 'nothing'}, ${bytes.length} bytes)`);
    if (kind === 'tools' && format === 'csv') {
      const header = bytes.toString('utf8').replace(/^\uFEFF/, '').split(/\r?\n/)[0];
      record(
        /Call tokens \(output, estimated\)/.test(header) && /Answer tokens \(input, estimated\)/.test(header) && /Definition tokens \(input, every request, estimated\)/.test(header),
        `export: the tools CSV carries the token columns, output and input (${header})`,
      );
    }
  }
  record((await box.locator('button').count()) === 1, `export: ${kind}'s Export is one button, its formats in a menu`);
  if (testId !== undefined) {
    await box.locator('[data-report-export-open]').click();
    record((await page.getByTestId(testId).count()) === 1, `export: ${kind}'s CSV keeps its old handle`);
    await page.keyboard.press('Escape');
    await page.mouse.click(2, 2);
  }
}

await opened('tools');
record(new URL(page.url()).searchParams.get('report') === 'tools', `picker: the address says tools (${page.url()})`);
await opened('boxes');
record(new URL(page.url()).searchParams.get('report') === 'boxes', `picker: the address says boxes (${page.url()})`);
for (const [kind, testId] of [['usage', 'usage-export'], ['ratings'], ['errors'], ['flags', 'flags-export'], ['tools'], ['boxes']]) await exported(kind, testId);

await finish(browser);
