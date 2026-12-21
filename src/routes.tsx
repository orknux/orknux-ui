import { lazy, type ComponentType, type ReactNode } from 'react';
import { matchRoutes } from 'react-router-dom';

import type { SessionUser } from './api/session';
import { PAGES, moduleAt, switchedOffAt, type PagePath } from './navigation';
import { modulesOffNow } from './session/modules';

/**
 * A page's code, fetched the first time somebody opens it rather than with the
 * whole application.
 *
 * Every page used to be in one eleven-megabyte script - the workflow editor,
 * Monaco, the document editor, the PDF reader - which a phone downloaded and
 * parsed in full before it drew the sign-in form. Each page is now a chunk of
 * its own, and what it alone uses comes with it.
 *
 * `preload` starts the fetch without rendering anything, so the page somebody
 * arrived at is fetched alongside the session check rather than after it (see
 * [preloadPage]); asking twice is the same fetch.
 */
// `any`: whatever props the page takes, which are checked where it is drawn.
function lazyPage<M extends Record<K, ComponentType<any>>, K extends keyof M>(load: () => Promise<M>, name: K) {
  let loading: Promise<M> | undefined;
  const preload = () => (loading ??= load());
  return Object.assign(
    lazy(() => preload().then((module) => ({ default: module[name] }))),
    { preload },
  );
}

