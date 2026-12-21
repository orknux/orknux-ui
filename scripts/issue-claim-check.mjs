/**
 * Claiming an issue, and noticing a likely duplicate while filing one (#47).
 *
 * Two sessions of agents filed the same issue in the same minute, and two can take the same one as easily.
 * What is driven here is the page's half of the answer, in a real browser:
 *
 *   an unassigned issue            has a Claim button; pressing it makes the issue the person's, drawn in the
 *                                  assignee box, and the button goes
 *   an issue somebody else holds   a claim sent from a page that still shows it unassigned (the issue was taken
 *                                  meanwhile) is refused in words, naming who holds it - the page does not
 *                                  pretend it won
 *   the new-issue form             typing a title like one of an open issue lists "These look similar" with a
 *                                  link to it; a title that is nothing like it lists nothing
 *
 *   a channel's members panel     has a switch, "Post the tracker here"; turned on, a claim made afterwards leaves
 *                                  one line in the channel, under the name Tracker
 *
 * An issue pair and a channel of this check's own, made over GraphQL and removed at the end.
 */
import { BASE, WORKSPACE, open, drawn, record, shot, finish } from './suite/harness.mjs';

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 1000 } });

const MARK = 'issueClaimCheck';
const LIST = `query($id: ID!, $q: String) {
  workspaceIssues(workspaceId: $id, page: 0, size: 100, search: $q) { content { id number title } }
}`;
const sweep = async () => {
  const left = await graphql(LIST, { id: WORKSPACE, q: MARK });
  for (const old of left.workspaceIssues.content.filter((held) => held.title.startsWith(MARK))) {
    await graphql(`mutation($id: ID!) { deleteIssue(id: $id) }`, { id: old.id }).catch(() => undefined);
    console.log(`swept ${old.title} from an earlier run`);
  }
};
await sweep();

const file = async (title, description = '') => {
  const made = await graphql(`mutation($input: IssueInput!) { createIssue(input: $input) { id number title } }`, {
    input: { workspaceId: WORKSPACE, title, description, status: 'OPEN' },
  });
  return made.createIssue;
};

/* ------------------------------------------------------------- the button */

const loose = await file(`${MARK} hearing the channel as it happens`, 'Claude Code sessions only hear the channel when they remember to look.');
await page.goto(`${BASE}/workspace/${WORKSPACE}/issues/${loose.number}`, { waitUntil: 'domcontentloaded' });
if (await drawn(page, 'the issue page')) {
  const button = page.locator('[data-testid="issue-claim-button"]');
  await button.waitFor({ timeout: 15_000 }).catch(() => undefined);
  record((await button.count()) === 1, 'an issue nobody holds has a Claim button');
  await page.screenshot({ path: shot('issue-claim-before.png') });
  await button.click();
  await page.locator('[data-testid="issue-claim-button"]').waitFor({ state: 'detached', timeout: 15_000 }).catch(() => undefined);
  record((await page.locator('[data-testid="issue-claim-button"]').count()) === 0, 'and the button goes once it is taken');
  const held = await graphql(`query($w: ID!, $n: Int!) { workspaceIssue(workspaceId: $w, number: $n) { assignee { name } } }`, { w: WORKSPACE, n: loose.number });
  record(held.workspaceIssue.assignee !== null, `and the server has it assigned (${held.workspaceIssue.assignee?.name})`);
  await page.screenshot({ path: shot('issue-claim-after.png') });
}

/* ----------------------------------------------- somebody got there first */

