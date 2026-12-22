/**
 * Admin -> MCP lists every MCP client that reached the installation - who, as
 * which client, from which address and host - and what each called; a
 * workspace's MCP page lists that workspace's alone.
 *
 * A token is made for the check and a client is played from the page: it says
 * initialize as a client named for the check, in this workspace and in a
 * second one made for the check, and calls a tool. Both pages are then read
 * for what they draw. The token and the second workspace - and with it its
 * sessions - are removed before the check ends.
 */
import { BASE, WORKSPACE, open, record, finish } from './suite/harness.mjs';

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 1000 } });
const { users } = await graphql('query { users { id username type } }');
const owner = users.find((one) => one.type === 'INTERNAL' && one.username === 'alice') ?? users.find((one) => one.type === 'INTERNAL');
const stamp = Date.now();
const here = `zz-here-${stamp}`;
const there = `zz-there-${stamp}`;
let token = null;
let other = null;

/** One JSON-RPC request as an MCP client sends it, with the token and nothing of the browser's session. */
const rpc = (secret, workspace, body, session) =>
  page.evaluate(
    async ({ secret, workspace, body, session }) => {
      const headers = { 'Content-Type': 'application/json', Accept: 'application/json', Authorization: `Bearer ${secret}` };
      if (session) headers['Mcp-Session-Id'] = session;
      const answer = await fetch(`/mcp/${workspace}`, { method: 'POST', credentials: 'omit', headers, body: JSON.stringify(body) });
      return { session: answer.headers.get('Mcp-Session-Id'), body: await answer.json() };
    },
    { secret, workspace, body, session },
  );

/** Says initialize as [client], calls a tool, and answers the session it was handed. */
async function connect(secret, workspace, client) {
  const opened = await rpc(secret, workspace, { jsonrpc: '2.0', id: 1, method: 'initialize', params: { clientInfo: { name: client, version: '1.0' } } });
  await rpc(secret, workspace, { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'orknux_workflows', arguments: {} } }, opened.session);
  return opened.session;
}

