import { t } from '../i18n';

/** A rule of the person's for commands: a regular expression that has to match all of one. */
export interface MyGptRule {
  pattern: string;
  then: 'allow' | 'ask';
}

/** My GPT on this computer, as the desktop app says it. The credential and the ChatGPT sign-in stay in the app. */
export interface MyGptState {
  /** Whether Codex is on this computer; null until the app has looked. */
  installed: boolean | null;
  /** The ChatGPT account Codex is signed in with; null until it is known. */
  account: { signedIn: boolean; email: string | null; plan: string | null } | null;
  /** Whether this computer has been connected to this Orknux. */
  paired: boolean;
  /** Whether it reaches Orknux now. */
  connected: boolean;
  /** Whose My GPT it is. */
  user: string;
  folder: string;
  may: 'read' | 'write';
  approves: 'ask' | 'auto';
  rules: MyGptRule[];
  error: string | null;
}

/** What the desktop app's preload offers: `orknuxDesktop.myGpt`. Every call answers the state after it. */
export interface MyGptBridge {
  state(): Promise<MyGptState>;
  /** Pairs with a link of this server's; the app asks for the folder in its own window first. */
  connect(link: string): Promise<MyGptState>;
  disconnect(): Promise<MyGptState>;
  chooseFolder(): Promise<MyGptState>;
  signIn(): Promise<MyGptState>;
  signOut(): Promise<MyGptState>;
  set(changes: { may?: MyGptState['may']; approves?: MyGptState['approves']; rules?: MyGptRule[] }): Promise<MyGptState>;
  onState(listener: (state: MyGptState) => void): () => void;
}

/** My GPT in the desktop app this page is in; null in a browser and in an app older than it. */
export function myGpt(): MyGptBridge | null {
  return (window as unknown as { orknuxDesktop?: { myGpt?: MyGptBridge } }).orknuxDesktop?.myGpt ?? null;
}

/** Electron puts its own words before an error thrown in the app; a person reads what follows them. */
export function saidBy(cause: unknown): string {
  return cause instanceof Error ? cause.message.replace(/^Error invoking remote method '[^']*': (?:\w*Error: )?/, '') : t('That did not work.');
}