const race = await file(`${MARK} two of them reach for one`);
await page.goto(`${BASE}/workspace/${WORKSPACE}/issues/${race.number}`, { waitUntil: 'domcontentloaded' });
if (await drawn(page, 'the issue page')) {
  const button = page.locator('[data-testid="issue-claim-button"]');
  await button.waitFor({ timeout: 15_000 }).catch(() => undefined);
  // Taken meanwhile by somebody else, behind this page's back: the page still shows it unassigned.
  const users = await graphql(`{ issueAssignees(workspaceId: "${WORKSPACE}", search: "") { kind id name } }`);
  const other = users.issueAssignees.find((one) => one.kind === 'AGENT') ?? users.issueAssignees.find((one) => one.kind === 'USER');
  if (other !== undefined) {
    await graphql(`mutation($id: ID!, $input: IssueInput!) { updateIssue(id: $id, input: $input) { id } }`, {
      id: race.id,
      input: { assigneeKind: other.kind, assigneeId: other.id },
    });
    await button.click();
    const note = page.locator('[data-testid="issue-claim-note"]');
    await note.waitFor({ timeout: 15_000 }).catch(() => undefined);
    const said = (await note.allInnerTexts()).join(' ');
    record(said.includes(other.name) && said.includes(' has it since '), `a claim that lost says who holds it and since when (${JSON.stringify(said)})`);
    await page.screenshot({ path: shot('issue-claim-refused.png') });
  } else {
    record(false, 'the workspace has somebody an issue can be assigned to');
  }
}

/* --------------------------------------------- the form lists look-alikes */

await page.goto(`${BASE}/workspace/${WORKSPACE}/issues/new`, { waitUntil: 'domcontentloaded' });
if (await drawn(page, 'the new-issue form')) {
  const title = page.locator('input[aria-label="Title"], input[placeholder*="itle"]').first();
  await title.waitFor({ timeout: 15_000 }).catch(() => undefined);
  const similar = page.locator('[data-testid="issue-similar"]');
  await title.fill(`${MARK} hearing the channel as it happens, again`);
  await similar.waitFor({ timeout: 15_000 }).catch(() => undefined);
  const listed = (await similar.allInnerTexts()).join(' ');
  record(listed.includes('These look similar') && listed.includes(`#${loose.number}`), `typing a title like an open issue lists it (${JSON.stringify(listed.slice(0, 120))})`);
  record((await similar.locator(`a[href$="/issues/${loose.number}"]`).count()) === 1, 'with a link to it');
  await page.screenshot({ path: shot('issue-similar.png') });

  await title.fill(`${MARK} something that has nothing in common whatsoever`);
  await page.waitForTimeout(1200);
  record((await similar.count()) === 0, 'a title that is like nothing lists nothing');
}

/* ------------------------------------ a channel linked to the tracker */

const channel = (
  await graphql('mutation ($input: CreateGroupChatInput!) { createGroupChat(input: $input) { id } }', {
    input: { workspaceId: WORKSPACE, title: `${MARK} channel` },
  })
).createGroupChat.id;
await page.goto(`${BASE}/chat/group/${channel}`, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('[data-testid="group-chat-input"]', { state: 'visible', timeout: 25_000 }).catch(() => undefined);
await page.locator('[data-testid="group-chat-members-toggle"]').click();
const link = page.locator('[data-testid="group-chat-tracker-link"] input');
await link.waitFor({ timeout: 15_000 }).catch(() => undefined);
record((await link.count()) === 1 && !(await link.isChecked()), 'a channel has a switch that posts the tracker there, off to begin with');
// Clicked, not checked: the box is the server's answer, so it only turns over once that has come back.
await link.click();
await page.waitForFunction(() => document.querySelector('[data-testid="group-chat-tracker-link"] input')?.checked === true, null, { timeout: 15_000 }).catch(() => undefined);
const linked = await graphql(`{ groupChat(id: ${channel}) { trackerLinked } }`);
record(linked.groupChat.trackerLinked === true, 'and switching it on is kept by the server');
await page.screenshot({ path: shot('tracker-link.png') });

const taken = await file(`${MARK} claimed with a channel listening`);
await graphql(`mutation { claimIssue(id: ${taken.id}) { claimed } }`);
await page.waitForTimeout(1200);
const said = (await graphql(`{ groupChatMessages(id: ${channel}) { authorName username content } }`)).groupChatMessages;
record(
  said.some((one) => one.authorName === 'Tracker' && one.username === null && one.content.endsWith(`claimed #${taken.number}`)),
  `a claim leaves one line in the channel under the name Tracker (${JSON.stringify(said.map((one) => one.content))})`,
);
await graphql(`mutation { deleteGroupChat(id: ${channel}) }`).catch(() => undefined);

await sweep();
await finish(browser);
