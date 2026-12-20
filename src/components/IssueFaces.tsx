import { useEffect, useMemo, useState } from 'react';
import { fetchAssignees } from '../api/issues';
import type { Assignee } from '../api/issues';
import { initialsOf } from '../api/users';
import { AgentAvatar } from './AgentAvatar';
import type { MentionMarks } from './mentionMarks';

/**
 * Who the tracker's names belong to: the people and agents of a workspace, as
 * its assignee picker lists them, read once for a page.
 *
 * An issue keeps its authors - a comment's, a history line's, the reporter -
 * as the names they were written under, not as ids, so drawing an agent as
 * itself means finding the name among the workspace's agents. A person keeps
 * initials; an agent gets the face every chat gives it.
 */
export interface IssueFaces {
  /** The agent, or model, a written name belongs to - or undefined for a person or a name nobody holds now. */
  agentNamed: (name: string) => Assignee | undefined;
  /** The person a written name belongs to, by display name or username - or undefined. */
  personNamed: (name: string) => Assignee | undefined;
  /** The names an `@` can be followed by, for [Markdown]'s `mentions`: people by name and username, and agents. */
  mentionNames: readonly string[];
}

export function useIssueFaces(workspaceId: string): IssueFaces {
  const [everybody, setEverybody] = useState<Assignee[]>([]);
  useEffect(() => {
    if (workspaceId === '') return;
    let current = true;
    fetchAssignees(workspaceId)
      .then((found) => {
        if (current) setEverybody(found);
      })
      // Without the list the page still reads: names are drawn as initials and plain text, as they were.
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [workspaceId]);

  return useMemo(() => {
    // A person's username is what their own comments are signed with; a name that is both is the person's.
    const usernames = new Set(everybody.filter((one) => one.kind === 'USER').map((one) => one.hint.toLowerCase()));
    const agents = new Map(
      everybody
        .filter((one) => one.kind !== 'USER' && !usernames.has(one.name.toLowerCase()))
        .map((one) => [one.name.toLowerCase(), one]),
    );
    const people = new Map<string, Assignee>();
    for (const one of everybody.filter((who) => who.kind === 'USER')) {
      people.set(one.name.toLowerCase(), one);
      people.set(one.hint.toLowerCase(), one);
    }
    const names = everybody.flatMap((one) => (one.kind === 'USER' ? [one.name, one.hint] : [one.name]));
    return {
      agentNamed: (name: string) => agents.get(name.toLowerCase()),
      personNamed: (name: string) => people.get(name.toLowerCase()),
      mentionNames: [...new Set(names.filter((one) => one.trim() !== ''))],
    };
  }, [everybody]);
}

/** The marks for [Markdown], the reader's own names marked more strongly; null until there is anybody to mark. */
export function issueMentionMarks(
  faces: IssueFaces,
  me: { username: string; displayName?: string | null },
  className: string,
  mineClassName: string,
): MentionMarks | undefined {
  if (faces.mentionNames.length === 0) return undefined;
  return {
    names: faces.mentionNames,
    mine: [me.username, me.displayName ?? ''].filter((one) => one !== ''),
    className,
    mineClassName,
  };
}

/**
 * Whoever wrote something on an issue, drawn as who they are: an agent's
 * provider mark through [AgentAvatar], a person's initials. `className` is the
 * page's own round frame, the same for both, so a thread of the two lines up.
 */
export function IssueAuthorFace({
  name,
  faces,
  className,
  testId,
}: {
  name: string;
  faces: IssueFaces;
  className: string;
  testId?: string;
}) {
  const agent = faces.agentNamed(name);
  if (agent !== undefined) {
    return (
      <AgentAvatar
        className={className}
        size={28}
        title={name}
        testId={testId}
        providerType={agent.providerType}
        icon={agent.icon}
      />
    );
  }
  return (
    <span className={className} aria-hidden="true" data-testid={testId}>
      {initialsOf(name)}
    </span>
  );
}
