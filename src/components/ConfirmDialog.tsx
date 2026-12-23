import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';

import alertTriangleIcon from '../assets/alert-triangle.svg';
import trash2Icon from '../assets/trash-2.svg';
import styles from './Dialog.module.css';
import { t, tf } from '../i18n';

export type ConfirmKind =
  | 'disable'
  | 'remove'
  | 'discard'
  | 'deleteChat'
  | 'deleteGroupChat'
  | 'deleteGroupChatMessage'
  | 'leaveGroupChat'
  | 'hideDirectChat'
  | 'clearChat'
  | 'inviteToGroupChat'
  | 'removeLibrary'
  | 'bundleLibrary'
  | 'unloadPlugin'
  | 'removeComment'
  | 'removeSession'
  | 'removeScratchpad'
  | 'removeIssueStatus'
  | 'removeImageSizePreset'
  | 'resetLogLevels'
  | 'updateServer'
  | 'switchServerRelease'
  | 'removeServerRelease'
  | 'removeProvider'
  | 'removePersonalMcpServer'
  | 'removeModel'
  | 'removeCertificate'
  | 'removeArtifact'
  | 'replaceArtifact'
  | 'removeImage'
  | 'removeWireframe'
  | 'removeSheet'
  | 'removeSheetTab'
  | 'removeDocument'
  | 'removeDocumentCatalog'
  | 'removeDesignCatalog'
  | 'restartResearch'
  | 'removeDiagram'
  | 'removeDiagramCatalog'
  | 'removeFeedSource'
  | 'removeFeedList'
  | 'hideFeedSource'
  | 'startFollowUp'
  | 'restoreDocumentVersion'
  | 'restoreDiagramVersion'
  | 'newDocument'
  | 'copyDocument'
  | 'removeMember'
  | 'purgeRecycleEntry'
  | 'emptyRecycleBin'
  | 'continueShared'
  | 'switchOffAgent';

/**
 * Which kinds take something away rather than change its state.
 *
 * A set rather than the chain of comparisons this was: the trash icon and the
 * red button were spelled out three times over the same two names, so a fourth
 * kind that deletes something arrived wearing the amber warning of a kind that
 * merely switches something off.
 */
const DESTRUCTIVE = new Set<ConfirmKind>([
  'remove',
  'deleteChat',
  'deleteGroupChat',
  'deleteGroupChatMessage',
  'leaveGroupChat',
  'removeComment',
  'unloadPlugin',
  'removeSession',
  'removeScratchpad',
  'removeIssueStatus',
  'removeImageSizePreset',
  'removeServerRelease',
  'removeProvider',
  'removePersonalMcpServer',
  'removeModel',
  'removeCertificate',
  'removeArtifact',
  'removeImage',
  'removeWireframe',
  'removeSheet',
  'removeSheetTab',
  'removeDocument',
  'removeDocumentCatalog',
  'removeDesignCatalog',
  'removeDiagram',
  'removeDiagramCatalog',
  'removeFeedSource',
  'removeFeedList',
  'removeMember',
  'purgeRecycleEntry',
  'emptyRecycleBin',
]);

export interface ConfirmDialogProps {
  /** What is being acted on, named, or null when the dialog is closed. */
  subject: string | null;
  kind: ConfirmKind;
  /**
   * What the caller knows and the copy above cannot: the rows this is about to
   * disturb, named.
   *
   * The general sentence says a function that imports this stops working; the
   * page asking already holds the list of which ones. Drawn under the message
   * rather than inside it, so the warning stays one shape whatever is passed.
   */
  detail?: ReactNode;
  onClose: () => void;
  onConfirm: () => Promise<void>;
}

/**
 * Asking before something cannot be undone.
 *
 * The modals share a layout and differ only in icon, accent and copy, so they
 * are one component. It was called `WorkflowConfirmDialog` and took a
 * `workflowName` while three of its four uses were workflows - then deleting a
 * chat turned out to ask nothing at all, and the choice was between a second
 * component of the same shape and a name that tells the truth. Two dialogs
 * doing one job is the drift this codebase keeps paying for, so it is one, and
 * what it confirms against is a `subject`.
 */
