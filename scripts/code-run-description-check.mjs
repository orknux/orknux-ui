/**
 * A `code_run` call that says what it is for shows that beside its name.
 *
 * A program is read by what it does, and the code under the line is the slow
 * way to find out. The description sits on the line head after the tool's
 * name, on that one row, and the time stays where it was. Only `code_run`'s:
 * another tool's `description` argument is something it is making - an
 * agent's, a recipe's - not what the call is for. Lines of a real session
 * are canned here, and nothing is written.
 */
import { BASE, WORKSPACE, drawn, open, record, finish } from './suite/harness.mjs';

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 1000 } });

const found = (await graphql(`query($w: ID!) { llmSessions(workspaceId: $w, page: 0, size: 20) { content { id } } }`, { w: WORKSPACE })).llmSessions.content;
const SAID = 'count paid orders by month';

await page.route('**/graphql', async (route) => {
  try {
    const query = String(route.request().postDataJSON()?.query ?? '');
    if (!query.includes('llmSessionEvents(')) return await route.continue();
    const real = await route.fetch();
    const parsed = await real.json();
    const content = parsed.data?.llmSessionEvents?.content;
    if (Array.isArray(content) && content.length > 0) {
      const like = content[0];
      const tool = (id, actor, args) => ({ ...like, id, kind: 'TOOL', actor, content: JSON.stringify(args), result: '{"returned":42}', decoratedBy: [] });
      parsed.data.llmSessionEvents.content = [
        tool('900001', 'code_run', { code: 'result = 6 * 7', description: SAID }),
        tool('900002', 'code_run', { code: 'result = 1' }),
        tool('900003', 'agent_create', { name: 'Reader', description: 'reads things' }),
        ...content.slice(1),
      ];
    }
    return await route.fulfill({ response: real, body: JSON.stringify(parsed) });
  } catch {
    // The page is done with.
  }
});

try {
  if (found.length === 0) throw new Error('the workspace has no session to read');
  await page.goto(`${BASE}/workspace/${WORKSPACE}/sessions/${found[0].id}`, { waitUntil: 'domcontentloaded' });
  if (await drawn(page, 'a session')) {
    const mark = page.getByTestId('session-event-description');
    const shown = record(await mark.first().waitFor({ timeout: 10_000 }).then(() => true, () => false), 'a described call shows its description');
    if (shown) {
      record((await mark.count()) === 1, `only the code_run call that gave one, not another tool's description (${await mark.count()})`);
      record((await mark.first().innerText()).trim() === SAID, `it says what was given (${await mark.first().innerText()})`);
      const placed = await mark.first().evaluate((one) => {
        const article = one.closest('article');
        const head = article.firstElementChild.getBoundingClientRect();
        const box = one.getBoundingClientRect();
        const name = one.parentElement.getBoundingClientRect();
        const at = article.querySelector('[data-at]')?.getBoundingClientRect();
        return {
          oneRow: box.height <= 22 && box.top >= head.top - 0.5 && box.bottom <= head.bottom + 0.5,
          afterName: box.left > name.left,
          timeShown: at !== undefined && at.width > 0 && at.right <= head.right + 0.5 && at.left >= box.right - 0.5,
        };
      });
      record(placed.oneRow, 'it sits on the line head, one row high');
      record(placed.afterName, 'after the tool name');
      record(placed.timeShown, 'and the time is still drawn after it');
    }
  }
} catch (cause) {
  record(false, `the check stopped: ${cause instanceof Error ? cause.message : String(cause)}`);
} finally {
  await page.unroute('**/graphql').catch(() => {});
}

await finish(browser);
