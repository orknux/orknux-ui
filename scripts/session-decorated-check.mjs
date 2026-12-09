/**
 * A transcript line a plugin's decorator changed says so.
 *
 * The Slack plugin draws a member's id as "Name (U0123…)" through a
 * `sessionEvent` decorator; what is stored, searched and handed to a model
 * stays the id. So a decorated line carries the plugin's name beside its
 * actor - quiet, with a title saying the line itself is unchanged - and a line
 * no decorator touched carries nothing. Decorating itself is the server's,
 * pinned by `SessionEventDecoratorsTest`; here the first line of a real
 * session is canned as decorated, and nothing is written.
 */
import { BASE, WORKSPACE, drawn, open, record, finish } from './suite/harness.mjs';

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 1000 } });

const found = (await graphql(`query($w: ID!) { llmSessions(workspaceId: $w, page: 0, size: 20) { content { id } } }`, { w: WORKSPACE })).llmSessions.content;

await page.route('**/graphql', async (route) => {
  try {
    const query = String(route.request().postDataJSON()?.query ?? '');
    if (!query.includes('llmSessionEvents(')) return await route.continue();
    const real = await route.fetch();
    const parsed = await real.json();
    const lines = parsed.data?.llmSessionEvents?.content ?? [];
    if (lines.length > 0) lines[0] = { ...lines[0], actor: 'Ada Lovelace (U012ABCDEF)', decoratedBy: ['slack'] };
    return await route.fulfill({ response: real, body: JSON.stringify(parsed) });
  } catch {
    // The page is done with.
  }
});

try {
  if (found.length === 0) throw new Error('the workspace has no session to read');
  await page.goto(`${BASE}/workspace/${WORKSPACE}/sessions/${found[0].id}`, { waitUntil: 'domcontentloaded' });
  if (await drawn(page, 'a session')) {
    const mark = page.getByTestId('session-event-decorated');
    const shown = record(await mark.first().waitFor({ timeout: 10_000 }).then(() => true, () => false), 'a decorated line is marked');
    if (shown) {
      record((await mark.count()) === 1, `only the decorated line is (${await mark.count()})`);
      record((await mark.first().innerText()).trim() === 'slack', `the mark names the plugin (${await mark.first().innerText()})`);
      record(
        ((await mark.first().getAttribute('title')) ?? '').includes('the line itself is unchanged'),
        'its title says the line itself is unchanged',
      );
      const line = mark.first().locator('xpath=ancestor::article[1]');
      record((await line.innerText()).includes('Ada Lovelace (U012ABCDEF)'), 'the decorated actor is drawn');
      const fits = await mark.first().evaluate((one) => {
        const head = one.parentElement.getBoundingClientRect();
        const box = one.getBoundingClientRect();
        return box.right <= head.right + 0.5 && box.height <= 20;
      });
      record(fits, 'the mark sits on the line head, one row high');
    }
  }
} catch (cause) {
  record(false, `the check stopped: ${cause instanceof Error ? cause.message : String(cause)}`);
} finally {
  await page.unroute('**/graphql').catch(() => {});
}

await finish(browser);