export function ConfirmDialog({ subject, kind, detail, onClose, onConfirm }: ConfirmDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog === null) return;

    if (subject !== null && !dialog.open) {
      setError(null);
      setSubmitting(false);
      dialog.showModal();
    } else if (subject === null && dialog.open) {
      dialog.close();
    }
  }, [subject]);

  async function handleConfirm() {
    if (submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      await onConfirm();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('Could not apply the change.'));
      setSubmitting(false);
    }
  }

  const name = <strong>&quot;{subject}&quot;</strong>;
  const copy: Record<ConfirmKind, { title: string; message: ReactNode; button: string }> = {
    disable: {
      title: t('Disable workflow'),
      message: (
        <>
          Are you sure you want to disable {name}? Runs already going will finish, and nothing will start it
          by itself again - no trigger, no schedule, no tool call. Pressing Run yourself still works, so it can
          be tried while you fix it.
        </>
      ),
      button: submitting ? t('Disabling…') : 'Disable',
    },
    remove: {
      title: t('Remove workflow'),
      message: (
        <>
          Are you sure you want to remove {name} from this workspace? This will not delete the workflow definition.
        </>
      ),
      button: submitting ? t('Removing…') : 'Remove',
    },
    removeLibrary: {
      title: t('Remove library'),
      message: (
        <>
          Remove {name} from this installation? Every workspace loses it at once, and a function or
          tool that imports it stops working the next time it runs.
        </>
      ),
      button: submitting ? t('Removing…') : t('Remove'),
    },
    unloadPlugin: {
      title: t('Unload plugin'),
      /*
       * What goes, said plainly, because this is the one plugin action that
       * cannot be undone by pressing it again. Switching a plugin off keeps
       * everything and offers nothing; this keeps nothing - and the sentence
       * names the switch, because somebody reaching for this often wanted
       * that.
       */
      message: (
        <>
          Unload {name} from this installation? Every workspace loses it at once — its functions, its tools,
          the shapes it exports and the skills it brings — and what each workspace set its parameters to goes
          with it. To stop it running without losing any of that, switch it off instead.
        </>
      ),
      button: submitting ? t('Unloading…') : t('Unload'),
    },
    bundleLibrary: {
      title: t('Bundle into one library'),
      /*
       * What is being agreed to, and it is not about safety - nothing has run
       * and nothing is stored yet. It is about what the row will be: an
       * artefact this installation assembled, which no registry published and
       * nobody else can hash to the same thing. Issue #319.
       */
      message: (
        <>
          {name} is more than one file. They can be made into a single library, which is what a library has
          to be — the files go in as they are, and what went in is listed on the row afterwards. It is not
          the file anybody published, so nothing outside this installation can be compared with it.
        </>
      ),
      button: submitting ? t('Bundling…') : t('Bundle them'),
    },
    deleteGroupChatMessage: {
      title: t('Delete message'),
      message: (
        <>
          {t('Delete this message? Its text, attachments, and reactions will be permanently removed.')}
        </>
      ),
      button: submitting ? t('Deleting…') : t('Delete'),
    },
    removeComment: {
      title: t('Remove comment'),
      message: (
        <>
          Remove the comment {name} wrote? It goes for good — the words, anything that came with it, and
          the copy whoever was told about it was sent. The issue's history will say a comment was removed,
          and never what it said.
        </>
      ),
      button: submitting ? t('Removing…') : t('Remove'),
    },
    removeSession: {
      title: t('Remove session'),
      message: (
        <>
          Remove {name}, and everything said in it? The transcript, the notes its agents left, and every
          session an agent in it started by asking another go with it. There is no way back from this one.
        </>
      ),
      button: submitting ? t('Removing…') : t('Remove'),
    },
    removeIssueStatus: {
      title: t('Remove issue status'),
      /*
       * Short, because the server has already refused everything that would
       * make this dangerous: a status issues hold, the one new issues start in,
       * the last that counts as closed. What is left to say is that the history
       * keeps the key, so nothing already written becomes untrue.
       */
      message: (
        <>
          Remove the status {name} from this workspace? No issue holds it. Where the history says an issue
          was once in it, it will say so by the key from now on.
        </>
      ),
      button: submitting ? t('Removing…') : t('Remove'),
    },
    removeImageSizePreset: {
      title: t('Remove size preset'),
      /*
       * Short, because nothing depends on a preset: a node stores the numbers
       * it filled in, so every node drawn with this size goes on drawing at it.
       * What is left to say is exactly that.
       */
      message: (
        <>
          Remove the size preset {name} from this workspace&apos;s menu? Nodes already set to its size keep
          their numbers; only the shortcut goes.
        </>
      ),
      button: submitting ? t('Removing…') : t('Remove'),
    },
    /* Admin -> Settings -> Logging, #591. Nothing is lost that a level cannot be chosen again for. */
    resetLogLevels: {
      title: t('Reset log levels'),
      message: <>{t('Every logger goes back to the level the configuration file gives it, on every server.')}</>,
      button: submitting ? t('Resetting…') : t('Reset'),
    },
    /*
     * Server updates, #584. Not destructive - a stored release can be gone back
     * from - but every server restarts, and everybody signed in sees it.
     */
    updateServer: {
      title: t('Update the server'),
      message: (
        <>
          {t('The server downloads this release in the background, checks it and restarts on it, and this page shows how far it has got:')}{' '}
          {name}
        </>
      ),
      button: submitting ? t('Updating…') : t('Update'),
    },
    switchServerRelease: {
      title: t('Restart on another release'),
      message: <>{t('Every server restarts on this release, and the page reloads once it answers:')} {name}</>,
      button: submitting ? t('Restarting…') : t('Restart'),
    },
    removeServerRelease: {
      title: t('Remove release'),
      message: <>{t('The release and its jar leave the database, and it can no longer be gone back to:')} {name}</>,
      button: submitting ? t('Removing…') : t('Remove'),
    },
    /*
     * A Danger Zone's Remove, which used to act on the press. The provider's
     * models go with it, and the page names them in `detail`.
     */
    removeProvider: {
      title: t('Remove provider'),
      message: <>{t('The provider leaves this workspace, and every model reached through it goes with it:')} {name}</>,
      button: submitting ? t('Removing…') : t('Remove'),
    },
    removePersonalMcpServer: {
      title: t('Remove MCP server'),
      message: <>{t('Your agents stop using it, in every workspace, and its token or key is forgotten:')} {name}</>,
      button: submitting ? t('Removing…') : t('Remove'),
    },
    removeModel: {
      title: t('Remove model'),
      message: <>{t('The model leaves this workspace, and there is no way back from this one:')} {name}</>,
      button: submitting ? t('Removing…') : t('Remove'),
    },
    removeCertificate: {
      title: t('Stop trusting this authority'),
      message: (
        <>
          {t('From the next connection, anything reached only because of this certificate stops being reachable:')}{' '}
          {name}
        </>
      ),
      button: submitting ? t('Removing…') : t('Remove'),
    },
    /* A file an agent saved, and a picture drawn or uploaded on the Design page: neither is a workflow, so neither borrows its words. */
    removeArtifact: {
      title: t('Remove file'),
      message: <>{t('The file is deleted from this workspace, and there is no way back from this one:')} {name}</>,
      button: submitting ? t('Removing…') : t('Remove'),
    },
    /* Amber rather than red: the artifact stays, only its file goes. */
    replaceArtifact: {
      title: t('Replace file'),
      message: <>{t('The link stays the same and opens the new file; the old file is gone for good:')} {name}</>,
      button: submitting ? t('Replacing…') : t('Replace'),
    },
    removeImage: {
      title: t('Remove picture'),
      message: <>{t('The picture is deleted from this workspace, and there is no way back from this one:')} {name}</>,
      button: submitting ? t('Removing…') : t('Remove'),
    },
    removeWireframe: {
      title: t('Remove wireframe'),
      message: <>{t('The wireframe is deleted from this workspace, and there is no way back from this one:')} {name}</>,
      button: submitting ? t('Removing…') : t('Remove'),
    },
    removeSheet: {
      title: t('Remove sheet'),
      message: <>{t('The sheet is deleted from this workspace, and there is no way back from this one:')} {name}</>,
      button: submitting ? t('Removing…') : t('Remove'),
    },
    removeSheetTab: {
      title: t('Remove tab'),
      message: <>{t('The tab and every cell in it are removed from the sheet:')} {name}</>,
      button: submitting ? t('Removing…') : t('Remove'),
    },
    removeDocument: {
      title: t('Delete document'),
      message: <>{t('The document is deleted from this workspace, and there is no way back from this one:')} {name}</>,
      button: submitting ? t('Removing…') : t('Delete'),
    },
    removeDocumentCatalog: {
      title: t('Delete catalog'),
      message: <>{t('The catalog is deleted; one that still holds documents is refused:')} {name}</>,
      button: submitting ? t('Removing…') : t('Delete'),
    },
    removeDesignCatalog: {
      title: t('Delete catalog'),
      message: <>{t('The catalog is deleted; one that still holds anything is refused:')} {name}</>,
      button: submitting ? t('Removing…') : t('Delete'),
    },
    /* Not destructive: the research is kept, and what the steps before this one found with it. */
    restartResearch: {
      title: t('Restart research'),
      message: <>{t('The research runs again from this step, and every step after it is done again:')} {name}</>,
      button: submitting ? t('Restarting…') : t('Restart'),
    },
    removeDiagram: {
      title: t('Remove diagram'),
      message: <>{t('The diagram is deleted from this workspace, with its notes, and there is no way back from this one:')} {name}</>,
      button: submitting ? t('Removing…') : t('Remove'),
    },
    removeDiagramCatalog: {
      title: t('Delete catalog'),
      message: <>{t('The catalog is deleted; one holding diagrams is refused until they are moved or deleted:')} {name}</>,
      button: submitting ? t('Removing…') : t('Delete'),
    },
    removeFeedSource: {
      title: t('Remove the source'),
      message: <>{t('The source is removed, with its items and what anybody bookmarked or had summarized of them:')} {name}</>,
      button: submitting ? t('Removing…') : t('Remove'),
    },
    /* Only the folder goes: its sources are kept, back in the default list. */
    /* Not destructive: the source stays the person's, seen by them alone from now on. */
    hideFeedSource: {
      title: t('Make the source private'),
      message: <>{t('Moved into a private list, the source is seen by you alone: everybody else stops seeing it, wherever they had filed it:')} {name}</>,
      button: submitting ? t('Moving…') : t('Move'),
    },
    removeFeedList: {
      title: t('Remove the list'),
      message: <>{t('The list is removed; its sources stay, back in your default list:')} {name}</>,
      button: submitting ? t('Removing…') : t('Remove'),
    },
    /* Not destructive: a research of its own, the one it follows up left as it is. */
    /* Not destructive to what is saved; what is on screen and not saved is what New leaves behind. */
    newDocument: {
      title: t('New document'),
      message: <>{t('A new empty document is made and opened, and changes not saved here are lost:')} {name}</>,
      button: submitting ? t('Making…') : t('Continue'),
    },
    /* Not destructive: the copy takes what is on screen, and the document it was made from stays as it was last saved. */
    copyDocument: {
      title: t('Save as copy'),
      message: <>{t('A copy of what is on screen is made and opened, and this document stays as it was last saved:')} {name}</>,
      button: submitting ? t('Copying…') : t('Continue'),
    },
    /* Not destructive: what the document says now is kept as a version, and restoring it again takes this back. */
    restoreDocumentVersion: {
      title: t('Restore this version'),
      message: <>{t('The document is put back to this version, and what it says now is kept in its history:')} {name}</>,
      button: submitting ? t('Restoring…') : t('Restore'),
    },
    restoreDiagramVersion: {
      title: t('Restore this version'),
      message: <>{t('The diagram is put back to this version, and what it shows now is kept in its history:')} {name}</>,
      button: submitting ? t('Restoring…') : t('Restore'),
    },
    startFollowUp: {
      title: t('Start a research'),
      message: <>{t('Start a research on:')} {name}</>,
      button: submitting ? t('Starting…') : t('Start'),
    },
    /*
     * A session page's Continue in chat: the chat writes into the session,
     * which the whole workspace reads - not the private chat a person might
     * expect from the word. Said before it is opened, not after.
     */
    continueShared: {
      title: t('Continue in a shared chat'),
      message: <>{t('What you say is written into this session, and everybody in the workspace can read it:')} {name}</>,
      button: submitting ? t('Opening…') : t('Continue'),
    },
    /* Workspace settings > Members: the person keeps their roles, so nothing beyond this workspace changes. */
    removeMember: {
      title: t('Exclude member'),
      message: <>{t('They can no longer open this workspace, and keep their roles and their other workspaces:')} {name}</>,
      button: submitting ? t('Excluding…') : t('Exclude', 'member'),
    },
    /* Recycle bin: taking one entry out for good, before its retention is up. */
    purgeRecycleEntry: {
      title: t('Delete forever'),
      message: <>{t('This is removed from the recycle bin for good, and can no longer be restored:')} {name}</>,
      button: submitting ? t('Deleting…') : t('Delete forever'),
    },
    emptyRecycleBin: {
      title: t('Empty recycle bin'),
      message: <>{t('Everything in the recycle bin is deleted for good, and nothing can be restored.')}</>,
      button: submitting ? t('Emptying…') : t('Empty bin'),
    },
    removeScratchpad: {
      title: t('Delete scratchpad'),
      message: (
        <>
          Delete the scratchpad {name}? Its content goes with it, and there is no way back from this one.
        </>
      ),
      button: submitting ? t('Deleting…') : t('Delete'),
    },
    deleteChat: {
      title: t('Delete chat'),
      message: (
        <>
          Delete {name}? Every message in it goes with it, and there is no way back from this one.
        </>
      ),
      button: submitting ? t('Deleting…') : 'Delete',
    },
    deleteGroupChat: {
      title: t('Delete channel'),
      message: <>{tf('Delete {name}? Everything said in it goes, for everybody in it, and there is no way back from this one.', { name: `"${subject ?? ''}"` })}</>,
      button: submitting ? t('Deleting…') : t('Delete'),
    },
    inviteToGroupChat: {
      title: t('Add to channel'),
      message: <>{tf('Add {name} to this channel? They can read everything said in it, from the start.', { name: `"${subject ?? ''}"` })}</>,
      button: submitting ? t('Adding…') : t('Add'),
    },
    hideDirectChat: {
      title: t('Hide conversation'),
      message: <>{tf('Hide your conversation with {name}? It leaves your list until either of you writes in it again; nothing said in it is lost, and {name} keeps it.', { name: subject ?? '' })}</>,
      button: submitting ? t('Hiding…') : t('Hide'),
    },
    clearChat: {
      title: t('Clear chat'),
      message: <>{t('Clear this chat? Everything said in it goes, and there is no way back.')}</>,
      button: submitting ? t('Clearing…') : t('Clear chat'),
    },
    /* Not destructive: its tasks pause and carry on when it is switched on again. Issue #40. */
    switchOffAgent: {
      title: t('Switch off agent'),
      message: (
        <>
          {tf('Switch off {name}? Its tasks pause where they stand - they do not fail - and carry on when it is switched on again.', {
            name: `"${subject ?? ''}"`,
          })}
        </>
      ),
      button: submitting ? t('Switching off…') : t('Switch off'),
    },
    leaveGroupChat: {
      title: t('Leave channel'),
      message: <>{tf('Leave {name}? You stop seeing it until somebody in it adds you again.', { name: `"${subject ?? ''}"` })}</>,
      button: submitting ? t('Leaving…') : t('Leave'),
    },
    discard: {
      title: t('Discard changes'),
      message: (
        <>
          Put {name} back as it was last saved? Everything since — nodes, wiring, what each one passes — is
          lost, and there is no way back from this one.
        </>
      ),
      button: submitting ? t('Discarding…') : 'Discard',
    },
  };

  const { title, message, button } = copy[kind];

  return (
    <dialog ref={dialogRef} className={styles.dialog} onCancel={onClose} onClose={onClose}>
      <div className={styles.body}>
        <header className={styles.header}>
          <h2 className={styles.title}>{title}</h2>
        </header>

        <div className={styles.warning}>
          <span className={DESTRUCTIVE.has(kind) ? styles.warningBadge : styles.warningBadgeAmber}>
            <img src={DESTRUCTIVE.has(kind) ? trash2Icon : alertTriangleIcon} alt="" width={18} height={18} />
          </span>
          <div className={styles.warningMessage}>
            <p className={styles.warningLine}>{message}</p>
            {detail}
          </div>
        </div>

        {error !== null && (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}

        <div className={styles.actions}>
          <button type="button" className={styles.ghost} onClick={onClose} disabled={submitting}>
            {t('Cancel')}
          </button>
          <button
            type="button"
            className={DESTRUCTIVE.has(kind) ? styles.destructive : styles.amber}
            onClick={handleConfirm}
            disabled={submitting}
            autoFocus
          >
            {button}
          </button>
        </div>
      </div>
    </dialog>
  );
}
