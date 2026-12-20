/**
 * Issue #29: each issue type is drawn in its own colour, the same everywhere.
 *
 *   differ - on a board, a bug and a feature are badges of different colours,
 *            and each carries its type's name as its text (the colour is never
 *            the only signal)
 *   same   - the same type draws the same colour on the board and in the list
 *   none   - an untyped card on the board has no badge
 *
 * Two issues of a type each, one untyped, and a board that finds them, all made
 * over GraphQL and removed at the end. The types `bug` and `feature` are the
 * workspace's own if it has them, and are made if it does not; they are not
 * removed, since other issues may carry them.
 */
import { BASE, WORKSPACE, open, record, finish } from './suite/harness.mjs';

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 1000 } });
const marker = `zz-type-colour-${Date.now()}`;
const createdExtra = [];

const typesOf = async () =>
  (await graphql('query($w: ID!) { workspaceIssueTypes(workspaceId: $w) { id name } }', { w: WORKSPACE })).workspaceIssueTypes;

const typeNamed = async (name) => {
  const found = (await typesOf()).find((one) => one.name.toLowerCase() === name);
  if (found) return found;
  const made = await graphql('mutation($w: ID!, $n: String!) { createIssueType(workspaceId: $w, name: $n) { id name } }', { w: WORKSPACE, n: name });
  return made.createIssueType;
};

const file = async (title, typeId = null) => {
  const made = await graphql(
    'mutation($input: IssueInput!) { createIssue(input: $input) { id number status } }',
    { input: { workspaceId: WORKSPACE, title, status: 'OPEN', typeId, labels: [marker] } },
  );
  createdExtra.push(made.createIssue.id);
  return made.createIssue;
};

/** The colour a badge is painted, read from the page rather than assumed from the palette. */
const paintOf = (locator) => locator.evaluate((el) => getComputedStyle(el).backgroundColor);

try {
  const bugType = await typeNamed('bug');
  const featureType = await typeNamed('feature');
  const bug = await file(`${marker} a bug`, bugType.id);
  const feature = await file(`${marker} a feature`, featureType.id);
  const untyped = await file(`${marker} nobody has decided`);

  const { createIssueBoard } = await graphql(
    'mutation($w: ID!, $n: String!, $q: String!) { createIssueBoard(workspaceId: $w, name: $n, query: $q) { id } }',
    { w: WORKSPACE, n: marker, q: `labels = ${marker}` },
  );
  createdExtra.push(`board:${createIssueBoard.id}`);

  /* ---------------------------------------------------------- the board */
  await page.goto(`${BASE}/workspace/${WORKSPACE}/issues/boards?board=${createIssueBoard.id}`, { waitUntil: 'domcontentloaded' });
  await page.getByTestId('board-columns').waitFor({ timeout: 20_000 }).catch(() => undefined);
  const bugCard = page.locator(`[data-board-card="${bug.number}"]`);
  const featureCard = page.locator(`[data-board-card="${feature.number}"]`);
  const untypedCard = page.locator(`[data-board-card="${untyped.number}"]`);
  await bugCard.waitFor({ timeout: 15_000 }).catch(() => undefined);

  const bugBadge = bugCard.locator('[data-issue-type]');
  const featureBadge = featureCard.locator('[data-issue-type]');
  record((await bugBadge.count()) === 1 && (await featureBadge.count()) === 1, 'board: a bug and a feature each have a type badge');
  const boardBugPaint = (await bugBadge.count()) === 1 ? await paintOf(bugBadge) : '';
  const boardFeaturePaint = (await featureBadge.count()) === 1 ? await paintOf(featureBadge) : '';
  record(boardBugPaint !== '' && boardFeaturePaint !== '' && boardBugPaint !== boardFeaturePaint,
    `board: the bug and the feature are drawn in different colours (${boardBugPaint} / ${boardFeaturePaint})`);
  record((await bugBadge.innerText()).trim() === 'bug' && (await featureBadge.innerText()).trim() === 'feature',
    'board: each badge says its type\'s name, so the colour is not the only signal');
  record((await untypedCard.locator('[data-issue-type]').count()) === 0, 'board: an untyped card has no type badge');
  // A label, not a button: about as tall as its text, and little wider than its word.
  const fit = await bugBadge.evaluate((badge) => {
    const box = badge.getBoundingClientRect();
    const range = document.createRange();
    range.selectNodeContents(badge);
    const words = range.getBoundingClientRect();
    return { extraHeight: Math.round(box.height - words.height), extraWidth: Math.round(box.width - words.width) };
  });
  record(fit.extraHeight <= 2 && fit.extraWidth <= 10, `board: the type badge is snug around its word (${JSON.stringify(fit)})`);

  /* ---------------------------------------------------------- the list */
  await page.goto(`${BASE}/workspace/${WORKSPACE}/issues?q=${marker}`, { waitUntil: 'domcontentloaded' });
  const listBug = page.locator(`a[href$="/issues/${bug.number}"] [data-issue-type="bug"]`);
  await listBug.waitFor({ timeout: 15_000 }).catch(() => undefined);
  const listBugPaint = (await listBug.count()) === 1 ? await paintOf(listBug) : '';
  record(listBugPaint !== '' && listBugPaint === boardBugPaint,
    `list: the bug draws the same colour as on the board (${listBugPaint} vs ${boardBugPaint})`);
  const listFeature = page.locator(`a[href$="/issues/${feature.number}"] [data-issue-type="feature"]`);
  const listFeaturePaint = (await listFeature.count()) === 1 ? await paintOf(listFeature) : '';
  record(listFeaturePaint !== '' && listFeaturePaint === boardFeaturePaint,
    `list: the feature draws the same colour as on the board (${listFeaturePaint} vs ${boardFeaturePaint})`);
  record((await page.locator(`a[href$="/issues/${untyped.number}"] [data-issue-type]`).count()) === 0,
    'list: an untyped issue has no type badge');
} finally {
  for (const id of createdExtra) {
    if (id.startsWith('board:')) {
      await graphql("mutation($id: ID!) { deleteIssueBoard(id: $id) }", { id: id.slice(6) }).catch(() => undefined);
    } else {
      await graphql('mutation($id: ID!) { deleteIssue(id: $id) }', { id }).catch(() => undefined);
    }
  }
}

await finish(browser);
