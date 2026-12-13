import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';

import { createGroupChat, fetchGroupChatCandidates } from '../../api/groupChats';
import type { GroupChat, GroupChatCandidates, GroupChatReplies } from '../../api/groupChats';
import dialogStyles from '../../components/Dialog.module.css';
import { Select } from '../../components/Select';
import { t } from '../../i18n';
import styles from './GroupChatView.module.css';

export interface NewGroupChatDialogProps {
  open: boolean;
  workspaceId: string;
  /** The signed-in person, who is in it already and is not offered. */
  me: string;
  onClose: () => void;
  onCreated: (group: GroupChat) => void;
}

/**
 * Starts a group chat: a name, the people in it, and the agents with how each
 * replies - only when named with @, or whenever it judges a message is for it.
 */
export function NewGroupChatDialog({ open, workspaceId, me, onClose, onCreated }: NewGroupChatDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [title, setTitle] = useState('');
  const [candidates, setCandidates] = useState<GroupChatCandidates | null>(null);
  const [people, setPeople] = useState<string[]>([]);
  const [agents, setAgents] = useState<Record<string, GroupChatReplies>>({});
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog === null) return;
    if (open && !dialog.open) {
      setTitle('');
      setPeople([]);
      setAgents({});
      setError(null);
      setSubmitting(false);
      // Who could be asked last time may be another workspace's people.
      setCandidates(null);
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
    if (!open) return undefined;
    let current = true;
    fetchGroupChatCandidates(workspaceId)
      .then((found) => current && setCandidates(found))
      .catch(() => current && setCandidates({ people: [], agents: [] }));
    return () => {
      current = false;
    };
  }, [open, workspaceId]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (title.trim() === '' || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const made = await createGroupChat({
        workspaceId,
        title: title.trim(),
        people,
        agents: Object.entries(agents).map(([agentId, replies]) => ({ agentId, replies })),
      });
      onCreated(made);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('Could not create it.'));
      setSubmitting(false);
    }
  }

  const others = (candidates?.people ?? []).filter((one) => one.username !== me);
  const usable = (candidates?.agents ?? []).filter((one) => one.usable);

  return (
    <dialog ref={dialogRef} className={dialogStyles.dialog} onCancel={onClose} onClose={onClose} data-testid="new-group-chat">
      <form className={dialogStyles.body} onSubmit={submit}>
        <header className={dialogStyles.header}>
          <h2 className={dialogStyles.title}>{t('New group chat')}</h2>
        </header>
        <p className={dialogStyles.dialogMessage}>
          {t('A conversation with several people and agents. Name somebody with @ to have them answer.')}
        </p>
        <div className={dialogStyles.fields}>
          <div className={dialogStyles.field}>
            <label className={dialogStyles.label} htmlFor="group-chat-title">{t('Name')}</label>
            <div className={dialogStyles.inputWrapper}>
              <input
                id="group-chat-title"
                className={dialogStyles.input}
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                placeholder={t('Release planning')}
                autoFocus
                data-testid="new-group-chat-title"
              />
            </div>
          </div>
          <div className={dialogStyles.field}>
            <span className={dialogStyles.label}>{t('People')}</span>
            <div className={styles.pickList}>
              {candidates === null && <span className={styles.empty}>{t('Loading…')}</span>}
              {candidates !== null && others.length === 0 && <span className={styles.empty}>{t('Nobody else can open this workspace.')}</span>}
              {others.map((one) => (
                <label key={one.username} className={styles.pickRow}>
                  <input
                    type="checkbox"
                    checked={people.includes(one.username)}
                    onChange={(event) =>
                      setPeople(event.target.checked ? [...people, one.username] : people.filter((held) => held !== one.username))
                    }
                    data-testid="new-group-chat-person"
                    data-username={one.username}
                  />
                  <span className={styles.pickName}>{one.displayName}</span>
                  <span className={styles.memberHint}>@{one.username}</span>
                </label>
              ))}
            </div>
          </div>
          <div className={dialogStyles.field}>
            <span className={dialogStyles.label}>{t('Agents')}</span>
            <div className={styles.pickList}>
              {candidates !== null && usable.length === 0 && <span className={styles.empty}>{t('This workspace has no agent that can answer.')}</span>}
              {usable.map((one) => {
                const chosen = agents[one.id];
                return (
                  <div key={one.id} className={styles.pickRow}>
                    <input
                      type="checkbox"
                      id={`group-agent-${one.id}`}
                      checked={chosen !== undefined}
                      onChange={(event) => {
                        const next = { ...agents };
                        if (event.target.checked) next[one.id] = 'MENTIONED';
                        else delete next[one.id];
                        setAgents(next);
                      }}
                      data-testid="new-group-chat-agent"
                      data-agent-name={one.name}
                    />
                    <label className={styles.pickName} htmlFor={`group-agent-${one.id}`}>{one.name}</label>
                    {chosen !== undefined && (
                      <Select
                        value={chosen}
                        aria-label={t('When it replies')}
                        onChange={(value) => setAgents({ ...agents, [one.id]: value as GroupChatReplies })}
                      >
                        <option value="MENTIONED">{t('When mentioned')}</option>
                        <option value="JUDGES">{t('When it judges it should')}</option>
                      </Select>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
        {error !== null && <p className={dialogStyles.error} role="alert">{error}</p>}
        <div className={dialogStyles.actions}>
          <button type="button" className={dialogStyles.ghost} onClick={onClose} disabled={submitting}>{t('Cancel')}</button>
          <button type="submit" className={dialogStyles.filled} disabled={title.trim() === '' || submitting} data-testid="new-group-chat-create">
            {submitting ? t('Creating…') : t('Create')}
          </button>
        </div>
      </form>
    </dialog>
  );
}
