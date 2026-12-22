/**
 * The last thing said in an editor's chat can be asked again.
 *
 *  - failed  - an answer that failed says so with a Retry beside the error; pressing it asks the same
 *              words again, and the conversation holds them once, with the new answer under them
 *  - answered - a turn that was answered has a Retry beside its copy button; pressing it drops the
 *              answer, asks again and draws the new one in its place
 *  - only the last - earlier turns have no Retry
 *
 * The document editor is the one driven; the others share the same chat. The model is stood in for by
 * routes, so nothing is asked. Makes its own document and removes it.
 */
import { BASE, WORKSPACE, open, record, finish } from './suite/harness.mjs';
import { standInForDocumentAsks } from './suite/editor-asks.mjs';

const { browser, page, graphql } = await open({ viewport: { width: 1500, height: 900 } });
const stamp = Date.now().toString(36);
const STUB = {
  id: '97001', providerId: '1', workspaceId: WORKSPACE, providerName: 'Stub', name: 'Stub chat', modelId: 'stub-chat', kind: 'CHAT', enabled: true,
  contextWindow: null, maxOutput: null, parallelToolCalls: null,
};
const made = await graphql('mutation ($w: ID!, $n: String!) { createDocument(workspaceId: $w, name: $n) { id } }', { w: WORKSPACE, n: `Retry chat ${stamp}` });
const id = made.createDocument.id;
const sent = [];

try {
  await standInForDocumentAsks(page, (body) => {
    sent.push(body.messages ?? []);
    if (sent.length === 1) return { status: 'FAILED', error: 'The model fell over.' };
    return { answer: `Answer ${sent.length}.` };
  });
  await page.route('**/graphql', async (route) => {
    const query = route.request().postDataJSON()?.query ?? '';
    if (query.includes('models(')) {
      const json = await (await route.fetch()).json();
      const list = json?.data?.models;
      if (Array.isArray(list) && !list.some((one) => one.kind === 'CHAT' && one.enabled !== false)) list.push(STUB);
      return route.fulfill({ json });
    }
    return route.continue();
  });

  await page.goto(`${BASE}/workspace/${WORKSPACE}/design/documents/${id}`, { waitUntil: 'domcontentloaded' });
  const input = page.getByTestId('document-chat-input');
  await input.waitFor({ timeout: 20_000 });
  await page.waitForTimeout(800);
  const turns = page.getByTestId('document-chat-message');

  await input.fill('First question');
  await page.getByTestId('document-chat-send').click();
  const error = page.getByTestId('document-chat-error');
  await error.waitFor({ timeout: 10_000 }).catch(() => undefined);
  const again = page.getByTestId('document-chat-error-retry');
  // The Retry comes once the asking has ended, which may be a drawing after the error itself.
  record(await again.waitFor({ timeout: 5_000 }).then(() => true, () => false), 'failed: the error has a Retry');
  await again.click().catch(() => undefined);
  await page.getByText('Answer 2.').waitFor({ timeout: 10_000 }).catch(() => undefined);
  const afterFail = await turns.allTextContents();
  record(
    afterFail.length === 2 && afterFail[0].includes('First question') && afterFail[1].includes('Answer 2.'),
    `failed: the same words went again, held once, with the answer under them (${afterFail.length} turns)`,
  );
  record((sent[1] ?? []).filter((one) => one.role === 'user').length === 1 && sent[1]?.[0]?.content === 'First question', 'failed: what went up is the question once');
  record((await error.count()) === 0, 'failed: the error is gone');

  await input.fill('Second question');
  await page.getByTestId('document-chat-send').click();
  await page.getByText('Answer 3.').waitFor({ timeout: 10_000 });
  const retries = page.getByTestId('document-chat-message-retry');
  record((await retries.count()) === 1, `only the last turn has a Retry (${await retries.count()})`);
  const mine = turns.filter({ hasText: 'Second question' });
  await mine.hover();
  await mine.getByTestId('document-chat-message-retry').click();
  await page.getByText('Answer 4.').waitFor({ timeout: 10_000 }).catch(() => undefined);
  const afterAnswer = await turns.allTextContents();
  record(
    afterAnswer.length === 4 && afterAnswer[2].includes('Second question') && afterAnswer[3].includes('Answer 4.') && !afterAnswer.join(' ').includes('Answer 3.'),
    `answered: the answer is dropped and the new one drawn in its place (${JSON.stringify(afterAnswer.map((one) => one.slice(0, 20)))})`,
  );
  record((sent[3] ?? []).map((one) => one.content).join('|') === 'First question|Answer 2.|Second question', `answered: what went up ends at the question asked again (${(sent[3] ?? []).length} turns)`);
} finally {
  await graphql('mutation ($id: ID!) { deleteDocument(id: $id) }', { id }).catch(() => undefined);
}
await finish(browser);
