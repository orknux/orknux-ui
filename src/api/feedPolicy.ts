import { graphql } from './client';
import type { FeedSourceKind } from './feeds';

/**
 * Admin -> Settings -> Feed sources: the installation's block list or allow
 * list of where the Feeds page may read from. RSS and Atom addresses and
 * fediverse servers; a workflow or web search source names no server and is
 * never affected. The proxy rules still apply on top of it.
 */
export type FeedPolicyMode = 'OFF' | 'BLOCK' | 'ALLOW';

/** HOST: a domain and every name under it. SERVER: a fediverse server exactly. ADDRESS: every address that starts so. */
export type FeedPolicyMatch = 'HOST' | 'SERVER' | 'ADDRESS';

export type FeedPolicyOutcome = 'OFF' | 'NOT_GOVERNED' | 'NOT_BLOCKED' | 'ALLOWED' | 'BLOCKED' | 'NOT_LISTED';

export interface FeedPolicyRule {
  match: FeedPolicyMatch;
  value: string;
  /** Only sources of this kind; every RSS and fediverse kind where null. */
  kind: FeedSourceKind | null;
  /** Why, in the administrator's words; shown to whoever is refused. */
  note: string | null;
}

export interface FeedPolicyAffected {
  workspaceId: string;
  workspaceName: string;
  kind: FeedSourceKind;
  /** Its name where the workspace shares it; null on a private one. */
  name: string | null;
  address: string;
  /** The rule that blocks it, from 1; null where an allow list does not name it. */
  rule: number | null;
}

export interface FeedPolicyImpact {
  sources: number;
  workspaces: number;
  /** The first hundred. */
  affected: FeedPolicyAffected[];
}

export interface FeedPolicy {
  mode: FeedPolicyMode;
  rules: FeedPolicyRule[];
  impact: FeedPolicyImpact;
}

export interface FeedPolicyInput {
  mode: FeedPolicyMode;
  rules: FeedPolicyRule[];
}

export interface FeedPolicyCheck {
  allowed: boolean;
  outcome: FeedPolicyOutcome;
  /** The rule that decided, from 1; null where none matched. */
  matchedRule: number | null;
  /** What a refusal names. */
  what: string;
  /** What somebody adding it would be told, in English; null where it is allowed. */
  message: string | null;
}

const IMPACT = 'sources workspaces affected { workspaceId workspaceName kind name address rule }';
const FIELDS = `mode rules { match value kind note } impact { ${IMPACT} }`;

export async function fetchFeedPolicy(): Promise<FeedPolicy> {
  const data = await graphql<{ feedPolicy: FeedPolicy }>(`query { feedPolicy { ${FIELDS} } }`);
  return data.feedPolicy;
}

export async function saveFeedPolicy(input: FeedPolicyInput): Promise<FeedPolicy> {
  const data = await graphql<{ saveFeedPolicy: FeedPolicy }>(
    `mutation ($input: FeedPolicyInput!) { saveFeedPolicy(input: $input) { ${FIELDS} } }`,
    { input },
  );
  return data.saveFeedPolicy;
}

/** What a source at `address` of `kind` would meet under the policy as the page holds it, saved or not. */
export async function checkFeedPolicy(address: string, kind: FeedSourceKind, draft: FeedPolicyInput, signal?: AbortSignal): Promise<FeedPolicyCheck> {
  const data = await graphql<{ feedPolicyCheck: FeedPolicyCheck }>(
    `query ($address: String!, $kind: FeedSourceKind, $draft: FeedPolicyInput) {
      feedPolicyCheck(address: $address, kind: $kind, draft: $draft) { allowed outcome matchedRule what message }
    }`,
    { address, kind, draft },
    signal,
  );
  return data.feedPolicyCheck;
}

/** The existing sources the policy as the page holds it would stop being read. */
export async function feedPolicyImpact(draft: FeedPolicyInput, signal?: AbortSignal): Promise<FeedPolicyImpact> {
  const data = await graphql<{ feedPolicyImpact: FeedPolicyImpact }>(
    `query ($draft: FeedPolicyInput) { feedPolicyImpact(draft: $draft) { ${IMPACT} } }`,
    { draft },
    signal,
  );
  return data.feedPolicyImpact;
}