const AdminAuditPage = lazyPage(() => import('./pages/admin/AdminAuditPage'), 'AdminAuditPage');
const AdminMcpPage = lazyPage(() => import('./pages/admin/AdminMcpPage'), 'AdminMcpPage');
const AdminDoctorPage = lazyPage(() => import('./pages/admin/AdminDoctorPage'), 'AdminDoctorPage');
const AdminIntegrationsPage = lazyPage(() => import('./pages/admin/AdminIntegrationsPage'), 'AdminIntegrationsPage');
const AdminLibrariesPage = lazyPage(() => import('./pages/admin/AdminLibrariesPage'), 'AdminLibrariesPage');
const PluginPageView = lazyPage(() => import('./pages/PluginPageView'), 'PluginPageView');
const AdminFileSecretsPage = lazyPage(() => import('./pages/admin/AdminFileSecretsPage'), 'AdminFileSecretsPage');
const AdminReportsPage = lazyPage(() => import('./pages/admin/AdminReportsPage'), 'AdminReportsPage');
const AdminClientsPage = lazyPage(() => import('./pages/admin/AdminClientsPage'), 'AdminClientsPage');
const AdminMonitoringPage = lazyPage(() => import('./pages/admin/AdminMonitoringPage'), 'AdminMonitoringPage');
const AdminCertificatePage = lazyPage(() => import('./pages/admin/AdminCertificatePage'), 'AdminCertificatePage');
const AdminNetworkingPage = lazyPage(() => import('./pages/admin/AdminNetworkingPage'), 'AdminNetworkingPage');
const AdminBoxPage = lazyPage(() => import('./pages/admin/AdminBoxPage'), 'AdminBoxPage');
const AdminBoxesPage = lazyPage(() => import('./pages/admin/AdminBoxesPage'), 'AdminBoxesPage');
const AdminRecipePage = lazyPage(() => import('./pages/admin/AdminRecipePage'), 'AdminRecipePage');
const AdminRecipesPage = lazyPage(() => import('./pages/admin/AdminRecipesPage'), 'AdminRecipesPage');
const AdminUpdatesPage = lazyPage(() => import('./pages/admin/AdminUpdatesPage'), 'AdminUpdatesPage');
const AdminTemplatePage = lazyPage(() => import('./pages/admin/AdminTemplatePage'), 'AdminTemplatePage');
const AdminTemplatesPage = lazyPage(() => import('./pages/admin/AdminTemplatesPage'), 'AdminTemplatesPage');
const AdminPage = lazyPage(() => import('./pages/admin/AdminPage'), 'AdminPage');
const AdminPluginsPage = lazyPage(() => import('./pages/admin/AdminPluginsPage'), 'AdminPluginsPage');
const AdminRolesPage = lazyPage(() => import('./pages/admin/AdminRolesPage'), 'AdminRolesPage');
const AdminUserPage = lazyPage(() => import('./pages/admin/AdminUserPage'), 'AdminUserPage');
const WorkspaceIssuePage = lazyPage(() => import('./pages/workspace/WorkspaceIssuePage'), 'WorkspaceIssuePage');
const WorkspaceIssuesPage = lazyPage(() => import('./pages/workspace/WorkspaceIssuesPage'), 'WorkspaceIssuesPage');
const ProjectPage = lazyPage(() => import('./pages/workspace/ProjectPage'), 'ProjectPage');
const ProjectsPage = lazyPage(() => import('./pages/workspace/ProjectsPage'), 'ProjectsPage');
const WorkspaceBoardsPage = lazyPage(() => import('./pages/workspace/WorkspaceBoardsPage'), 'WorkspaceBoardsPage');
const AdminUsersPage = lazyPage(() => import('./pages/admin/AdminUsersPage'), 'AdminUsersPage');
const AdminSettingsPage = lazyPage(() => import('./pages/admin/AdminSettingsPage'), 'AdminSettingsPage');
const ActionSettingsPage = lazyPage(() => import('./pages/workspace/ActionSettingsPage'), 'ActionSettingsPage');
const AdminWorkspaceSettingsPage = lazyPage(() => import('./pages/workspace-settings/WorkspaceSettingsPage'), 'WorkspaceSettingsPage');
const AgentSettingsPage = lazyPage(() => import('./pages/workspace/AgentSettingsPage'), 'AgentSettingsPage');
const AgentsPage = lazyPage(() => import('./pages/workspace/AgentsPage'), 'AgentsPage');
const ChatPage = lazyPage(() => import('./pages/chat/ChatPage'), 'ChatPage');
const ConditionSettingsPage = lazyPage(() => import('./pages/workspace/ConditionSettingsPage'), 'ConditionSettingsPage');
const ConnectionSettingsPage = lazyPage(() => import('./pages/workspace/ConnectionSettingsPage'), 'ConnectionSettingsPage');
const DocsPage = lazyPage(() => import('./pages/docs/DocsPage'), 'DocsPage');
const ExecutionDetailPage = lazyPage(() => import('./pages/workspace/ExecutionDetailPage'), 'ExecutionDetailPage');
const ArtifactContentPage = lazyPage(() => import('./pages/workspace/ArtifactContentPage'), 'ArtifactContentPage');
const WorkspaceArtifactsPage = lazyPage(() => import('./pages/workspace/WorkspaceArtifactsPage'), 'WorkspaceArtifactsPage');
const DesignImagesPage = lazyPage(() => import('./pages/design/DesignImagesPage'), 'DesignImagesPage');
const ResearchPage = lazyPage(() => import('./pages/analysis/ResearchPage'), 'ResearchPage');
const ResearchDetailPage = lazyPage(() => import('./pages/analysis/ResearchDetailPage'), 'ResearchDetailPage');
const DiagramsPage = lazyPage(() => import('./pages/explore/DiagramsPage'), 'DiagramsPage');
const FeedsPage = lazyPage(() => import('./pages/explore/FeedsPage'), 'FeedsPage');
const DiagramEditorRoute = lazyPage(() => import('./pages/explore/DiagramEditorPage'), 'DiagramEditorRoute');
const DiagramSettingsPage = lazyPage(() => import('./pages/explore/DiagramSettingsPage'), 'DiagramSettingsPage');
const DesignImageEditorRoute = lazyPage(() => import('./pages/design/DesignImageEditorPage'), 'DesignImageEditorRoute');
const DesignVideosPage = lazyPage(() => import('./pages/design/DesignVideosPage'), 'DesignVideosPage');
const DesignVideoEditorRoute = lazyPage(() => import('./pages/design/DesignVideoEditorPage'), 'DesignVideoEditorRoute');
const DesignWireframesPage = lazyPage(() => import('./pages/design/DesignWireframesPage'), 'DesignWireframesPage');
const DesignDocumentsPage = lazyPage(() => import('./pages/design/DesignDocumentsPage'), 'DesignDocumentsPage');
const DocumentEditorRoute = lazyPage(() => import('./pages/design/DocumentEditorPage'), 'DocumentEditorRoute');
const DocumentViewRoute = lazyPage(() => import('./pages/design/DocumentViewPage'), 'DocumentViewRoute');
const WireframeEditorRoute = lazyPage(() => import('./pages/design/WireframeEditorPage'), 'WireframeEditorRoute');
const DesignSheetsPage = lazyPage(() => import('./pages/design/DesignSheetsPage'), 'DesignSheetsPage');
const SheetEditorRoute = lazyPage(() => import('./pages/design/SheetEditorPage'), 'SheetEditorRoute');
const ExecutionsPage = lazyPage(() => import('./pages/workspace/ExecutionsPage'), 'ExecutionsPage');
const FunctionEditorPage = lazyPage(() => import('./pages/workspace/FunctionEditorPage'), 'FunctionEditorPage');
const McpServerSettingsPage = lazyPage(() => import('./pages/workspace/McpServerSettingsPage'), 'McpServerSettingsPage');
const MemoryEditorPage = lazyPage(() => import('./pages/workspace/MemoryEditorPage'), 'MemoryEditorPage');
const ModelSettingsPage = lazyPage(() => import('./pages/workspace/ModelSettingsPage'), 'ModelSettingsPage');
const NoWorkspacesPage = lazyPage(() => import('./pages/no-workspaces/NoWorkspacesPage'), 'NoWorkspacesPage');
const ObjectEditorPage = lazyPage(() => import('./pages/workspace/ObjectEditorPage'), 'ObjectEditorPage');
const PreferencesPage = lazyPage(() => import('./pages/preferences/PreferencesPage'), 'PreferencesPage');
const SlackLinkPage = lazyPage(() => import('./pages/preferences/SlackLinkPage'), 'SlackLinkPage');
const SlackLinkAcceptPage = lazyPage(() => import('./pages/preferences/SlackLinkAcceptPage'), 'SlackLinkAcceptPage');
const ProviderSettingsPage = lazyPage(() => import('./pages/workspace/ProviderSettingsPage'), 'ProviderSettingsPage');
const SessionDetailPage = lazyPage(() => import('./pages/workspace/SessionDetailPage'), 'SessionDetailPage');
const SkillEditorPage = lazyPage(() => import('./pages/workspace/SkillEditorPage'), 'SkillEditorPage');
const ToolEditorPage = lazyPage(() => import('./pages/workspace/ToolEditorPage'), 'ToolEditorPage');
const TriggerSettingsPage = lazyPage(() => import('./pages/workspace/TriggerSettingsPage'), 'TriggerSettingsPage');
const WorkflowEditorPage = lazyPage(() => import('./pages/workspace/WorkflowEditorPage'), 'WorkflowEditorPage');
const WorkflowSettingsPage = lazyPage(() => import('./pages/workspace/WorkflowSettingsPage'), 'WorkflowSettingsPage');
const WorkspaceActionsPage = lazyPage(() => import('./pages/workspace/WorkspaceActionsPage'), 'WorkspaceActionsPage');
const WorkspaceAuditPage = lazyPage(() => import('./pages/workspace/WorkspaceAuditPage'), 'WorkspaceAuditPage');
const WorkspaceRecycleBinPage = lazyPage(() => import('./pages/workspace/WorkspaceRecycleBinPage'), 'WorkspaceRecycleBinPage');
const WorkspaceMcpPage = lazyPage(() => import('./pages/workspace/WorkspaceMcpPage'), 'WorkspaceMcpPage');
const WorkspaceConditionsPage = lazyPage(() => import('./pages/workspace/WorkspaceConditionsPage'), 'WorkspaceConditionsPage');
const WorkspaceFunctionsPage = lazyPage(() => import('./pages/workspace/WorkspaceFunctionsPage'), 'WorkspaceFunctionsPage');
const WorkspaceIntegrationsPage = lazyPage(() => import('./pages/workspace/WorkspaceIntegrationsPage'), 'WorkspaceIntegrationsPage');
const WorkspaceMemoryPage = lazyPage(() => import('./pages/workspace/WorkspaceMemoryPage'), 'WorkspaceMemoryPage');
const WorkspaceModelsPage = lazyPage(() => import('./pages/workspace/WorkspaceModelsPage'), 'WorkspaceModelsPage');
const WorkspaceObjectsPage = lazyPage(() => import('./pages/workspace/WorkspaceObjectsPage'), 'WorkspaceObjectsPage');
const WorkspaceSettingsPage = lazyPage(() => import('./pages/workspace/WorkspaceSettingsPage'), 'WorkspaceSettingsPage');
const WorkspaceSessionsPage = lazyPage(() => import('./pages/workspace/WorkspaceSessionsPage'), 'WorkspaceSessionsPage');
const WorkspaceWatchersPage = lazyPage(() => import('./pages/workspace/WorkspaceWatchersPage'), 'WorkspaceWatchersPage');
const WorkspaceSchedulesPage = lazyPage(() => import('./pages/workspace/WorkspaceSchedulesPage'), 'WorkspaceSchedulesPage');
const WorkspaceTasksPage = lazyPage(() => import('./pages/workspace/WorkspaceTasksPage'), 'WorkspaceTasksPage');
const TaskPage = lazyPage(() => import('./pages/workspace/TaskPage'), 'TaskPage');
const WorkspaceSkillsPage = lazyPage(() => import('./pages/workspace/WorkspaceSkillsPage'), 'WorkspaceSkillsPage');
const WorkspaceBoxesPage = lazyPage(() => import('./pages/workspace/WorkspaceBoxesPage'), 'WorkspaceBoxesPage');
const WorkspaceBoxPage = lazyPage(() => import('./pages/workspace/WorkspaceBoxPage'), 'WorkspaceBoxPage');
const WorkspaceRecipesPage = lazyPage(() => import('./pages/workspace/WorkspaceRecipesPage'), 'WorkspaceRecipesPage');
const WorkspaceRecipePage = lazyPage(() => import('./pages/workspace/WorkspaceRecipesPage'), 'WorkspaceRecipePage');
const WorkspaceToolsPage = lazyPage(() => import('./pages/workspace/WorkspaceToolsPage'), 'WorkspaceToolsPage');
const WorkspaceTriggersPage = lazyPage(() => import('./pages/workspace/WorkspaceTriggersPage'), 'WorkspaceTriggersPage');
const WorkspacePluginsPage = lazyPage(() => import('./pages/workspace/WorkspacePluginsPage'), 'WorkspacePluginsPage');
const WorkspaceVariablesPage = lazyPage(() => import('./pages/workspace/WorkspaceVariablesPage'), 'WorkspaceVariablesPage');
const WorkspaceWorkflowsPage = lazyPage(() => import('./pages/workspace/WorkspaceWorkflowsPage'), 'WorkspaceWorkflowsPage');

