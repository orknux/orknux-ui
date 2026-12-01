import { graphql } from './client';

/** Where a user is true: at the identity provider, or here. */
export type UserType = 'INTERNAL' | 'EXTERNAL';

/** A role as a user's row names it: enough to show, enough to pick. */
export interface RoleRef {
  id: string;
  name: string;
}

/**
 * Somebody this installation knows.
 *
 * Not an account: nothing here holds a credential and nothing here signs
 * anybody in. An EXTERNAL user is the identity provider's, recorded when they
 * sign in and read-only after; an INTERNAL one is an identity this
 * installation made up - somebody to assign and mention - and is edited here.
 */
export interface AppUser {
  id: string;
  username: string;
  displayName: string;
  /** Where to write to them. Null where neither the provider nor anybody here has said. */
  email: string | null;
  /** True where the address was typed here, so sign-in leaves it alone. */
  emailChosen: boolean;
  /** Whether the news that rings their bell is posted to their address as well. */
  emailNotifications: boolean;
  /** The language they read the product in. Null where they have not chosen. */
  language: string | null;
  /** The time zone they read times in, as an IANA name. Null where their browser's own is used. */
  timeZone: string | null;
  /** Whether their chats print what an answer cost as well as how long it took. */
  chatCostShown: boolean;
  /** Whether their chats draw their avatar beside what they said. */
  chatAvatarShown: boolean;
  /** Whether their chats show how fast the model is writing. */
  chatSpeedShown: boolean;
  type: UserType;
  /** The roles given here; for an external user, on top of [providerRoles]. */
  roles: RoleRef[];
  /** What their directory groups or provider claims gave them at their last sign-in. Empty for an internal user. */
  providerRoles: RoleRef[];
  /** False for anybody the identity provider defines. */
  editable: boolean;
  /** Whether they can sign in, which is not the same as existing. */
  hasPassword: boolean;
  /** When they last signed in; null while they have not since it was recorded. */
  lastSignedInAt: string | null;
  lastModifiedAt: string;
  lastModifiedBy: string;
}

const USER_FIELDS =
  'id username displayName email emailChosen emailNotifications chatCostShown chatAvatarShown chatSpeedShown language timeZone type roles { id name } providerRoles { id name } ' +
  'editable hasPassword lastSignedInAt lastModifiedAt lastModifiedBy';

/** A token, as it is listed: never its secret, which is shown once. */
export interface UserToken {
  id: string;
  name: string;
  createdAt: string;
  lastUsedAt: string | null;
  /** Whether it may only read: every change, through the API or MCP, is refused it. */
  readOnly: boolean;
  /** Custom: the MCP tools it may call, and no others; null for a token that is not Custom. */
  tools: string[] | null;
  /** The workspaces it may reach, by id, and no others; null for every workspace its owner sees. */
  workspaces: string[] | null;
}

const TOKEN_FIELDS = 'id name createdAt lastUsedAt readOnly tools workspaces';

/** One tool the MCP endpoint can offer, as the Custom token form lists it. */
/** Where a tool on the Custom token form comes from: the server itself, a plugin, another MCP server, a workspace's own. */
export type McpToolSource = 'BUILT_IN' | 'PLUGIN' | 'MCP_SERVER' | 'WORKSPACE';

export interface McpTool {
  name: string;
  summary: string;
  readOnly: boolean;
  source: McpToolSource;
}

export async function fetchMcpTools(): Promise<McpTool[]> {
  const data = await graphql<{ mcpTools: McpTool[] }>('query { mcpTools { name summary readOnly source } }');
  return data.mcpTools;
}

export async function fetchUsers(search?: string): Promise<AppUser[]> {
  const data = await graphql<{ users: AppUser[] }>(
    `query ($search: String) { users(search: $search) { ${USER_FIELDS} } }`,
    { search: search || null },
  );
  return data.users;
}

export async function fetchUser(id: string): Promise<AppUser | null> {
  const data = await graphql<{ user: AppUser | null }>(
    `query ($id: ID!) { user(id: $id) { ${USER_FIELDS} } }`,
    { id },
  );
  return data.user;
}

export async function createUser(input: {
  username: string;
  displayName?: string;
  roleIds?: string[];
}): Promise<AppUser> {
  const data = await graphql<{ createUser: AppUser }>(
    `mutation ($input: UserInput!) { createUser(input: $input) { ${USER_FIELDS} } }`,
    { input },
  );
  return data.createUser;
}

export async function updateUser(
  id: string,
  input: { displayName?: string; roleIds?: string[] },
): Promise<AppUser> {
  const data = await graphql<{ updateUser: AppUser }>(
    `mutation ($id: ID!, $input: UserInput!) { updateUser(id: $id, input: $input) { ${USER_FIELDS} } }`,
    { id, input },
  );
  return data.updateUser;
}

export async function setUserPassword(id: string, password: string): Promise<AppUser> {
  const data = await graphql<{ setUserPassword: AppUser }>(
    `mutation ($id: ID!, $password: String!) { setUserPassword(id: $id, password: $password) { ${USER_FIELDS} } }`,
    { id, password },
  );
  return data.setUserPassword;
}

/**
 * Sets an address: yours when no id is given, anybody's for an administrator.
 *
 * An empty one clears it and hands the field back to the provider, which is why
 * this takes a plain string rather than refusing to send nothing.
 */
export async function setUserEmail(email: string, id?: string): Promise<AppUser> {
  const data = await graphql<{ setUserEmail: AppUser }>(
    `mutation ($id: ID, $email: String) { setUserEmail(id: $id, email: $email) { ${USER_FIELDS} } }`,
    { id: id ?? null, email },
  );
  return data.setUserEmail;
}

