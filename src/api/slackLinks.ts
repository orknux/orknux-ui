import { graphql } from './client';

/**
 * A person's Slack accounts, linked to their Orknux account so that an agent
 * answering them in a Slack direct message can use their Chrome extension. See
 * SlackLinks.kt on the server.
 */
export interface SlackLink {
  id: string;
  /** Which Slack; empty where the message did not say. */
  slackTeamId: string;
  slackUserId: string;
  /** How Slack named the person when they linked. */
  slackName: string | null;
  linkedAt: string;
}

export interface SlackLinkCode {
  code: string;
  expiresAt: string;
  /** The whole message to send the bot: `link CODE`. */
  message: string;
}

const FIELDS = 'id slackTeamId slackUserId slackName linkedAt';

export async function fetchMySlackLinks(): Promise<SlackLink[]> {
  return (await graphql<{ mySlackLinks: SlackLink[] }>(`query { mySlackLinks { ${FIELDS} } }`)).mySlackLinks;
}

/** A fresh code, valid ten minutes, replacing any the person had. */
export async function startSlackLink(): Promise<SlackLinkCode> {
  return (await graphql<{ startSlackLink: SlackLinkCode }>('mutation { startSlackLink { code expiresAt message } }')).startSlackLink;
}

export async function unlinkSlack(id: string): Promise<boolean> {
  return (await graphql<{ unlinkSlack: boolean }>('mutation ($id: ID!) { unlinkSlack(id: $id) }', { id })).unlinkSlack;
}

/** A Link button's one-time link, as its page shows it before anything is done. */
export interface SlackLinkOffer {
  slackTeamId: string;
  slackUserId: string;
  /** How Slack names them. */
  slackName: string | null;
  expiresAt: string;
  /** The Orknux account the Slack user is linked to now, which accepting replaces. */
  linkedTo: string | null;
}

/** What the link would link; null where it is unknown, spent or run out. */
export async function fetchSlackLinkOffer(token: string): Promise<SlackLinkOffer | null> {
  return (
    await graphql<{ slackLinkOffer: SlackLinkOffer | null }>(
      'query ($token: String!) { slackLinkOffer(token: $token) { slackTeamId slackUserId slackName expiresAt linkedTo } }',
      { token },
    )
  ).slackLinkOffer;
}

/** Links that Slack account to the signed-in person; null where the link is gone. */
export async function acceptSlackLinkOffer(token: string): Promise<SlackLink | null> {
  return (
    await graphql<{ acceptSlackLinkOffer: SlackLink | null }>(
      `mutation ($token: String!) { acceptSlackLinkOffer(token: $token) { ${FIELDS} } }`,
      { token },
    )
  ).acceptSlackLinkOffer;
}
