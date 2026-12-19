import { useParams } from 'react-router-dom';
import type { SessionUser } from '../../api/session';
import { AdminRecipePage } from '../admin/AdminRecipePage';
import { AdminRecipesPage } from '../admin/AdminRecipesPage';

interface Props {
  session: SessionUser;
  onSignOut?: () => void;
}

/**
 * A workspace's own recipes, under AI -> Boxes -> Recipes: the administrator's
 * pages, scoped to the workspace - its catalogs, its recipes, its sidebar - so
 * the two read alike and cannot drift.
 */
export function WorkspaceRecipesPage({ session, onSignOut }: Props) {
  const { workspaceId = '' } = useParams();
  return <AdminRecipesPage session={session} onSignOut={onSignOut} workspaceId={workspaceId} />;
}

/** One of a workspace's own recipes. */
export function WorkspaceRecipePage({ session, onSignOut }: Props) {
  const { workspaceId = '' } = useParams();
  return <AdminRecipePage session={session} onSignOut={onSignOut} workspaceId={workspaceId} />;
}
