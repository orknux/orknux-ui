import type { ReactNode } from 'react';

import type { SessionUser } from './api/session';
import type { PagePath } from './navigation';
import { AdminAuditPage } from './pages/admin/AdminAuditPage';
import { AdminMcpPage } from './pages/admin/AdminMcpPage';
import { AdminDoctorPage } from './pages/admin/AdminDoctorPage';
import { AdminIntegrationsPage } from './pages/admin/AdminIntegrationsPage';
import { AdminLibrariesPage } from './pages/admin/AdminLibrariesPage';
import { AdminReportsPage } from './pages/admin/AdminReportsPage';
import { AdminClientsPage } from './pages/admin/AdminClientsPage';
import { AdminMonitoringPage } from './pages/admin/AdminMonitoringPage';
import { AdminCertificatePage } from './pages/admin/AdminCertificatePage';
import { AdminNetworkingPage } from './pages/admin/AdminNetworkingPage';
import { AdminBoxPage } from './pages/admin/AdminBoxPage';
import { AdminBoxesPage } from './pages/admin/AdminBoxesPage';
import { AdminRecipePage } from './pages/admin/AdminRecipePage';
import { AdminRecipesPage } from './pages/admin/AdminRecipesPage';
import { AdminUpdatesPage } from './pages/admin/AdminUpdatesPage';
import { AdminTemplatePage } from './pages/admin/AdminTemplatePage';
import { AdminTemplatesPage } from './pages/admin/AdminTemplatesPage';
import { AdminPage } from './pages/admin/AdminPage';
import { AdminPluginsPage } from './pages/admin/AdminPluginsPage';
import { AdminRolesPage } from './pages/admin/AdminRolesPage';
import { AdminUserPage } from './pages/admin/AdminUserPage';
import { WorkspaceIssuePage } from './pages/workspace/WorkspaceIssuePage';
import { WorkspaceIssuesPage } from './pages/workspace/WorkspaceIssuesPage';
import { WorkspaceBoardsPage } from './pages/workspace/WorkspaceBoardsPage';
import { AdminUsersPage } from './pages/admin/AdminUsersPage';
import { AdminSettingsPage } from './pages/admin/AdminSettingsPage';
import { ActionSettingsPage } from './pages/workspace/ActionSettingsPage';
import { WorkspaceSettingsPage as AdminWorkspaceSettingsPage } from './pages/workspace-settings/WorkspaceSettingsPage';
import { AgentSettingsPage } from './pages/workspace/AgentSettingsPage';
import { AgentsPage } from './pages/workspace/AgentsPage';
import { ChatPage } from './pages/chat/ChatPage';
import { ConditionSettingsPage } from './pages/workspace/ConditionSettingsPage';
import { ConnectionSettingsPage } from './pages/workspace/ConnectionSettingsPage';
import { DocsPage } from './pages/docs/DocsPage';
import { ExecutionDetailPage } from './pages/workspace/ExecutionDetailPage';
import { ArtifactContentPage } from './pages/workspace/ArtifactContentPage';
import { WorkspaceArtifactsPage } from './pages/workspace/WorkspaceArtifactsPage';
import { DesignImagesPage } from './pages/design/DesignImagesPage';
import { ResearchPage } from './pages/analysis/ResearchPage';
import { ResearchDetailPage } from './pages/analysis/ResearchDetailPage';
import { DiagramsPage } from './pages/explore/DiagramsPage';
import { FeedsPage } from './pages/explore/FeedsPage';
import { DiagramEditorRoute } from './pages/explore/DiagramEditorPage';
import { DiagramSettingsPage } from './pages/explore/DiagramSettingsPage';
import { DesignImageEditorRoute } from './pages/design/DesignImageEditorPage';
import { DesignVideosPage } from './pages/design/DesignVideosPage';
import { DesignVideoEditorRoute } from './pages/design/DesignVideoEditorPage';
import { DesignWireframesPage } from './pages/design/DesignWireframesPage';
import { DesignDocumentsPage } from './pages/design/DesignDocumentsPage';
import { DocumentEditorRoute } from './pages/design/DocumentEditorPage';
import { DocumentViewRoute } from './pages/design/DocumentViewPage';
import { WireframeEditorRoute } from './pages/design/WireframeEditorPage';
import { DesignSheetsPage } from './pages/design/DesignSheetsPage';
import { SheetEditorRoute } from './pages/design/SheetEditorPage';
import { ExecutionsPage } from './pages/workspace/ExecutionsPage';
import { FunctionEditorPage } from './pages/workspace/FunctionEditorPage';
import { McpServerSettingsPage } from './pages/workspace/McpServerSettingsPage';
import { MemoryEditorPage } from './pages/workspace/MemoryEditorPage';
import { ModelSettingsPage } from './pages/workspace/ModelSettingsPage';
import { NoWorkspacesPage } from './pages/no-workspaces/NoWorkspacesPage';
import { ObjectEditorPage } from './pages/workspace/ObjectEditorPage';
import { PreferencesPage } from './pages/preferences/PreferencesPage';
import { ProviderSettingsPage } from './pages/workspace/ProviderSettingsPage';
import { SessionDetailPage } from './pages/workspace/SessionDetailPage';
import { SkillEditorPage } from './pages/workspace/SkillEditorPage';
import { ToolEditorPage } from './pages/workspace/ToolEditorPage';
import { TriggerSettingsPage } from './pages/workspace/TriggerSettingsPage';
import { WorkflowEditorPage } from './pages/workspace/WorkflowEditorPage';
import { WorkflowSettingsPage } from './pages/workspace/WorkflowSettingsPage';
import { WorkspaceActionsPage } from './pages/workspace/WorkspaceActionsPage';
import { WorkspaceAuditPage } from './pages/workspace/WorkspaceAuditPage';
import { WorkspaceRecycleBinPage } from './pages/workspace/WorkspaceRecycleBinPage';
import { WorkspaceMcpPage } from './pages/workspace/WorkspaceMcpPage';
import { WorkspaceConditionsPage } from './pages/workspace/WorkspaceConditionsPage';
import { WorkspaceFunctionsPage } from './pages/workspace/WorkspaceFunctionsPage';
import { WorkspaceIntegrationsPage } from './pages/workspace/WorkspaceIntegrationsPage';
import { WorkspaceMemoryPage } from './pages/workspace/WorkspaceMemoryPage';
import { WorkspaceModelsPage } from './pages/workspace/WorkspaceModelsPage';
import { WorkspaceObjectsPage } from './pages/workspace/WorkspaceObjectsPage';
import { WorkspaceSettingsPage } from './pages/workspace/WorkspaceSettingsPage';
import { WorkspaceSessionsPage } from './pages/workspace/WorkspaceSessionsPage';
import { WorkspaceWatchersPage } from './pages/workspace/WorkspaceWatchersPage';
import { WorkspaceSchedulesPage } from './pages/workspace/WorkspaceSchedulesPage';
import { WorkspaceTasksPage } from './pages/workspace/WorkspaceTasksPage';
import { TaskPage } from './pages/workspace/TaskPage';
import { WorkspaceSkillsPage } from './pages/workspace/WorkspaceSkillsPage';
import { WorkspaceToolsPage } from './pages/workspace/WorkspaceToolsPage';
import { WorkspaceTriggersPage } from './pages/workspace/WorkspaceTriggersPage';
import { WorkspacePluginsPage } from './pages/workspace/WorkspacePluginsPage';
import { WorkspaceVariablesPage } from './pages/workspace/WorkspaceVariablesPage';
import { WorkspaceWorkflowsPage } from './pages/workspace/WorkspaceWorkflowsPage';

