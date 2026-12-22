/**
 * A board of a check's own, with three issues on it: one an agent's, one the signed-in person's, one nobody's.
 *
 * A board is made on purpose now and a workspace starts with none, so a check that reads one off the menu finds
 * nothing to look at on a fresh installation. Answers the board's id and a `remove` that takes everything back.
 */
export async function aBoard(graphql, workspace, user) {
  const marker = `zz-board-${Date.now()}`;
  const agents = (await graphql('query ($w: ID!) { workspaceAgents(workspaceId: $w, page: 0, size: 5) { content { id name } } }', { w: workspace })).workspaceAgents.content;
  const issues = [];
  for (const [title, assignee] of [
    ['Printer jams on Tuesdays', agents[0] ? { assigneeKind: 'AGENT', assigneeId: agents[0].id } : {}],
    ['Invoices arrive twice', user ? { assigneeKind: 'USER', assigneeId: user } : {}],
    ['Coffee machine offline', {}],
  ]) {
    issues.push((await graphql('mutation ($i: IssueInput!) { createIssue(input: $i) { id number } }', { i: { workspaceId: workspace, title: `${title}`, labels: [marker], ...assignee } })).createIssue);
  }
  const project = (await graphql('query ($w: ID!) { issueProjects(workspaceId: $w) { id } }', { w: workspace })).issueProjects[0];
  const board = (await graphql('mutation ($w: ID!, $n: String!, $q: String!, $p: ID) { createIssueBoard(workspaceId: $w, name: $n, query: $q, projectId: $p) { id } }', {
    w: workspace, n: marker, q: `labels = ${marker}`, p: project.id,
  })).createIssueBoard;
  return {
    id: board.id,
    issues,
    async remove() {
      await graphql('mutation ($id: ID!) { deleteIssueBoard(id: $id) }', { id: board.id }).catch(() => undefined);
      for (const one of issues) await graphql('mutation ($id: ID!) { deleteIssue(id: $id) }', { id: one.id }).catch(() => undefined);
    },
  };
}