/**
 * Turns issue mail on or off: yours when no id is given, anybody's for an
 * administrator.
 *
 * It decides only whether what the bell already shows is posted as well. Who
 * hears about an issue is the tracker's decision and is not changed by this.
 */
export async function setUserEmailNotifications(enabled: boolean, id?: string): Promise<AppUser> {
  const data = await graphql<{ setUserEmailNotifications: AppUser }>(
    `mutation ($id: ID, $enabled: Boolean!) {
       setUserEmailNotifications(id: $id, enabled: $enabled) { ${USER_FIELDS} }
     }`,
    { id: id ?? null, enabled },
  );
  return data.setUserEmailNotifications;
}

/**
 * Turns the cost line in your own chats on or off.
 *
 * Yours only - no id, unlike the two above. Those set an address and where mail
 * goes, which an administrator has a reason to reach; this settles what is drawn
 * on one person's own screen, on chats nobody else can open.
 */
export async function setChatCostShown(shown: boolean): Promise<AppUser> {
  const data = await graphql<{ setChatCostShown: AppUser }>(
    `mutation ($shown: Boolean!) { setChatCostShown(shown: $shown) { ${USER_FIELDS} } }`,
    { shown },
  );
  return data.setChatCostShown;
}

/** Turns the speed beside the tokens in your own chats on or off; yours only, as the cost line is. */
export async function setChatSpeedShown(shown: boolean): Promise<AppUser> {
  const data = await graphql<{ setChatSpeedShown: AppUser }>(
    `mutation ($shown: Boolean!) { setChatSpeedShown(shown: $shown) { ${USER_FIELDS} } }`,
    { shown },
  );
  return data.setChatSpeedShown;
}

/** Turns your avatar beside what you said in your own chats on or off; yours only, as the cost line is. */
export async function setChatAvatarShown(shown: boolean): Promise<AppUser> {
  const data = await graphql<{ setChatAvatarShown: AppUser }>(
    `mutation ($shown: Boolean!) { setChatAvatarShown(shown: $shown) { ${USER_FIELDS} } }`,
    { shown },
  );
  return data.setChatAvatarShown;
}

/**
 * Records which language somebody reads the product in.
 *
 * Yours only - there is no id, deliberately. An address is something an
 * administrator arranges for a person who has left; a language is not something
 * anybody else is in a position to decide.
 *
 * Null puts them back to having chosen nothing, so their browser's locale
 * decides again. Nothing here applies the choice: the picker does that, and
 * only once this has answered - see PreferencesPage.
 */
/** Records which time zone somebody reads times in; null puts them back to their browser's own. */
export async function setMyTimeZone(timeZone: string | null): Promise<AppUser> {
  const data = await graphql<{ setMyTimeZone: AppUser }>(
    `mutation ($timeZone: String) {
       setMyTimeZone(timeZone: $timeZone) { ${USER_FIELDS} }
     }`,
    { timeZone },
  );
  return data.setMyTimeZone;
}

export async function setMyLanguage(language: string | null): Promise<AppUser> {
  const data = await graphql<{ setMyLanguage: AppUser }>(
    `mutation ($language: String) {
       setMyLanguage(language: $language) { ${USER_FIELDS} }
     }`,
    { language },
  );
  return data.setMyLanguage;
}

export async function changeMyPassword(currentPassword: string, newPassword: string): Promise<boolean> {
  const data = await graphql<{ changeMyPassword: boolean }>(
    `mutation ($currentPassword: String!, $newPassword: String!) {
       changeMyPassword(currentPassword: $currentPassword, newPassword: $newPassword)
     }`,
    { currentPassword, newPassword },
  );
  return data.changeMyPassword;
}

export async function fetchMyTokens(): Promise<UserToken[]> {
  const data = await graphql<{ myTokens: UserToken[] }>(`query { myTokens { ${TOKEN_FIELDS} } }`);
  return data.myTokens;
}

export async function fetchUserTokens(id: string): Promise<UserToken[]> {
  const data = await graphql<{ userTokens: UserToken[] }>(
    `query ($id: ID!) { userTokens(id: $id) { ${TOKEN_FIELDS} } }`,
    { id },
  );
  return data.userTokens;
}

/** The secret comes back exactly once: whatever shows it must not lose it. */
export async function createUserToken(
  name: string,
  id?: string,
  readOnly = false,
  /** Custom: the MCP tools it may call; absent for read and write or read-only. */
  tools?: string[],
  /** Custom: the workspaces it may reach; absent for every workspace its owner sees. */
  workspaces?: string[],
): Promise<{ token: UserToken; secret: string }> {
  const data = await graphql<{ createUserToken: { token: UserToken; secret: string } }>(
    `mutation ($id: ID, $name: String!, $readOnly: Boolean, $tools: [String!], $workspaces: [ID!]) {
       createUserToken(id: $id, name: $name, readOnly: $readOnly, tools: $tools, workspaces: $workspaces) { secret token { ${TOKEN_FIELDS} } }
     }`,
    { id: id ?? null, name, readOnly, tools: tools ?? null, workspaces: workspaces ?? null },
  );
  return data.createUserToken;
}

export async function deleteUserToken(id: string): Promise<boolean> {
  const data = await graphql<{ deleteUserToken: boolean }>(
    `mutation ($id: ID!) { deleteUserToken(id: $id) }`,
    { id },
  );
  return data.deleteUserToken;
}

/**
 * The two letters a circle carries for somebody.
 *
 * The display name's first letters, the way the header badge does it: two words
 * give their initials, one word gives its first two letters.
 */
export function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '?';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[words.length - 1][0]).toUpperCase();
}