/** What a page needs to render: who is signed in, and how they sign out. */
export type PageElement = (session: SessionUser, onSignOut: () => void) => ReactNode;

/**
 * What each page renders.
 *
 * Keyed by `PagePath`, which is derived from the registry in `navigation.ts` — so
 * this record must have an entry for every page and may have entries for nothing
 * else. Both directions are compile errors: a page added to the registry with no
 * element here does not build, and an element here with no registry entry does not
 * either.
 *
 * That is the point. A page used to be added by writing a route, and appearing in
 * Quick actions was a second, separate, forgettable step — which was duly forgotten twice.
 * Now the two halves cannot be written apart from each other.
 */
export const PAGE_ELEMENTS: Record<PagePath, PageElement> = {
  '/workspace/:workspaceId': (session, onSignOut) => <WorkspaceWorkflowsPage session={session} onSignOut={onSignOut} />,
  '/workspace/:workspaceId/executions': (session, onSignOut) => <ExecutionsPage session={session} onSignOut={onSignOut} />,
  '/workspace/:workspaceId/triggers': (session, onSignOut) => <WorkspaceTriggersPage session={session} onSignOut={onSignOut} />,
  '/workspace/:workspaceId/actions': (session, onSignOut) => <WorkspaceActionsPage session={session} onSignOut={onSignOut} />,
  '/workspace/:workspaceId/conditions': (session, onSignOut) => <WorkspaceConditionsPage session={session} onSignOut={onSignOut} />,
  '/workspace/:workspaceId/issues': (session, onSignOut) => <WorkspaceIssuesPage session={session} onSignOut={onSignOut} />,
  '/workspace/:workspaceId/issues/boards': (session, onSignOut) => <WorkspaceBoardsPage session={session} onSignOut={onSignOut} />,
  /* Before the one with an id in it: `new` is a page, not an issue called new. */
  '/workspace/:workspaceId/issues/new': (session, onSignOut) => <WorkspaceIssuePage session={session} onSignOut={onSignOut} />,
  '/workspace/:workspaceId/issues/:number': (session, onSignOut) => <WorkspaceIssuePage session={session} onSignOut={onSignOut} />,
  '/workspace/:workspaceId/functions': (session, onSignOut) => <WorkspaceFunctionsPage session={session} onSignOut={onSignOut} />,
  '/workspace/:workspaceId/agents': (session, onSignOut) => <AgentsPage session={session} onSignOut={onSignOut} />,
  '/workspace/:workspaceId/objects': (session, onSignOut) => <WorkspaceObjectsPage session={session} onSignOut={onSignOut} />,
  '/workspace/:workspaceId/artifacts': (session, onSignOut) => <WorkspaceArtifactsPage session={session} onSignOut={onSignOut} />,
  '/workspace/:workspaceId/explore/research': (session, onSignOut) => <ResearchPage session={session} onSignOut={onSignOut} />,
  '/workspace/:workspaceId/explore/research/:researchId': (session, onSignOut) => <ResearchDetailPage session={session} onSignOut={onSignOut} />,
  '/workspace/:workspaceId/explore/diagrams': (session, onSignOut) => <DiagramsPage session={session} onSignOut={onSignOut} />,
  // Keyed on the diagram inside, so moving to another starts its editor afresh rather than carrying this one's drawing.
  '/workspace/:workspaceId/explore/diagrams/:diagramId': (session, onSignOut) => <DiagramEditorRoute session={session} onSignOut={onSignOut} />,
  '/workspace/:workspaceId/explore/diagrams/:diagramId/settings': (session, onSignOut) => <DiagramSettingsPage session={session} onSignOut={onSignOut} />,
  '/workspace/:workspaceId/explore/feeds': (session, onSignOut) => <FeedsPage session={session} onSignOut={onSignOut} />,
  '/workspace/:workspaceId/design/images': (session, onSignOut) => <DesignImagesPage session={session} onSignOut={onSignOut} />,
  '/workspace/:workspaceId/design/images/:artifactId': (session, onSignOut) => <DesignImagesPage session={session} onSignOut={onSignOut} />,
  // One instance across the editor's own moves between these two, renewed where somebody arrives at New; see DesignImageEditorRoute.
  '/workspace/:workspaceId/design/images/new': (session, onSignOut) => <DesignImageEditorRoute session={session} onSignOut={onSignOut} />,
  '/workspace/:workspaceId/design/images/:artifactId/edit': (session, onSignOut) => <DesignImageEditorRoute session={session} onSignOut={onSignOut} />,
  '/workspace/:workspaceId/design/videos': (session, onSignOut) => <DesignVideosPage session={session} onSignOut={onSignOut} />,
  '/workspace/:workspaceId/design/videos/new': (session, onSignOut) => <DesignVideoEditorRoute session={session} onSignOut={onSignOut} />,
  '/workspace/:workspaceId/design/videos/:videoId': (session, onSignOut) => <DesignVideoEditorRoute session={session} onSignOut={onSignOut} />,
  '/workspace/:workspaceId/design/wireframes': (session, onSignOut) => <DesignWireframesPage session={session} onSignOut={onSignOut} />,
  '/workspace/:workspaceId/design/documents': (session, onSignOut) => <DesignDocumentsPage session={session} onSignOut={onSignOut} />,
  '/workspace/:workspaceId/design/sheets': (session, onSignOut) => <DesignSheetsPage session={session} onSignOut={onSignOut} />,
  // Keyed on the sheet, so moving to another starts its editor afresh.
  '/workspace/:workspaceId/design/sheets/:sheetId': (session, onSignOut) => <SheetEditorRoute session={session} onSignOut={onSignOut} />,
  // Keyed on the document, so moving to another starts its editor afresh rather than carrying this one's pages.
  '/workspace/:workspaceId/design/documents/:documentId': (session, onSignOut) => <DocumentEditorRoute session={session} onSignOut={onSignOut} />,
  '/workspace/:workspaceId/design/documents/:documentId/view': (session, onSignOut) => <DocumentViewRoute session={session} onSignOut={onSignOut} />,
  // Keyed on the wireframe, so moving to another starts its editor afresh rather than carrying this one's drawing.
  '/workspace/:workspaceId/design/wireframes/:wireframeId': (session, onSignOut) => <WireframeEditorRoute session={session} onSignOut={onSignOut} />,
  /*
   * The same page, opened at one artifact.
   *
   * A picture opened in the viewer was a state the address knew nothing about,
   * so there was no way to send somebody "this one" - and the back button
   * left the page rather than closing what was open. The id is the one the
   * list gives, which says which table it came from.
   */
  '/workspace/:workspaceId/artifacts/:artifactId': (session, onSignOut) => <WorkspaceArtifactsPage session={session} onSignOut={onSignOut} />,
  // The artifact alone, at an address that outlives each replacement of it.
  '/workspace/:workspaceId/artifacts/:artifactId/content': () => <ArtifactContentPage />,
  '/workspace/:workspaceId/variables': (session, onSignOut) => <WorkspaceVariablesPage session={session} onSignOut={onSignOut} />,
  '/workspace/:workspaceId/plugins': (session, onSignOut) => <WorkspacePluginsPage session={session} onSignOut={onSignOut} />,
  '/workspace/:workspaceId/memory': (session, onSignOut) => <WorkspaceMemoryPage session={session} onSignOut={onSignOut} />,
  '/workspace/:workspaceId/skills': (session, onSignOut) => <WorkspaceSkillsPage session={session} onSignOut={onSignOut} />,
  '/workspace/:workspaceId/tools': (session, onSignOut) => <WorkspaceToolsPage session={session} onSignOut={onSignOut} />,
  '/workspace/:workspaceId/sessions': (session, onSignOut) => <WorkspaceSessionsPage session={session} onSignOut={onSignOut} />,
  '/workspace/:workspaceId/watchers': (session, onSignOut) => <WorkspaceWatchersPage session={session} onSignOut={onSignOut} />,
  '/workspace/:workspaceId/schedules': (session, onSignOut) => <WorkspaceSchedulesPage session={session} onSignOut={onSignOut} />,
  '/workspace/:workspaceId/tasks': (session, onSignOut) => <WorkspaceTasksPage session={session} onSignOut={onSignOut} />,
  '/workspace/:workspaceId/models': (session, onSignOut) => <WorkspaceModelsPage session={session} onSignOut={onSignOut} />,
  '/workspace/:workspaceId/integrations': (session, onSignOut) => <WorkspaceIntegrationsPage session={session} onSignOut={onSignOut} />,
  '/workspace/:workspaceId/audit': (session, onSignOut) => <WorkspaceAuditPage session={session} onSignOut={onSignOut} />,
  '/workspace/:workspaceId/recycle-bin': (session, onSignOut) => <WorkspaceRecycleBinPage session={session} onSignOut={onSignOut} />,
  '/workspace/:workspaceId/mcp': (session, onSignOut) => <WorkspaceMcpPage session={session} onSignOut={onSignOut} />,
  '/workspace/:workspaceId/settings': (session, onSignOut) => <WorkspaceSettingsPage session={session} onSignOut={onSignOut} />,
  '/workspace/:workspaceId/executions/:executionId': (session, onSignOut) => <ExecutionDetailPage session={session} onSignOut={onSignOut} />,
  /* Before the one with an id in it: `new` is a page, not an action called new. */
  '/workspace/:workspaceId/actions/new': (session, onSignOut) => <ActionSettingsPage session={session} onSignOut={onSignOut} />,
  '/workspace/:workspaceId/actions/:actionId': (session, onSignOut) => <ActionSettingsPage session={session} onSignOut={onSignOut} />,
  '/workspace/:workspaceId/functions/new': (session, onSignOut) => <FunctionEditorPage session={session} onSignOut={onSignOut} />,
  '/workspace/:workspaceId/functions/:functionId': (session, onSignOut) => <FunctionEditorPage session={session} onSignOut={onSignOut} />,
  /* Before the one with an id in it: `new` is a page, not a condition called new. */
  '/workspace/:workspaceId/conditions/new': (session, onSignOut) => <ConditionSettingsPage session={session} onSignOut={onSignOut} />,
  '/workspace/:workspaceId/conditions/:conditionId': (session, onSignOut) => <ConditionSettingsPage session={session} onSignOut={onSignOut} />,
  '/workspace/:workspaceId/triggers/:triggerId': (session, onSignOut) => <TriggerSettingsPage session={session} onSignOut={onSignOut} />,
  '/workspace/:workspaceId/integrations/servers/:serverId': (session, onSignOut) => <McpServerSettingsPage session={session} onSignOut={onSignOut} />,
  '/workspace/:workspaceId/integrations/connections/:connectionId': (session, onSignOut) => <ConnectionSettingsPage session={session} onSignOut={onSignOut} />,
  '/workspace/:workspaceId/tools/:toolId': (session, onSignOut) => <ToolEditorPage session={session} onSignOut={onSignOut} />,
  '/workspace/:workspaceId/objects/:objectId': (session, onSignOut) => <ObjectEditorPage session={session} onSignOut={onSignOut} />,
  '/workspace/:workspaceId/skills/:skillId': (session, onSignOut) => <SkillEditorPage session={session} onSignOut={onSignOut} />,
  '/workspace/:workspaceId/models/providers/new': (session, onSignOut) => <ProviderSettingsPage session={session} onSignOut={onSignOut} />,
  '/workspace/:workspaceId/models/providers/:providerId': (session, onSignOut) => <ProviderSettingsPage session={session} onSignOut={onSignOut} />,
  '/workspace/:workspaceId/models/:modelId': (session, onSignOut) => <ModelSettingsPage session={session} onSignOut={onSignOut} />,
  '/workspace/:workspaceId/agents/:agentId/settings': (session, onSignOut) => <AgentSettingsPage session={session} onSignOut={onSignOut} />,
  '/workspace/:workspaceId/workflows/:workflowId/editor': (session, onSignOut) => <WorkflowEditorPage session={session} onSignOut={onSignOut} />,
  '/workspace/:workspaceId/workflows/:workflowId/settings': (session, onSignOut) => <WorkflowSettingsPage session={session} onSignOut={onSignOut} />,
  '/workspace/:workspaceId/memory/new': (session, onSignOut) => <MemoryEditorPage session={session} onSignOut={onSignOut} />,
  '/workspace/:workspaceId/memory/:memoryId': (session, onSignOut) => <MemoryEditorPage session={session} onSignOut={onSignOut} />,
  '/workspace/:workspaceId/sessions/:sessionId': (session, onSignOut) => <SessionDetailPage session={session} onSignOut={onSignOut} />,
  '/workspace/:workspaceId/tasks/:taskId': (session, onSignOut) => <TaskPage session={session} onSignOut={onSignOut} />,
  '/chat': (session, onSignOut) => <ChatPage session={session} onSignOut={onSignOut} />,
  '/chat/:chatId': (session, onSignOut) => <ChatPage session={session} onSignOut={onSignOut} />,
  '/chat/group/:groupId': (session, onSignOut) => <ChatPage session={session} onSignOut={onSignOut} />,
  '/docs': (session, onSignOut) => <DocsPage session={session} onSignOut={onSignOut} />,
  '/docs/:page': (session, onSignOut) => <DocsPage session={session} onSignOut={onSignOut} />,
  '/admin': (session, onSignOut) => <AdminPage session={session} onSignOut={onSignOut} />,
  '/admin/audit': (session, onSignOut) => <AdminAuditPage session={session} onSignOut={onSignOut} />,
  '/admin/mcp': (session, onSignOut) => <AdminMcpPage session={session} onSignOut={onSignOut} />,
  '/admin/integrations': (session, onSignOut) => <AdminIntegrationsPage session={session} onSignOut={onSignOut} />,
  '/admin/plugins': (session, onSignOut) => <AdminPluginsPage session={session} onSignOut={onSignOut} />,
  '/admin/libraries': (session, onSignOut) => <AdminLibrariesPage session={session} onSignOut={onSignOut} />,
  '/admin/templates': (session, onSignOut) => <AdminTemplatesPage session={session} onSignOut={onSignOut} />,
  /* Before the one with an id in it: `new` is a page, not a template called new. */
  '/admin/templates/new': (session, onSignOut) => <AdminTemplatePage session={session} onSignOut={onSignOut} />,
  '/admin/templates/:templateId': (session, onSignOut) => (
    <AdminTemplatePage session={session} onSignOut={onSignOut} />
  ),
  /*
   * One page for adding and for editing. `new` is not an id and is the one
   * route that is not: the two want the same fields and the same explanation of
   * what pasting an authority means, and two screens saying it would be two to
   * keep in step.
   */
  '/admin/networking/certificates/:certificateId': (session, onSignOut) => (
    <AdminCertificatePage session={session} onSignOut={onSignOut} />
  ),
  '/admin/networking': (session, onSignOut) => (
    <AdminNetworkingPage session={session} onSignOut={onSignOut} />
  ),
  '/admin/boxes': (session, onSignOut) => <AdminBoxesPage session={session} onSignOut={onSignOut} />,
  /* Before the one with an id in it: `new` is a page, not a box called new. */
  '/admin/boxes/new': (session, onSignOut) => <AdminBoxPage session={session} onSignOut={onSignOut} />,
  '/admin/boxes/:boxId': (session, onSignOut) => <AdminBoxPage session={session} onSignOut={onSignOut} />,
  '/admin/recipes': (session, onSignOut) => <AdminRecipesPage session={session} onSignOut={onSignOut} />,
  '/admin/recipes/:recipeId': (session, onSignOut) => <AdminRecipePage session={session} onSignOut={onSignOut} />,
  '/admin/roles': (session, onSignOut) => <AdminRolesPage session={session} onSignOut={onSignOut} />,
  '/admin/users': (session, onSignOut) => <AdminUsersPage session={session} onSignOut={onSignOut} />,
  /* Before the one with an id in it: `new` is a page, not a user called new. */
  '/admin/users/new': (session, onSignOut) => <AdminUserPage session={session} onSignOut={onSignOut} />,
  '/admin/users/:userId': (session, onSignOut) => <AdminUserPage session={session} onSignOut={onSignOut} />,
  '/admin/monitoring': (session, onSignOut) => <AdminMonitoringPage session={session} onSignOut={onSignOut} />,
  '/admin/reports': (session, onSignOut) => <AdminReportsPage session={session} onSignOut={onSignOut} />,
  '/admin/clients': (session, onSignOut) => <AdminClientsPage session={session} onSignOut={onSignOut} />,
  '/admin/doctor': (session, onSignOut) => <AdminDoctorPage session={session} onSignOut={onSignOut} />,
  '/admin/updates': (session, onSignOut) => <AdminUpdatesPage session={session} onSignOut={onSignOut} />,
  '/admin/settings': (session, onSignOut) => <AdminSettingsPage session={session} onSignOut={onSignOut} />,
  '/admin/workspaces/:workspaceId/settings': (session, onSignOut) => <AdminWorkspaceSettingsPage session={session} onSignOut={onSignOut} />,
  '/preferences': (session, onSignOut) => <PreferencesPage session={session} onSignOut={onSignOut} />,
  '/no-workspaces': (session, onSignOut) => <NoWorkspacesPage session={session} onSignOut={onSignOut} />,
};
