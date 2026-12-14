/**
 * A link a model writes in Slack's spelling is drawn as a link with its words.
 *
 * A model that also answers in Slack wrote "Utworzyłem skill
 * <https://…/skills/101|wrzuć taska do refi>" into a chat here. Markdown read
 * the angle brackets as an autolink and the bar and the first word as part of
 * the address, so the chat drew one long link ending in "wrzuć", then the rest
 * of the words and a stray ">". The shared Markdown component now reads
 * `<address|words>` as the link it is; a link in code stays as written.
 *
 * Drawn through an issue's description, which is the same component the chat
 * answer goes through; the check files the issue and deletes it again.
 */
import { BASE, WORKSPACE, open, record, finish } from './suite/harness.mjs';

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 1000 } });
const MARK = 'zzMarkdownSlackLink';
const ADDRESS = 'https://example.invalid/workspace/1/skills/101';

const sweep = async () => {
  const found = await graphql(
    `query($id: ID!, $q: String) { workspaceIssues(workspaceId: $id, page: 0, size: 100, search: $q, status: null) { content { id title } } }`,
    { id: WORKSPACE, q: MARK },
  );
  for (const old of found.workspaceIssues.content.filter((one) => one.title.startsWith(MARK))) {
    await graphql(`mutation($id: ID!) { deleteIssue(id: $id) }`, { id: old.id }).catch(() => undefined);
  }
};

const DESCRIPTION = [
  `Utworzyłem skill <${ADDRESS}|wrzuć taska do refi>.`,
  '',
  `Left as written: \`<${ADDRESS}|in code>\`.`,
].join('\n');

await sweep();
try {
  const made = await graphql(`mutation($input: IssueInput!) { createIssue(input: $input) { id number } }`, {
    input: { workspaceId: WORKSPACE, title: `${MARK} ${Date.now()}`, description: DESCRIPTION, labels: [], status: 'OPEN' },
  });
  await page.goto(`${BASE}/workspace/${WORKSPACE}/issues/${made.createIssue.number}`, { waitUntil: 'domcontentloaded' });
  const prose = page.locator('p', { hasText: 'Utworzyłem' }).first();
  await prose.waitFor({ timeout: 20_000 });

  const drawn = await prose.evaluate((paragraph) => ({
    links: [...paragraph.querySelectorAll('a')].map((link) => ({ href: link.getAttribute('href'), text: link.textContent })),
    text: paragraph.textContent,
  }));
  const [link] = drawn.links;
  record(drawn.links.length === 1, `one link is drawn (${drawn.links.length})`);
  record(link?.href === ADDRESS, `to the address alone, without the bar or the words (${link?.href})`);
  record(link?.text === 'wrzuć taska do refi', `carrying all of its words (${link?.text})`);
  record(drawn.text === 'Utworzyłem skill wrzuć taska do refi.', `with no bar or angle bracket left in the sentence (${JSON.stringify(drawn.text)})`);

  const code = await page.locator('code', { hasText: '|in code>' }).count();
  record(code === 1, 'the same spelling inside code stays as written');
} finally {
  await sweep();
}

await finish(browser);
