/**
 * What the Issues chapter photographs that the core seed does not hold (#97): a second project, a board over the
 * desk's issues, and rules that run when something happens to one of them.
 *
 * No rule is fired: the rules are made last, after the issues, and the page's own test sends nothing.
 */
export async function seed(ctx) {
  const { gql, ws, log } = ctx;
  const { issueProjects } = await gql('query($ws: ID!) { issueProjects(workspaceId: $ws) { id key name } }', { ws });
  const desk = issueProjects[0];
  await gql('mutation($id: ID!, $input: IssueProjectInput!) { updateIssueProject(id: $id, input: $input) { id } }', {
    id: desk.id,
    input: { description: 'What the support desk itself runs on: the export, the rota, the Slack agent.' },
  });
  await gql('mutation($ws: ID!, $input: IssueProjectInput!) { createIssueProject(workspaceId: $ws, input: $input) { id } }', {
    ws,
    input: { name: 'Customer portal', key: 'WEB', description: 'The site customers sign in to.' },
  });
  await gql('mutation($ws: ID!, $name: String!, $query: String!, $project: ID) { createIssueBoard(workspaceId: $ws, name: $name, query: $query, projectId: $project) { id } }', {
    ws, name: 'The desk', query: 'ORDER BY updated DESC', project: desk.id,
  });

  const rule = (input) => gql('mutation($project: ID!, $input: IssueAutomationInput!) { createIssueAutomation(projectId: $project, input: $input) { id } }', { project: desk.id, input });
  await rule({
    name: 'Page the on-call for a P1',
    enabled: true,
    trigger: { kind: 'issue_created' },
    conditions: 'labels = p1 AND (labels = escalation OR labels = billing)',
    actions: [{ kind: 'run_action', action: 'Page the on-call' }],
  });
  await rule({
    name: 'Tell the status page when it is fixed',
    enabled: true,
    trigger: { kind: 'status_changed', to: 'CLOSED' },
    conditions: 'labels = p1',
    actions: [{
      kind: 'send_http', method: 'POST', url: 'https://status.northwind.example/hooks/resolved',
      body: '{"incident": "{{issue.number}}", "text": "{{issue.title}} is fixed"}',
    }],
  });
  await rule({
    name: 'Look again when a customer answers',
    enabled: false,
    trigger: { kind: 'comment_added', by: 'person' },
    actions: [{ kind: 'run_workflow', workflow: 'Escalate before the target is missed' }],
  });
  log('h-issues: 2 projects, a board, 3 rules');
}
