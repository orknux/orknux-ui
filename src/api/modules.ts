import { graphql } from './client';

/**
 * Orknux Modular: one entry of the server's module registry.
 *
 * Every perspective across the top is a module, and every page under one. The
 * id is the one `navigation.ts` puts on each page, which is how the interface
 * finds the routes - and so the lazy chunks - that belong to a module.
 */
export interface OrknuxModule {
  /** `design` for a perspective, `explore.feeds` for a page under one. */
  id: string;
  /** The perspective a page is under; null for a perspective itself. */
  perspective: string | null;
  /** Its name in English; the interface draws its own words where it knows the id. */
  label: string;
  enabled: boolean;
  /** False under Chat where the configuration file turned chat off. */
  configurable: boolean;
  /** Whether the server refuses its doors while it is off, rather than the interface only hiding it. */
  enforced: boolean;
  /** The GraphQL fields it owns, `Query.feedSources`. */
  doors: string[];
  /** The orknux_* tools that serve it. */
  tools: string[];
  /** The background work it runs, which stops while it is off. */
  jobs: string[];
}

const FIELDS = 'id perspective label enabled configurable enforced doors tools jobs';

/** The ids switched off, for anyone signed in. */
export async function fetchModulesSwitchedOff(): Promise<string[]> {
  const data = await graphql<{ modulesSwitchedOff: string[] }>('query ModulesSwitchedOff { modulesSwitchedOff }');
  return data.modulesSwitchedOff;
}

/** The registry, every perspective followed by its pages. Administrators only. */
export async function fetchModules(): Promise<OrknuxModule[]> {
  const data = await graphql<{ modules: OrknuxModule[] }>(`query Modules { modules { ${FIELDS} } }`);
  return data.modules;
}

export async function setModuleEnabled(id: string, enabled: boolean): Promise<OrknuxModule[]> {
  const data = await graphql<{ setModuleEnabled: OrknuxModule[] }>(
    `mutation SetModuleEnabled($id: String!, $enabled: Boolean!) { setModuleEnabled(id: $id, enabled: $enabled) { ${FIELDS} } }`,
    { id, enabled },
  );
  return data.setModuleEnabled;
}

export async function resetModules(): Promise<OrknuxModule[]> {
  const data = await graphql<{ resetModules: OrknuxModule[] }>(`mutation ResetModules { resetModules { ${FIELDS} } }`);
  return data.resetModules;
}
