/**
 * A task's prompt is drawn as Markdown: a prompt from an issue arrives with
 * headings, lists and **bold**, and the task page used to show the marks.
 */
import { BASE, WORKSPACE, open, record, finish } from './suite/harness.mjs';

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 900 } });
const { workspaceAgents } = await graphql('query ($w: ID!) { workspaceAgents(workspaceId: $w, page: 0, size: 50) { content { id enabled } } }', { w: WORKSPACE });
const agent = workspaceAgents.content.find((one) => one.enabled);
if (!agent) { console.log('NOTE: no enabled agent to give a task to; nothing checked'); await finish(browser); }
const prompt = '**Acceptance criteria**\n\n- first point\n- second point\n\nSee `code` here.';
const { startTask } = await graphql('mutation ($i: StartTaskInput!) { startTask(input: $i) { id } }', { i: { workspaceId: WORKSPACE, agentId: agent.id, prompt } });
try {
  await page.goto(`${BASE}/workspace/${WORKSPACE}/tasks/${startTask.id}`, { waitUntil: 'domcontentloaded' });
  const box = page.locator('[data-testid="task-prompt"], p[class*="prompt"]').first();
  await box.waitFor({ timeout: 20_000 });
  const drawn = await box.evaluate((el) => ({ strong: el.querySelector('strong')?.textContent ?? null, items: el.querySelectorAll('li').length, code: el.querySelector('code')?.textContent ?? null, raw: el.textContent.includes('**') }));
  record(drawn.strong === 'Acceptance criteria' && drawn.items === 2 && drawn.code === 'code' && !drawn.raw, `the prompt is drawn as Markdown (${JSON.stringify(drawn)})`);
} finally {
  await graphql('mutation ($id: ID!) { stopTask(id: $id) { id } }', { id: startTask.id }).catch(() => {});
}
await finish(browser);