try {
  await page.goto(`${BASE}/workspace/${WORKSPACE}`, { waitUntil: 'domcontentloaded' });
  ({ createUserToken: token } = await graphql('mutation($id: ID, $name: String!) { createUserToken(id: $id, name: $name) { token { id } secret } }', {
    id: owner.id,
    // Long on purpose: a token's name is a line under the person, and a long one must be cut short, not widen the table.
    // Within the 120 characters a token's name may have, or the server refuses the token outright.
    name: `zz mcp clients ${stamp} ${'a-long-token-name-'.repeat(5)}`,
  }));
  ({ createWorkspace: other } = await graphql('mutation($input: CreateWorkspaceInput!) { createWorkspace(input: $input) { id } }', {
    input: { name: `zz mcp clients ${stamp}` },
  }));
  const session = await connect(token.secret, WORKSPACE, here);
  record(typeof session === 'string' && session.length > 0, `initialize hands the client an Mcp-Session-Id (${session})`);
  const otherSession = await connect(token.secret, other.id, there);
  // A long tool name, refused for want of arguments: the kind of row the history at 1280 broke mid-word.
  await rpc(token.secret, other.id, { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'orknux_set_workflow_enabled', arguments: {} } }, otherSession);

  // ---- Admin -> MCP: every workspace ----
  await page.goto(`${BASE}/admin/mcp`, { waitUntil: 'domcontentloaded' });
  const mine = page.locator('[data-testid="mcp-session"]', { hasText: here });
  await mine.waitFor({ timeout: 20_000 });
  record((await page.locator('[data-testid="mcp-session"]', { hasText: there }).count()) === 1, 'Admin -> MCP lists the clients of every workspace');
  const ip = (await mine.getByTestId('mcp-session-ip').innerText()).trim();
  record(/^[0-9a-f.:]+$/i.test(ip), `each session shows the client's IP address (${ip})`);
  // The host is looked up off the request's thread; a reload after a moment shows it.
  let host = (await mine.getByTestId('mcp-session-host').innerText()).trim();
  for (let attempt = 0; attempt < 5 && host === 'no host name'; attempt += 1) {
    await page.waitForTimeout(1000);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await mine.waitFor({ timeout: 20_000 });
    host = (await mine.getByTestId('mcp-session-host').innerText()).trim();
  }
  // Looked up by reverse DNS: an address with no name there - a Docker bridge, say - is said to have none.
  record(host.length > 0, `and its host name, or that its address has none (${host})`);
  record((await mine.locator('[data-status="connected"]').count()) === 1, 'a client that just called is shown as connected');
  record((await mine.getByTestId('mcp-session-workspace').count()) === 1, 'and Admin -> MCP says which workspace it is in');
  record((await mine.innerText()).includes(`zz mcp clients ${stamp}`), 'and which token it came with');

  await mine.click();
  await page.getByTestId('mcp-calls-session').waitFor({ timeout: 10_000 });
  const calls = page.locator('[data-testid="mcp-call"]');
  await page.waitForFunction(() => document.querySelectorAll('[data-testid="mcp-call"]').length > 0, null, { timeout: 10_000 });
  const tools = await calls.evaluateAll((rows) => rows.map((row) => row.getAttribute('data-tool')));
  record(tools.length === 1 && tools[0] === 'orknux_workflows', `picking a session shows its calls and no others (${tools.join(', ')})`);
  const sideways = await page.evaluate(() => ({ scroll: document.scrollingElement.scrollWidth, width: window.innerWidth }));
  const tables = await page.evaluate(() =>
    ['mcp-sessions', 'mcp-calls'].map((id) => {
      const table = document.querySelector(`[data-testid="${id}"]`);
      const box = table.parentElement;
      return { id, table: Math.round(table.scrollWidth), room: Math.round(box.clientWidth) };
    }),
  );
  record(tables.every((one) => one.table <= one.room), `at 1440 pixels both tables fit their cards without scrolling (${JSON.stringify(tables)})`);
  record(sideways.scroll <= sideways.width, `the page does not scroll sideways (${sideways.scroll} <= ${sideways.width})`);

  /*
   * At 1280 with the sidebar open the history broke a tool's name and an
   * address anywhere - "orknux_update_agent" on four lines, "192.168.32.1" on
   * three - while Result stood half empty. Both are one line now, with the
   * arguments the column that gives way. Read off every row the history shows,
   * with the session let go so it is the whole history and not one call.
   */
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.getByTestId('mcp-calls-session').click();
  await page.waitForTimeout(1500);
  const lines = await page.getByTestId('mcp-call').evaluateAll((rows) =>
    rows.map((row) => {
      const [called, , from] = [...row.querySelectorAll('td')].slice(1, 4);
      const height = (cell) => cell.firstElementChild.getBoundingClientRect().height;
      const line = parseFloat(getComputedStyle(called).lineHeight) || 20;
      return { tool: row.getAttribute('data-tool'), called: height(called) <= line * 1.5, from: height(from) <= line * 1.5 };
    }),
  );
  record(
    lines.length > 0 && lines.every((one) => one.called && one.from),
    `at 1280 every tool name and address in the history is one line (${lines.filter((one) => !one.called || !one.from).map((one) => one.tool).join(', ') || `${lines.length} rows`})`,
  );
  const fits = await page.evaluate(() => {
    const table = document.querySelector('[data-testid="mcp-calls"]');
    return { table: Math.round(table.scrollWidth), room: Math.round(table.parentElement.clientWidth) };
  });
  record(fits.table <= fits.room, `and the history still fits its card (${fits.table} <= ${fits.room})`);

  // A cloud machine's host name, long and with nowhere to break: CI drew 981px of history in a 918px card on one.
  const LONG_HOST = 'ip-172-17-0-1.us-west-2.compute.internal';
  const named = async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, body: (await response.text()).replace(/"hostname":(null|"[^"]*")/g, `"hostname":"${LONG_HOST}"`) });
  };
  await page.route('**/graphql', named);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.getByTestId('mcp-calls').getByText(LONG_HOST).first().waitFor({ timeout: 15_000 }).catch(() => undefined);
  const long = await page.evaluate((host) => {
    const table = document.querySelector('[data-testid="mcp-calls"]');
    return { hosts: [...table.querySelectorAll('span')].filter((one) => one.textContent === host).length, table: Math.round(table.scrollWidth), room: Math.round(table.parentElement.clientWidth) };
  }, LONG_HOST);
  record(long.hosts > 0 && long.table <= long.room, `and with a cloud machine's host name in it (${JSON.stringify(long)})`);
  await page.screenshot({ path: 'scripts/suite/shots/mcp-clients-long-host.png' });
  await page.unroute('**/graphql', named);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.getByTestId('mcp-calls').waitFor({ timeout: 15_000 });
  await page.setViewportSize({ width: 1440, height: 1000 });

  // ---- Every heading but Arguments puts its table in order, by the server ----
  const sessionHeads = await page.getByTestId('mcp-sessions').locator('thead button').allInnerTexts();
  const callHeads = await page.getByTestId('mcp-calls').locator('thead button').allInnerTexts();
  record(sessionHeads.length === 7, `every column of the sessions is pressable (${sessionHeads.join(', ')})`);
  record(callHeads.length === 7 && !callHeads.includes('ARGUMENTS') && !callHeads.includes('Arguments'), `and every column of the history but its arguments (${callHeads.join(', ')})`);
  const callsOf = () => page.locator('[data-testid="mcp-session"] td:last-child').allInnerTexts().then((all) => all.map(Number));
  const heading = page.getByTestId('mcp-sessions').locator('thead button', { hasText: /^calls$/i });
  await heading.click();
  await page.waitForTimeout(1500);
  let counts = await callsOf();
  const most = [...counts].sort((a, b) => b - a);
  record(JSON.stringify(counts) === JSON.stringify(most), `Calls puts the sessions most first (${counts.join(' ')})`);
  await heading.click();
  await page.waitForTimeout(1500);
  counts = await callsOf();
  record(JSON.stringify(counts) === JSON.stringify([...counts].sort((a, b) => a - b)), `and pressed again, fewest first (${counts.join(' ')})`);
  record((await heading.locator('..').getAttribute('aria-sort')) === 'ascending', 'and says which way it is in');
  await page.getByTestId('mcp-sessions').locator('thead button', { hasText: /^last seen$/i }).click();

  // ---- One workspace's MCP page: that workspace alone ----
  await page.goto(`${BASE}/workspace/${WORKSPACE}/mcp`, { waitUntil: 'domcontentloaded' });
  await page.locator('[data-testid="mcp-session"]', { hasText: here }).waitFor({ timeout: 20_000 });
  record((await page.locator('[data-testid="mcp-session"]', { hasText: there }).count()) === 0, "a workspace's MCP page does not list another workspace's clients");
  record((await page.getByTestId('mcp-session-workspace').count()) === 0, 'and has no workspace column, being one workspace');
  record((await page.locator('[data-testid="mcp-session"]', { hasText: here }).getByTestId('mcp-session-ip').count()) === 1, 'it shows the address too');
} finally {
  if (token !== null) await graphql('mutation($id: ID!) { deleteUserToken(id: $id) }', { id: token.token.id });
  if (other !== null) await graphql('mutation($id: ID!) { deleteWorkspace(id: $id) }', { id: other.id });
}

await finish(browser);