/** What a page needs to render: who is signed in, and how they sign out. */
export type PageElement = ((session: SessionUser, onSignOut: () => void) => ReactNode) & {
  /** Fetches the page's code without drawing it. */
  preload: () => Promise<unknown>;
};

type PageProps = { session: SessionUser; onSignOut: () => void };

/** The element for a page that takes the session and the sign-out, as nearly every page does. */
function page(Page: ComponentType<PageProps> & { preload: () => Promise<unknown> }): PageElement {
  return Object.assign((session: SessionUser, onSignOut: () => void) => <Page session={session} onSignOut={onSignOut} />, {
    preload: Page.preload,
  });
}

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
  '/workspace/:workspaceId': page(WorkspaceWorkflowsPage),
  '/workspace/:workspaceId/executions': page(ExecutionsPage),
  '/workspace/:workspaceId/triggers': page(WorkspaceTriggersPage),
  '/workspace/:workspaceId/actions': page(WorkspaceActionsPage),
  '/workspace/:workspaceId/conditions': page(WorkspaceConditionsPage),
  '/workspace/:workspaceId/issues': page(WorkspaceIssuesPage),
  '/workspace/:workspaceId/issues/boards': page(WorkspaceBoardsPage),
  '/workspace/:workspaceId/issues/projects': page(ProjectsPage),
  /* Before the one with an id in it: `new` is a page, not a project called new. */
  '/workspace/:workspaceId/issues/projects/new': page(ProjectsPage),
  '/workspace/:workspaceId/issues/projects/:projectId': page(ProjectPage),
  /* Before the one with an id in it: `new` is a page, not an issue called new. */
  '/workspace/:workspaceId/issues/new': page(WorkspaceIssuePage),
  '/workspace/:workspaceId/issues/:number': page(WorkspaceIssuePage),
  '/workspace/:workspaceId/functions': page(WorkspaceFunctionsPage),
  '/workspace/:workspaceId/agents': page(AgentsPage),
  '/workspace/:workspaceId/objects': page(WorkspaceObjectsPage),
  '/workspace/:workspaceId/artifacts': page(WorkspaceArtifactsPage),
  '/workspace/:workspaceId/explore/research': page(ResearchPage),
  '/workspace/:workspaceId/explore/research/:researchId': page(ResearchDetailPage),
  '/workspace/:workspaceId/explore/diagrams': page(DiagramsPage),
  // Keyed on the diagram inside, so moving to another starts its editor afresh rather than carrying this one's drawing.
  '/workspace/:workspaceId/explore/diagrams/:diagramId': page(DiagramEditorRoute),
  '/workspace/:workspaceId/explore/diagrams/:diagramId/settings': page(DiagramSettingsPage),
  '/workspace/:workspaceId/explore/feeds': page(FeedsPage),
  '/workspace/:workspaceId/design/images': page(DesignImagesPage),
  '/workspace/:workspaceId/design/images/:artifactId': page(DesignImagesPage),
  // One instance across the editor's own moves between these two, renewed where somebody arrives at New; see DesignImageEditorRoute.
  '/workspace/:workspaceId/design/images/new': page(DesignImageEditorRoute),
  '/workspace/:workspaceId/design/images/:artifactId/edit': page(DesignImageEditorRoute),
  '/workspace/:workspaceId/design/videos': page(DesignVideosPage),
  '/workspace/:workspaceId/design/videos/new': page(DesignVideoEditorRoute),
  '/workspace/:workspaceId/design/videos/:videoId': page(DesignVideoEditorRoute),
  '/workspace/:workspaceId/design/wireframes': page(DesignWireframesPage),
  '/workspace/:workspaceId/design/documents': page(DesignDocumentsPage),
  '/workspace/:workspaceId/design/sheets': page(DesignSheetsPage),
  // Keyed on the sheet, so moving to another starts its editor afresh.
  '/workspace/:workspaceId/design/sheets/:sheetId': page(SheetEditorRoute),
  // Keyed on the document, so moving to another starts its editor afresh rather than carrying this one's pages.
  '/workspace/:workspaceId/design/documents/:documentId': page(DocumentEditorRoute),
  '/workspace/:workspaceId/design/documents/:documentId/view': page(DocumentViewRoute),
  // Keyed on the wireframe, so moving to another starts its editor afresh rather than carrying this one's drawing.
  '/workspace/:workspaceId/design/wireframes/:wireframeId': page(WireframeEditorRoute),
  /*
   * The same page, opened at one artifact.
   *
   * A picture opened in the viewer was a state the address knew nothing about,
   * so there was no way to send somebody "this one" - and the back button
   * left the page rather than closing what was open. The id is the one the
   * list gives, which says which table it came from.
   */
  '/workspace/:workspaceId/artifacts/:artifactId': page(WorkspaceArtifactsPage),
  // The artifact alone, at an address that outlives each replacement of it.
  '/workspace/:workspaceId/artifacts/:artifactId/content': page(ArtifactContentPage),
  '/workspace/:workspaceId/variables': page(WorkspaceVariablesPage),
  '/workspace/:workspaceId/plugins': page(WorkspacePluginsPage),
  '/workspace/:workspaceId/memory': page(WorkspaceMemoryPage),
  '/workspace/:workspaceId/boxes': page(WorkspaceBoxesPage),
  /* Before the one with an id in it: `recipes` is a tab, not a box called recipes. */
  '/workspace/:workspaceId/boxes/recipes': page(WorkspaceRecipesPage),
  '/workspace/:workspaceId/boxes/recipes/:recipeId': page(WorkspaceRecipePage),
  '/workspace/:workspaceId/boxes/:boxId': page(WorkspaceBoxPage),
  '/workspace/:workspaceId/skills': page(WorkspaceSkillsPage),
  '/workspace/:workspaceId/tools': page(WorkspaceToolsPage),
  '/workspace/:workspaceId/sessions': page(WorkspaceSessionsPage),
  '/workspace/:workspaceId/watchers': page(WorkspaceWatchersPage),
  '/workspace/:workspaceId/schedules': page(WorkspaceSchedulesPage),
  '/workspace/:workspaceId/tasks': page(WorkspaceTasksPage),
  '/workspace/:workspaceId/models': page(WorkspaceModelsPage),
  '/workspace/:workspaceId/integrations': page(WorkspaceIntegrationsPage),
  '/workspace/:workspaceId/audit': page(WorkspaceAuditPage),
  '/workspace/:workspaceId/recycle-bin': page(WorkspaceRecycleBinPage),
  '/workspace/:workspaceId/mcp': page(WorkspaceMcpPage),
  '/workspace/:workspaceId/settings': page(WorkspaceSettingsPage),
  '/workspace/:workspaceId/executions/:executionId': page(ExecutionDetailPage),
  /* Before the one with an id in it: `new` is a page, not an action called new. */
  '/workspace/:workspaceId/actions/new': page(ActionSettingsPage),
  '/workspace/:workspaceId/actions/:actionId': page(ActionSettingsPage),
  '/workspace/:workspaceId/functions/new': page(FunctionEditorPage),
  '/workspace/:workspaceId/functions/:functionId': page(FunctionEditorPage),
  /* Before the one with an id in it: `new` is a page, not a condition called new. */
  '/workspace/:workspaceId/conditions/new': page(ConditionSettingsPage),
  '/workspace/:workspaceId/conditions/:conditionId': page(ConditionSettingsPage),
  '/workspace/:workspaceId/triggers/:triggerId': page(TriggerSettingsPage),
  '/workspace/:workspaceId/integrations/servers/:serverId': page(McpServerSettingsPage),
  '/workspace/:workspaceId/integrations/connections/:connectionId': page(ConnectionSettingsPage),
  '/workspace/:workspaceId/tools/:toolId': page(ToolEditorPage),
  '/workspace/:workspaceId/objects/:objectId': page(ObjectEditorPage),
  '/workspace/:workspaceId/skills/:skillId': page(SkillEditorPage),
  '/workspace/:workspaceId/models/providers/new': page(ProviderSettingsPage),
  '/workspace/:workspaceId/models/providers/:providerId': page(ProviderSettingsPage),
  '/workspace/:workspaceId/models/:modelId': page(ModelSettingsPage),
  '/workspace/:workspaceId/agents/:agentId/settings': page(AgentSettingsPage),
  '/workspace/:workspaceId/workflows/:workflowId/editor': page(WorkflowEditorPage),
  '/workspace/:workspaceId/workflows/:workflowId/settings': page(WorkflowSettingsPage),
  '/workspace/:workspaceId/memory/new': page(MemoryEditorPage),
  '/workspace/:workspaceId/memory/:memoryId': page(MemoryEditorPage),
  '/workspace/:workspaceId/sessions/:sessionId': page(SessionDetailPage),
  '/workspace/:workspaceId/tasks/:taskId': page(TaskPage),
  '/chat': page(ChatPage),
  '/chat/:chatId': page(ChatPage),
  '/chat/group/:groupId': page(ChatPage),
  '/docs': page(DocsPage),
  '/docs/:page': page(DocsPage),
  '/admin': page(AdminPage),
  '/admin/audit': page(AdminAuditPage),
  '/admin/mcp': page(AdminMcpPage),
  '/admin/integrations': page(AdminIntegrationsPage),
  '/admin/plugins': page(AdminPluginsPage),
  '/admin/libraries': page(AdminLibrariesPage),
  '/admin/external-secrets': page(AdminFileSecretsPage),
  '/admin/plugin-pages/:plugin/:page': page(PluginPageView),
  '/workspace/:workspaceId/plugin-pages/:perspective/:plugin/:page': page(PluginPageView),
  '/admin/templates': page(AdminTemplatesPage),
  /* Before the one with an id in it: `new` is a page, not a template called new. */
  '/admin/templates/new': page(AdminTemplatePage),
  '/admin/templates/:templateId': page(AdminTemplatePage),
  /*
   * One page for adding and for editing. `new` is not an id and is the one
   * route that is not: the two want the same fields and the same explanation of
   * what pasting an authority means, and two screens saying it would be two to
   * keep in step.
   */
  '/admin/networking/certificates/:certificateId': page(AdminCertificatePage),
  '/admin/networking': page(AdminNetworkingPage),
  '/admin/boxes': page(AdminBoxesPage),
  /* Before the one with an id in it: `new` is a page, not a box called new. */
  '/admin/boxes/new': page(AdminBoxPage),
  '/admin/boxes/:boxId': page(AdminBoxPage),
  '/admin/recipes': page(AdminRecipesPage),
  '/admin/recipes/:recipeId': page(AdminRecipePage),
  '/admin/roles': page(AdminRolesPage),
  '/admin/users': page(AdminUsersPage),
  /* Before the one with an id in it: `new` is a page, not a user called new. */
  '/admin/users/new': page(AdminUserPage),
  '/admin/users/:userId': page(AdminUserPage),
  '/admin/monitoring': page(AdminMonitoringPage),
  '/admin/reports': page(AdminReportsPage),
  '/admin/clients': page(AdminClientsPage),
  '/admin/doctor': page(AdminDoctorPage),
  '/admin/updates': page(AdminUpdatesPage),
  '/admin/settings': page(AdminSettingsPage),
  '/admin/workspaces/:workspaceId/settings': page(AdminWorkspaceSettingsPage),
  '/preferences': page(PreferencesPage),
  '/link/slack': page(SlackLinkPage),
  /* A Link button's landing: the one-time link is after the `#`. */
  '/link/slack/accept': page(SlackLinkAcceptPage),
  '/no-workspaces': page(NoWorkspacesPage),
};

const ROUTES = PAGES.map((one) => ({ path: one.path }));

/**
 * Starts fetching the code of the page at this address, if it is one, without
 * waiting for the session to be read first. The page cannot be drawn until it
 * has been, but there is no reason for its download to queue behind that.
 */
export function preloadPage(pathname: string): void {
  const path = matchRoutes(ROUTES, pathname)?.[0]?.route.path as PagePath | undefined;
  if (path === undefined) return;
  const preload = () => void PAGE_ELEMENTS[path].preload().catch(() => undefined);
  /*
   * A page that is a module waits to hear that it is on (Orknux Modular): the
   * code of a page switched off in Admin -> Settings -> Modules is never
   * fetched for somebody it is off for. One small request ahead of the chunk,
   * asked alongside the session; nobody signed in means no answer, and the
   * page is fetched when it is drawn instead.
   */
  if (moduleAt(path) === undefined) {
    preload();
    return;
  }
  void modulesOffNow()
    .then((off) => {
      if (!switchedOffAt(path, off)) preload();
    })
    .catch(() => undefined);
}
