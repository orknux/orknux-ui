/** The Issues chapter's projects, board and rules (#97). */
export async function shots(ctx) {
  const { ws, gql } = ctx;
  const { issueProjects } = await gql(`{ issueProjects(workspaceId: ${ws}) { id key } }`);
  const desk = issueProjects.find((one) => one.key !== 'WEB');
  const { issueBoards } = await gql(`{ issueBoards(workspaceId: ${ws}) { id name } }`);
  const board = issueBoards.find((one) => one.name === 'The desk');
  const { issueAutomations } = await gql(`{ issueAutomations(projectId: ${desk.id}) { id name } }`);
  const rule = issueAutomations.find((one) => one.name.startsWith('Page the on-call'));
  const { issues } = await gql(`{ issues: workspaceIssues(workspaceId: ${ws}, size: 100) { content { number title } } }`);
  const failing = issues.content.find((one) => one.title.startsWith('The nightly billing export'));
  const tall = { width: 1440, height: 1100 };

  return [
    { name: 'issue-projects', path: `/workspace/${ws}/issues/projects`, waitFor: '[data-testid="projects-list"]' },
    board && { name: 'issue-board', path: `/workspace/${ws}/issues/boards?board=${board.id}`, waitFor: '[data-board-card]' },
    rule && failing && {
      name: 'issue-automation',
      path: `/workspace/${ws}/issues/projects/${desk.id}?tab=automation&rule=${rule.id}`,
      waitFor: '[data-testid="automation-editor"]',
      viewport: tall,
      prepare: async (page) => {
        await page.locator('[data-condition-row]').first().waitFor({ timeout: 15_000 });
        // The test beside it, run on an issue the rule is about: what it would do, and nothing done.
        await page.getByLabel('Issue number').fill(String(failing.number));
        await page.getByRole('button', { name: `Test on #${failing.number}` }).click();
        await page.getByText('The conditions hold. These would be done:').waitFor({ timeout: 15_000 });
        await page.waitForTimeout(400);
      },
    },
  ];
}
