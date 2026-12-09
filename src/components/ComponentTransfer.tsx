import { useCallback, useEffect, useId, useRef, useState } from 'react';

import type {
  BindingChoice,
  ComponentBinding,
  ComponentExclusion,
  ComponentRename,
  ComponentKind,
  ComponentRef,
  ExportDepth,
  ExportItem,
  ExternalKind,
  ImportDisposition,
  ImportEntry,
  ImportPlan,
} from '../api/transfer';
import {
  DISPOSITION_LABEL,
  EXTERNAL_LABEL,
  KIND_LABEL,
  bindingChoices,
  componentExportContents,
  componentImportPlan,
  duplicateComponent,
  exportComponent,
  importComponents,
  saveJson,
} from '../api/transfer';
import type { ComponentTemplate } from '../api/templates';
import {
  componentTemplatePlan,
  contentsSummary,
  fetchComponentTemplates,
  saveComponentAsTemplate,
  useComponentTemplate,
} from '../api/templates';
import chevronDownIcon from '../assets/chevron-down-12.svg';
import copyIcon from '../assets/copy.svg';
import downloadIcon from '../assets/download.svg';
import layersIcon from '../assets/layers.svg';
import { FieldHint } from './FieldHint';
import dialogStyles from './Dialog.module.css';
import styles from './ComponentTransfer.module.css';
import { t, tf } from '../i18n';
import { ApiError } from '../api/client';
import { Select } from './Select';
import { DialogEdges, useDialogSize } from './DialogSize';
import { Loader } from './Loader';

/**
 * Export and Import for a workspace's catalogue.
 *
 * Two controls, on every list that holds something a file can carry. The export
 * asks how much to take before it takes it, and the import says what it will do
 * before it does it — a button that silently creates nine things is worse than
 * one that lists them first, which is the whole reason the plan is a separate
 * round trip rather than a return value.
 *
 * Half the catalogue points at something no file can carry: a model, a
 * connection, an MCP server, each of them kept beside a credential. Those arrive
 * as questions rather than as failures, and answering one is asking for the same
 * plan again with the answer attached — which is why the dialog owns the plan
 * rather than being handed one.
 *
 * Leaving a component out is the same shape again: it is asking for the same
 * plan without it. And it is offered on exactly the rows where it means
 * something — the ones the file *carries*. The other half of a plan is
 * references: names the envelope points at and never held, which have to be
 * matched against this workspace or bound to one of its rows. There is nothing
 * of those in the file, so there is nothing to remove, and a control offering to
 * remove one would be worse than no control at all.
 */

export interface DuplicateButtonProps {
  name: string;
  /** Makes the copy and answers the name it arrived under. */
  run: () => Promise<string>;
  /** Told the copy's name once it exists, so the list can show it. */
  onDone: (made: string) => void;
  className?: string;
}

/**
 * A copy of one row's thing, beside the original. The same button on every
 * list, whatever it copies: the call is handed in. A refusal is said on the
 * button itself - its title and a red edge - since a row has no room for a line.
 */
export function DuplicateButton({ name, run, onDone, className }: DuplicateButtonProps) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  return (
    <button
      type="button"
      className={`${className ?? styles.rowAction}${failed === null ? '' : ` ${styles.duplicateFailed}`}`}
      disabled={busy}
      data-duplicate={name}
      onClick={() => {
        setBusy(true);
        setFailed(null);
        run()
          .then((made) => onDone(made))
          .catch((cause: unknown) => setFailed(cause instanceof Error ? cause.message : t('That could not be copied.')))
          .finally(() => setBusy(false));
      }}
      aria-label={`Duplicate ${name}`}
      title={failed ?? `Duplicate ${name}`}
    >
      <img src={copyIcon} alt="" width={14} height={14} />
    </button>
  );
}

/** [DuplicateButton] for a component the export knows: agents, actions, triggers, conditions, objects, skills, tools. */
export function DuplicateComponentButton(
  props: { workspaceId: string; kind: ComponentKind; id: string; name: string; onDone: (made: string) => void; className?: string },
) {
  return (
    <DuplicateButton
      name={props.name}
      className={props.className}
      onDone={props.onDone}
      run={() => duplicateComponent(props.workspaceId, props.kind, props.id).then((made) => made.name)}
    />
  );
}

export interface ExportComponentButtonProps {
  workspaceId: string;
  kind: ComponentKind;
  id: string;
  /** Shown in the dialog, so somebody knows which one they clicked. */
  name: string;
  /**
   * The page's own icon-button class, where it has one.
   *
   * Skills are cards rather than rows and style their actions differently; the
   * control is the same control, so it takes the surrounding style rather than
   * bringing a second one onto the page.
   */
  className?: string;
}

/** The row action: a download icon that opens the depth choice. */
export function ExportComponentButton({ workspaceId, kind, id, name, className }: ExportComponentButtonProps) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        className={className ?? styles.rowAction}
        onClick={() => setOpen(true)}
        aria-label={`Export ${name}`}
        title={`Export ${name}`}
      >
        <img src={downloadIcon} alt="" width={14} height={14} />
      </button>
      <ExportComponentDialog
        open={open}
        workspaceId={workspaceId}
        kind={kind}
        id={id}
        name={name}
        onClose={() => setOpen(false)}
      />
    </>
  );
}

export interface ExportComponentDialogProps extends ExportComponentButtonProps {
  open: boolean;
  onClose: () => void;
}

/**
 * What "Everything it uses" will carry, one box per thing, so a file or a
 * template can go without some of it - an agent the workspaces using it have
 * their own of, a trigger each will make for itself.
 *
 * Asked of the server each time a box changes rather than worked out here,
 * because what goes with a left-out row is the exporter's walk: the function
 * only a left-out action called goes too, and one something else still calls
 * stays. A row that went with another is shown unticked and cannot be ticked
 * on its own; ticking the one it went with brings it back.
 */
function ExportContents({
  workspaceId,
  kind,
  id,
  leaveOut,
  onChange,
}: {
  workspaceId: string;
  kind: ComponentKind;
  id: string;
  leaveOut: ComponentRef[];
  onChange: (next: ComponentRef[]) => void;
}) {
  const [items, setItems] = useState<ExportItem[] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    componentExportContents(workspaceId, kind, id, leaveOut)
      .then((found) => {
        if (current) {
          setItems(found);
          setFailed(null);
        }
      })
      .catch((cause: unknown) => {
        if (current) setFailed(cause instanceof Error ? cause.message : t('Could not read what it uses.'));
      });
    return () => {
      current = false;
    };
  }, [workspaceId, kind, id, leaveOut]);

  if (failed !== null) return <p className={dialogStyles.error} role="alert">{failed}</p>;
  if (items === null) return <p className={styles.contentsNote}>{t('Loading…')}</p>;
  if (items.length <= 1) return null;

  const same = (one: ComponentRef, other: ComponentRef) => one.kind === other.kind && one.name === other.name;
  const leftOutCount = items.filter((one) => !one.included).length;

  /*
   * What the person asked, drawn at once; the list the server sends back
   * catches up with what else went with it. Drawn from the answer alone,
   * a box clicked stayed ticked until the round trip came back.
   */
  const drawn = items.map((item) => {
    const asked = leaveOut.some((one) => same(one, item));
    const ticked = item.root || (!asked && (item.included || item.leftOut));
    const dragged = !item.root && !item.included && !item.leftOut && !asked;
    return { item, asked, ticked, dragged };
  });
  type Drawn = (typeof drawn)[number];

  const roots = drawn.filter((one) => one.item.root);
  /*
   * The rest by kind, in the order a workflow reaches them. The root is not in
   * a group: it is always carried, and a group box that ticked "every workflow"
   * would be offering to untick the thing being exported.
   */
  const groups = EXPORT_GROUP_ORDER.map((kind) => ({
    kind,
    rows: drawn.filter((one) => !one.item.root && one.item.kind === kind),
  })).filter((group) => group.rows.length > 0);

  function row({ item, ticked, dragged }: Drawn) {
    return (
      <li
        key={`${item.kind}:${item.name}`}
        className={styles.contentsRow}
        data-export-item={`${item.kind}:${item.name}`}
        data-export-root={item.root || undefined}
      >
        <label className={styles.contentsLabel} data-dragged={dragged || undefined}>
          {/* The thing exported is always carried, so it has no box: one ticked and greyed out was a control that did nothing. */}
          {!item.root && <input
            type="checkbox"
            checked={ticked}
            disabled={dragged}
            onChange={(event) =>
              onChange(
                event.target.checked
                  ? leaveOut.filter((one) => !same(one, item))
                  : [...leaveOut, { kind: item.kind, name: item.name }],
              )
            }
          />}
          {item.root && <span className={styles.entryKind}>{KIND_LABEL[item.kind]}</span>}
          <span className={styles.contentsName}>{item.name}</span>
          {item.root && <span className={styles.contentsWhy}>{t('what is exported')}</span>}
          {dragged && <span className={styles.contentsWhy}>{t('goes with what was left out')}</span>}
        </label>
      </li>
    );
  }

  return (
    <div className={styles.contents} data-export-contents="">
      <p className={styles.contentsNote}>
        {leftOutCount === 0
          ? t('Untick anything it should go without: the file then names it instead, and the workspace it lands in supplies its own or leaves it out.')
          : tf('{count} left out: the file names them instead, and the workspace it lands in supplies its own or leaves them out.', { count: leftOutCount })}
      </p>
      <ul className={styles.contentsList}>
        {roots.map(row)}
        {groups.map(({ kind, rows }) => {
          const on = rows.filter((one) => one.ticked).length;
          const asked = rows.filter((one) => one.asked);
          /*
           * The group box puts back what was asked to go, where anything in
           * the group was; otherwise it leaves out every row still ticked. A
           * row that only went with something elsewhere is not the group's to
           * put back - ticking what it went with does that - so a group whose
           * unticked rows are all of that kind is unticked the rest of the way
           * rather than offering a click that changes nothing.
           */
          const choosable = rows.filter((one) => one.asked || (one.ticked && !one.dragged));
          return (
            <li key={`group:${kind}`} className={styles.contentsGroup} data-export-group={kind}>
              <label className={styles.contentsGroupLabel}>
                <input
                  type="checkbox"
                  data-export-group-toggle=""
                  checked={on === rows.length}
                  ref={(box) => {
                    if (box !== null) box.indeterminate = on > 0 && on < rows.length;
                  }}
                  disabled={choosable.length === 0}
                  onChange={() =>
                    onChange(
                      asked.length > 0
                        ? leaveOut.filter((one) => !asked.some((back) => same(back.item, one)))
                        : [
                            ...leaveOut,
                            ...rows
                              .filter((one) => one.ticked)
                              .map((one) => ({ kind: one.item.kind, name: one.item.name })),
                          ],
                    )
                  }
                />
                <span className={styles.contentsGroupName}>
                  {tf('{kind} ({count})', { kind: exportGroupLabel(kind), count: rows.length })}
                </span>
                {on < rows.length && (
                  <span className={styles.contentsWhy}>{tf('{on} of {count} carried', { on, count: rows.length })}</span>
                )}
              </label>
              <ul className={styles.contentsGroupList}>{rows.map(row)}</ul>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** The order "Everything it uses" lists its kinds in: what a workflow runs, then what those call. */
const EXPORT_GROUP_ORDER: ComponentKind[] = [
  'WORKFLOW',
  'TRIGGER',
  'ACTION',
  'CONDITION',
  'AGENT',
  'FUNCTION',
  'TOOL',
  'SKILL',
  'OBJECT',
];

/** A group's heading, in the plural it is counted in. Asked at render, so a language switch reaches it. */
function exportGroupLabel(kind: ComponentKind): string {
  switch (kind) {
    case 'WORKFLOW':
      return t('Workflows');
    case 'TRIGGER':
      return t('Triggers');
    case 'ACTION':
      return t('Actions');
    case 'CONDITION':
      return t('Conditions');
    case 'AGENT':
      return t('Agents');
    case 'FUNCTION':
      return t('Functions');
    case 'TOOL':
      return t('Tools');
    case 'SKILL':
      return t('Skills');
    case 'OBJECT':
      return t('Objects');
  }
}

/**
 * The depth choice and the download, without the row action that opens it.
 *
 * Exported because a list row is not the only place somebody wants a copy of
 * something: the workflow editor offers the same thing from its toolbar, where
 * the control has to be one of that bar's icon buttons rather than this one's.
 * What opens the dialog differs; what the dialog asks must not, or two screens
 * would be offering two different exports under one word.
 */
export function ExportComponentDialog({ open, workspaceId, kind, id, name, onClose }: ExportComponentDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [depth, setDepth] = useState<ExportDepth>('DEEP');
  const [leaveOut, setLeaveOut] = useState<ComponentRef[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog === null) return;
    if (open && !dialog.open) {
      setDepth('DEEP');
      setLeaveOut([]);
      setBusy(false);
      setError(null);
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  async function download() {
    setBusy(true);
    setError(null);
    try {
      const made = await exportComponent(workspaceId, kind, id, depth, depth === 'DEEP' ? leaveOut : []);
      saveJson(made.fileName, made.json);
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('Could not export it.'));
      setBusy(false);
    }
  }

  return (
    <dialog ref={dialogRef} className={dialogStyles.dialog} onCancel={onClose} onClose={onClose}>
      <div className={dialogStyles.body}>
        <header className={dialogStyles.header}>
          <span className={dialogStyles.titleRow}>
            <h2 className={dialogStyles.title}>Export {name}</h2>
            <FieldHint label={t('Export')}>
              {t('A JSON file you can import into another workspace. Nothing secret travels: a variable this is handed is named in the file, and the workspace it lands in supplies its own value. So is a model, a connection or an MCP server it points at — each of those is kept beside a credential, and the workspace it lands in says which of its own the name means.')}
            </FieldHint>
          </span>
        </header>

        <div className={styles.choices}>
          <label className={`${styles.choice} ${depth === 'DEEP' ? styles.choiceSelected : ''}`}>
            <input
              type="radio"
              name="export-depth"
              checked={depth === 'DEEP'}
              onChange={() => setDepth('DEEP')}
            />
            <span className={styles.choiceText}>
              <span className={styles.choiceTitle}>{t('Everything it uses')}</span>
              <span className={styles.choiceNote}>
                {t('The objects it is typed against, the functions it calls, the actions and agents a workflow runs — so it lands somewhere it can be opened.')}
              </span>
            </span>
          </label>
          <label className={`${styles.choice} ${depth === 'SHALLOW' ? styles.choiceSelected : ''}`}>
            <input
              type="radio"
              name="export-depth"
              checked={depth === 'SHALLOW'}
              onChange={() => setDepth('SHALLOW')}
            />
            <span className={styles.choiceText}>
              <span className={styles.choiceTitle}>{t('This one only')}</span>
              <span className={styles.choiceNote}>
                {t('For a workspace that already has what it points at. The import will match those by name and refuse if it cannot.')}
              </span>
            </span>
          </label>
        </div>

        {open && depth === 'DEEP' && (
          <ExportContents workspaceId={workspaceId} kind={kind} id={id} leaveOut={leaveOut} onChange={setLeaveOut} />
        )}

        {error !== null && (
          <p className={dialogStyles.error} role="alert">
            {error}
          </p>
        )}

        <div className={dialogStyles.actions}>
          <button type="button" className={dialogStyles.ghost} onClick={onClose} disabled={busy}>
            {t('Cancel')}
          </button>
          <button type="button" className={dialogStyles.filled} onClick={() => void download()} disabled={busy}>
            {busy ? t('Exporting…') : 'Download'}
          </button>
        </div>
      </div>
    </dialog>
  );
}

export interface ImportComponentsButtonProps {
  workspaceId: string;
  /** Called once something was actually created, so the list reloads. */
  onImported: () => void;
  /** "Import Function", so the button says what this page holds. */
  label?: string;
}

/**
 * The header control: pick a file, read what it would do, then say go.
 *
 * The file is never sent twice by accident — the preview and the import take the
 * same text, and the import re-plans server-side, so what is confirmed is what
 * happens even if somebody left the dialog open while the workspace changed.
 */
export function ImportComponentsButton({ workspaceId, onImported, label = t('Import') }: ImportComponentsButtonProps) {
  const fileRef = useRef<HTMLInputElement>(null);
  /*
   * Every file picked, imported together: one plan, one confirmation, and all
   * of them or none - so a set of exports that point at each other lands whole.
   */
  const [envelopes, setEnvelopes] = useState<string[] | null>(null);
  const [fileNames, setFileNames] = useState<string[]>([]);
  /* A large file takes a moment to read before there is a dialog to show, and the button says so meanwhile. */
  const [reading, setReading] = useState(false);

  async function chosen(files: FileList | null) {
    const picked = files === null ? [] : [...files];
    if (picked.length === 0) return;
    setFileNames(picked.map((file) => file.name));
    setReading(true);
    try {
      setEnvelopes(await Promise.all(picked.map((file) => file.text())));
    } finally {
      setReading(false);
    }
  }

  function close() {
    setEnvelopes(null);
    if (fileRef.current !== null) fileRef.current.value = '';
  }

  /*
   * Keyed on the file rather than rebuilt each render: the dialog asks for the
   * plan again whenever these change, which is what choosing a second file
   * should do and what re-rendering should not.
   */
  const planFor = useCallback(
    (bindings: ComponentBinding[], exclude: ComponentExclusion[], rename: ComponentRename[]) =>
      componentImportPlan(workspaceId, envelopes ?? [], bindings, exclude, rename),
    [workspaceId, envelopes],
  );
  const commit = useCallback(
    (bindings: ComponentBinding[], exclude: ComponentExclusion[], rename: ComponentRename[]) =>
      importComponents(workspaceId, envelopes ?? [], bindings, exclude, rename),
    [workspaceId, envelopes],
  );

  return (
    <>
      <input
        ref={fileRef}
        className={styles.hidden}
        type="file"
        accept="application/json,.json"
        multiple
        data-testid="import-files"
        onChange={(event) => void chosen(event.target.files)}
      />
      <button
        type="button"
        className={styles.importButton}
        onClick={() => fileRef.current?.click()}
        disabled={reading || envelopes !== null}
        aria-busy={reading || undefined}
      >
        {reading ? t('Reading…') : label}
      </button>
      <ImportDialog
        open={envelopes !== null}
        title={fileNames.length === 1 ? `Import ${fileNames[0]}` : tf('Import {count} files', { count: fileNames.length })}
        workspaceId={workspaceId}
        planFor={planFor}
        commit={commit}
        onClose={close}
        onImported={() => {
          close();
          onImported();
        }}
      />
    </>
  );
}

interface ImportDialogProps {
  open: boolean;
  /** "Import orders.orkx.json", or "Use Order handling". */
  title: string;
  workspaceId: string;
  /**
   * What this would do, given these answers.
   *
   * The same call for the first look and for every answer after it — asking what
   * needs binding is asking for the plan, and answering is asking again with the
   * answers attached. Must be stable while one file is open.
   */
  planFor: (bindings: ComponentBinding[], exclude: ComponentExclusion[], rename: ComponentRename[]) => Promise<ImportPlan>;
  /** Does it, with the answers that were given, whatever was left out, and the names chosen. */
  commit: (bindings: ComponentBinding[], exclude: ComponentExclusion[], rename: ComponentRename[]) => Promise<ImportPlan>;
  onClose: () => void;
  /** Called once something was actually created. */
  onImported: () => void;
  /** What the button says. "Import" for a file, "Use template" for a row. */
  confirmLabel?: string;
}

/**
 * What the file would do here, and the questions it cannot answer itself.
 *
 * The plan is asked for again after every answer rather than patched: the server
 * is the one reader of the file, and a dialog that worked out for itself what a
 * binding settled would be a second reader — the lenient one, offering Import
 * for a file the mutation then refuses.
 */
function ImportDialog({
  open,
  title,
  workspaceId,
  planFor,
  commit,
  onClose,
  onImported,
  confirmLabel = 'Import',
}: ImportDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [plan, setPlan] = useState<ImportPlan | null>(null);
  const [bindings, setBindings] = useState<ComponentBinding[]>([]);
  /*
   * What was asked to be left out, which is not the same as what will be.
   *
   * Only the rows somebody actually ticked off are here; the server decides what
   * else has to go with them and says so in the plan. Kept apart on purpose - it
   * is what makes "and two more went with it" a sentence this can write, and it
   * is what a Keep button puts back, since putting back something that only went
   * because of a neighbour is the neighbour's business rather than its own.
   */
  const [exclude, setExclude] = useState<ComponentExclusion[]>([]);
  /**
   * The names chosen for carried components, and which row's box is open.
   *
   * Sent with every plan like the exclusions are, and judged by the server:
   * a name that is taken comes back as a problem on that row rather than
   * being moved along, because somebody typed it. Issue #383.
   */
  const [renames, setRenames] = useState<ComponentRename[]>([]);
  const [renaming, setRenaming] = useState<string | null>(null);
  /** The plan narrowed to what is not here - the rows that stop an import - or all of it. */
  /** Which rows the plan shows: all, or those of one disposition - the renamed and the missing are what need a look. */
  const [showing, setShowing] = useState<'ALL' | ImportDisposition>('ALL');
  /** The plan at its full length rather than capped and scrolled inside. */
  const [planOpen, setPlanOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /*
   * Told apart from `busy` only so the button can say which of the two waits
   * this is: asking for the plan again is not importing, and a button that
   * says it is has somebody watching for a change that has not happened.
   */
  const [importing, setImporting] = useState(false);

  /* Wide enough that a row's kind, name, badge and buttons share a line; dragged bigger from any edge. */
  const sizing = useDialogSize({ storageKey: 'orknux.dialog.import-plan.size', open, minWidth: 420, minHeight: 240 });
  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog === null) return;
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    let current = true;
    setPlan(null);
    setBindings([]);
    setExclude([]);
    setRenames([]);
    setRenaming(null);
    setError(null);
    setImporting(false);
    setBusy(true);
    planFor([], [], [])
      .then((first) => {
        if (current) setPlan(first);
      })
      .catch((cause: unknown) => {
        if (current) setError(cause instanceof Error ? cause.message : t('Could not read that file.'));
      })
      .finally(() => {
        if (current) setBusy(false);
      });
    return () => {
      current = false;
    };
  }, [open, planFor]);

  /**
   * One answer, and the plan again with every answer so far.
   *
   * An empty choice takes the answer back rather than sending an empty one, so
   * the entry returns to the question it was.
   */
  async function answer(entry: ImportEntry, targetId: string) {
    if (entry.external === null) return;
    const external = entry.external;
    // Leaving an MCP server out is an answer to the same question, so choosing
    // it and choosing a server afterwards each undo the other. Issue #580.
    const leaving = targetId === LEAVE_OUT;
    const next = bindings
      .filter((binding) => !(binding.kind === external && binding.name === entry.name))
      .concat(targetId === '' || leaving ? [] : [{ kind: external, name: entry.name, targetId }]);
    const without = exclude
      .filter((one) => !excludes(one, entry))
      .concat(leaving ? [{ external, name: entry.name }] : []);
    setBindings(next);
    setExclude(without);
    await replan(next, without, renames);
  }

  /**
   * One row taken out of the import, or put back, and the plan again.
   *
   * Asked of the server rather than worked out here, for the reason the binding
   * step is: what leaving one component out costs the rest is a fact about the
   * file, and a dialog that decided it for itself would be the second reader -
   * the optimistic one, showing an import the mutation then refuses.
   */
  async function leaveOut(entry: ImportEntry, out: boolean) {
    const one: ComponentExclusion | null =
      entry.kind !== null
        ? { kind: entry.kind, name: entry.name }
        : entry.external !== null
          ? { external: entry.external, name: entry.name }
          : null;
    if (one === null) return;
    const next = exclude.filter((asked) => !excludes(asked, entry)).concat(out ? [one] : []);
    setExclude(next);
    await replan(bindings, next, renames);
  }

  /** One carried row given a name, or its name given back, and the plan again. */
  async function rename(entry: ImportEntry, targetName: string) {
    if (entry.kind === null) return;
    const kind = entry.kind;
    const wanted = targetName.trim();
    const next = renames
      .filter((one) => !(one.kind === kind && one.name === entry.name))
      .concat(wanted === '' || wanted === entry.name ? [] : [{ kind, name: entry.name, targetName: wanted }]);
    setRenames(next);
    setRenaming(null);
    await replan(bindings, exclude, next);
  }

  async function replan(withBindings: ComponentBinding[], without: ComponentExclusion[], named: ComponentRename[]) {
    setBusy(true);
    setError(null);
    try {
      setPlan(await planFor(withBindings, without, named));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('Could not read that file.'));
    }
    setBusy(false);
  }

  async function go() {
    setBusy(true);
    setImporting(true);
    setError(null);
    try {
      await commit(bindings, exclude, renames);
      onImported();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('Could not import it.'));
      setImporting(false);
      setBusy(false);
    }
  }

  const creating = plan?.entries.filter((entry) => entry.disposition === 'CREATE' || entry.disposition === 'RENAME')
    .length ?? 0;

  /*
   * What went that nobody asked to go.
   *
   * A component the file carries can be left out; one that is kept and cannot
   * do without it goes too, and this is the difference between the two. Counted
   * rather than listed, because each one already says on its own row which loss
   * took it - what is worth a line of its own is that it happened at all, since
   * the row somebody clicked is the only one they were looking at.
   */
  const alsoLeftOut = (plan?.entries ?? []).filter(
    (entry) =>
      entry.disposition === 'EXCLUDE' && !exclude.some((one) => excludes(one, entry)),
  ).length;

  /** Whether any row on this plan is a reference that this workspace has to satisfy. */
  const references = (plan?.entries ?? []).some((entry) => !entry.carried);

  /*
   * Everything the file holds has been left out.
   *
   * Worth its own sentence, because the ordinary refusal — "what it points at
   * has to exist here first" — would be describing a problem that is not there
   * and hiding the one that is.
   */
  const nothingLeft =
    (plan?.entries ?? []).some((entry) => entry.carried) &&
    (plan?.entries ?? []).every((entry) => !entry.carried || entry.disposition === 'EXCLUDE');

  /*
   * Everything the file points outward at that this workspace did not match on
   * its own — the ones still unanswered, and the ones answered here, which stay
   * so an answer can be changed or taken back. Leaving one out is an answer too.
   */
  const questions = (plan?.entries ?? []).filter(
    (entry) =>
      entry.external !== null &&
      (entry.disposition === 'MISSING' || entry.disposition === 'EXCLUDE' || chosenFor(bindings, entry) !== ''),
  );

  return (
    <dialog
      ref={dialogRef}
      className={`${dialogStyles.dialog} ${dialogStyles.dialogPlan} ${dialogStyles.dialogResizable}`}
      style={sizing.style}
      data-sized={sizing.sized || undefined}
      data-busy={busy || undefined}
      aria-busy={busy || undefined}
      onCancel={(event) => {
        // Escape mid-import would close on an import still running, and its
        // answer would then land on a dialog nobody is looking at.
        if (importing) event.preventDefault();
        else onClose();
      }}
      onClose={onClose}
    >
      <DialogEdges {...sizing.edgeProps} />
      <div className={dialogStyles.body}>
        <header className={dialogStyles.header}>
          <h2 className={dialogStyles.title}>{title}</h2>
        </header>

        {/*
          Drawn at once rather than after the loader's usual quiet spell: the
          sentence was already shown at once, and a large file's plan is a wait
          long enough that a still line reads as stuck.
        */}
        {open && plan === null && error === null && (
          <p className={dialogStyles.dialogMessage} data-import-loading="">
            <Loader label={t('Reading the file…')} delay={0} />
          </p>
        )}

        {plan !== null && (
          <>
            <p className={dialogStyles.dialogMessage}>
              {plan.importable
                ? `This will create ${creating} ${creating === 1 ? 'thing' : 'things'} in this workspace. Nothing that is already here is changed.`
                : nothingLeft
                  ? t('Everything this file carries has been left out, so there is nothing left to import. Keep at least one of them.')
                  : t('This cannot be imported yet. What it points at has to exist here first.')}
            </p>

            {/*
              Said once, above the list, because the list is where the absence
              would otherwise be a puzzle: half the rows offer Leave out and
              half do not, and the half that does not is the half where there is
              nothing to leave out. A row marked "Not here" is a name the file
              points at and never carried — removing it would remove a mention
              and leave whatever made it pointing at nowhere — so the fix for one
              of those is on the other side: make it here, bind it, or export
              again with everything included.
            */}
            {references && (
              <p className={styles.leaveOutLead}>
                Leave out anything the file <em>{t('carries')}</em> and it will not be created — what is kept then
                points at this workspace's own of that name, where there is one — or give it a name of your
                own here.{' '}
                {t('A tool or an MCP server an agent points at can be left out too, and the agent arrives without it.')}{' '}
                {t("So can an agent, a trigger, an action or a condition a workflow's node points at: the node arrives with nothing chosen, to be chosen before it is published.")}{' '}
                The rest of the list is what the file points at and does not carry, so there is nothing there
                to take away: those have to be here already, or be said to mean one of this workspace's own.
              </p>
            )}

            {alsoLeftOut > 0 && (
              <p className={styles.leaveOutCost} role="status">
                {alsoLeftOut === 1
                  ? t('One more was left out with it, because it cannot do without what you left out and this workspace has nothing to take its place.')
                  : `${alsoLeftOut} more were left out with it, because they cannot do without what you left out and this workspace has nothing to take their place.`}{' '}
                Each says so on its own row. Keep what you left out to bring them back.
              </p>
            )}

            {questions.length > 0 && (
              <BindingQuestions
                workspaceId={workspaceId}
                questions={questions}
                bindings={bindings}
                busy={busy}
                onAnswer={(entry, targetId) => void answer(entry, targetId)}
              />
            )}

            {(() => {
              // What needs a look first - a name that was taken, a thing that is not here - then the rest.
              const present = FILTER_ORDER.map((disposition) => ({
                disposition,
                count: plan.entries.filter((entry) => entry.disposition === disposition).length,
              })).filter((one) => one.count > 0);
              return (
                <div className={styles.planBar}>
                  {present.length > 1 && (
                    <div className={styles.planFilter} role="group" aria-label={t('Show')} data-testid="plan-filter">
                      <button
                        type="button"
                        className={showing === 'ALL' ? styles.planFilterOn : undefined}
                        aria-pressed={showing === 'ALL'}
                        onClick={() => setShowing('ALL')}
                        data-testid="plan-filter-all"
                      >
                        {tf('All ({count})', { count: plan.entries.length })}
                      </button>
                      {present.map(({ disposition, count }) => (
                        <button
                          key={disposition}
                          type="button"
                          className={showing === disposition ? styles.planFilterOn : undefined}
                          aria-pressed={showing === disposition}
                          onClick={() => setShowing(disposition)}
                          data-testid={`plan-filter-${disposition.toLowerCase()}`}
                        >
                          {`${DISPOSITION_LABEL[disposition]} (${count})`}
                        </button>
                      ))}
                    </div>
                  )}
                  <button
                    type="button"
                    className={styles.planExpand}
                    onClick={() => setPlanOpen((held) => !held)}
                    aria-expanded={planOpen}
                    data-testid="plan-expand"
                  >
                    {planOpen ? t('Collapse') : t('Expand')}
                  </button>
                </div>
              );
            })()}
            <ul className={`${styles.plan} ${planOpen ? styles.planOpen : ''}`} data-testid="import-plan">
              {plan.entries.filter((entry) => showing === 'ALL' || entry.disposition === showing).map((entry) => {
                const out = entry.disposition === 'EXCLUDE';
                return (
                  <li
                    className={out ? `${styles.entry} ${styles.entryLeftOut}` : styles.entry}
                    key={entryKey(entry)}
                  >
                    <span className={styles.entryHead}>
                      <span className={styles.entryKind}>{entryKindLabel(entry)}</span>
                      <span className={styles.entryName}>
                        {entry.name === entry.targetName ? entry.name : `${entry.name} → ${entry.targetName}`}
                      </span>
                      {/* Why, on the badge itself: a renamed row says which name was taken, a missing one what is not here. */}
                      <span
                        className={`${styles.badge} ${badgeOf(entry)}`}
                        title={entry.disposition === 'RENAME' || entry.disposition === 'MISSING' ? entry.detail.split('. ')[0] + '.' : undefined}
                        data-disposition={entry.disposition}
                      >
                        {DISPOSITION_LABEL[entry.disposition]}
                      </span>
                      {/*
                        A name of the person's own, for what the file carries.
                        The box opens on the row and the plan is asked again on
                        Enter or on leaving it; a taken name comes back as the
                        row's own problem. Issue #383.
                      */}
                      {entry.carried && !out && renaming === entryKey(entry) && (
                        <input
                          className={styles.entryRename}
                          value={typed}
                          autoFocus
                          spellCheck={false}
                          aria-label={`New name for ${entry.name}`}
                          onChange={(event) => setTyped(event.target.value)}
                          onKeyDown={(event) => {
                            if (event.key === 'Enter') void rename(entry, typed);
                            if (event.key === 'Escape') setRenaming(null);
                          }}
                          onBlur={() => void rename(entry, typed)}
                        />
                      )}
                      {entry.carried && !out && renaming !== entryKey(entry) && (
                        <button
                          type="button"
                          className={styles.entryAction}
                          disabled={busy}
                          onClick={() => {
                            setTyped(entry.targetName);
                            setRenaming(entryKey(entry));
                          }}
                          aria-label={`Rename ${entry.name}`}
                        >
                          {t('Rename')}
                        </button>
                      )}
                      {/*
                        Offered where the file holds the thing, and on the
                        references an agent can do without - a tool or an MCP
                        server it points at. Everything else on this list is a
                        name the file points at, and a control that offered to
                        remove one of those would be lying about what it does.
                      */}
                      {(entry.carried || entry.droppable) && (
                        <button
                          type="button"
                          className={styles.entryAction}
                          disabled={busy}
                          onClick={() => void leaveOut(entry, !out)}
                          aria-label={`${out ? 'Keep' : 'Leave out'} ${entry.name}`}
                        >
                          {out ? 'Keep' : t('Leave out')}
                        </button>
                      )}
                    </span>
                    <p className={styles.entryDetail}>{entry.detail}</p>
                  </li>
                );
              })}
            </ul>

            {plan.entries.some((entry) => entry.kind === 'WORKFLOW' && entry.disposition !== 'EXCLUDE') && (
              <p className={styles.arrival}>
                {t('A workflow arrives as a draft: publishing takes a copy of the graph to run from, and that first publish is yours to make once you have looked at what came. Its name belongs to the whole installation rather than to this workspace, so a copy landing beside the original is renamed rather than replacing it.')}
              </p>
            )}

            <p className={styles.summary}>
              Format version {plan.formatVersion}
              {plan.producedBy === null ? '' : `, from ${plan.producedBy}`}.
            </p>
          </>
        )}

        {error !== null && (
          <p className={dialogStyles.error} role="alert">
            {error}
          </p>
        )}

        <div className={dialogStyles.actions}>
          {/*
            The import itself is said at once: somebody pressed the button and
            a large workflow takes long enough that a changed label alone
            reads as nothing happening. Asking for the plan again usually
            answers in a blink, so it keeps the loader's quiet spell.
          */}
          {open && busy && plan !== null && (
            <span className={`${dialogStyles.actionsAside} ${styles.busy}`} data-import-loading="">
              {importing ? (
                <Loader key="importing" label={t('Importing…')} delay={0} size={24} />
              ) : (
                <Loader key="planning" label={t('Reading the file again…')} size={24} />
              )}
            </span>
          )}
          <button type="button" className={dialogStyles.ghost} onClick={onClose} disabled={busy}>
            {t('Cancel')}
          </button>
          <button
            type="button"
            className={dialogStyles.filled}
            onClick={() => void go()}
            disabled={busy || plan === null || !plan.importable}
            aria-busy={importing || undefined}
            data-import-confirm=""
          >
            {importing ? t('Importing…') : confirmLabel}
          </button>
        </div>
      </div>
    </dialog>
  );
}

/** The filter's buttons, in the order a reader wants them: what needs a look first. */
const FILTER_ORDER: ImportDisposition[] = ['RENAME', 'MISSING', 'CREATE', 'REUSE', 'EXCLUDE'];

interface BindingQuestionsProps {
  workspaceId: string;
  questions: ImportEntry[];
  bindings: ComponentBinding[];
  busy: boolean;
  onAnswer: (entry: ImportEntry, targetId: string) => void;
}

/**
 * A row per thing the file could not carry, and this workspace's own to point it at.
 *
 * The name on the left is the file's, shown and sent back exactly as the plan
 * gave it — for a model it reads as a provider and a model, but nothing here
 * takes it apart, because what makes it unique is the server's business.
 */
function BindingQuestions({ workspaceId, questions, bindings, busy, onAnswer }: BindingQuestionsProps) {
  const [choices, setChoices] = useState<Partial<Record<ExternalKind, BindingChoice[]>>>({});
  const [error, setError] = useState<string | null>(null);

  // Only the kinds actually asked about: a file naming no model has no business
  // fetching the workspace's models.
  const wanted = [...new Set(questions.map((entry) => entry.external))].filter(
    (kind): kind is ExternalKind => kind !== null,
  );
  const key = wanted.join(',');

  useEffect(() => {
    let current = true;
    setError(null);
    Promise.all(
      key
        .split(',')
        .filter((kind) => kind !== '')
        .map(async (kind) => [kind, await bindingChoices(workspaceId, kind as ExternalKind)] as const),
    )
      .then((loaded) => {
        if (current) setChoices(Object.fromEntries(loaded));
      })
      .catch((cause: unknown) => {
        if (current) setError(cause instanceof Error ? cause.message : t('Could not load what is here.'));
      });
    return () => {
      current = false;
    };
  }, [workspaceId, key]);

  return (
    <section className={styles.questions}>
      <p className={styles.questionsLead}>
        {t('Some of what this file points at is kept beside a credential, so no export could carry it — the file has the name and nothing else. Say which of this workspace\'s own each name means.')}
      </p>

      {error !== null && (
        <p className={dialogStyles.error} role="alert">
          {error}
        </p>
      )}

      <ul className={styles.questionList}>
        {questions.map((entry) => {
          const kind = entry.external as ExternalKind;
          const offered = choices[kind];
          return (
            <li className={styles.question} key={entryKey(entry)}>
              <span className={styles.questionHead}>
                <span className={styles.entryKind}>{EXTERNAL_LABEL[kind]}</span>
                <span className={styles.entryName}>{entry.name}</span>
              </span>
              <div className={`${dialogStyles.inputWrapper} ${styles.picker}`}>
                <Select
                  className={`${dialogStyles.input} ${dialogStyles.select}`}
                  value={entry.disposition === 'EXCLUDE' ? LEAVE_OUT : chosenFor(bindings, entry)}
                  aria-label={`Which ${EXTERNAL_LABEL[kind].toLowerCase()} ${entry.name} means here`}
                  disabled={busy || offered === undefined}
                  onChange={(picked) => onAnswer(entry, picked)}
                  chevron={false}
                >
                  <option value="">
                    {offered === undefined
                      ? 'Loading…'
                      : offered.length === 0
                        ? t('Nothing here to point it at — make one first')
                        : t('Choose one…')}
                  </option>
                  {(offered ?? []).map((choice) => (
                    <option key={choice.id} value={choice.id}>
                      {choice.note === null ? choice.label : `${choice.label} — ${choice.note}`}
                    </option>
                  ))}
                  {/*
                    The way past a server that exists nowhere here, short of
                    making one: an agent's MCP server is a grant like a tool,
                    and the agent arrives without it. Issue #580.
                  */}
                  {entry.droppable && (
                    <option
                      value={LEAVE_OUT}
                      data-hint={kind === 'MODEL' ? t('Choose a model for the agent later.') : t('The agent arrives without it.')}
                    >
                      {t('Leave it out')}
                    </option>
                  )}
                </Select>
                <img src={chevronDownIcon} alt="" width={12} height={12} />
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** The choice in a binding question that leaves the reference out; never a row id. */
const LEAVE_OUT = 'leave-out';

/** Whether one exclusion asked for is the one this plan entry answers. */
function excludes(one: ComponentExclusion, entry: ImportEntry): boolean {
  return one.name === entry.name && (one.kind ?? null) === entry.kind && (one.external ?? null) === entry.external;
}

/** Which row was chosen for one question, or "" while none has been. */
function chosenFor(bindings: ComponentBinding[], entry: ImportEntry): string {
  return (
    bindings.find((binding) => binding.kind === entry.external && binding.name === entry.name)?.targetId ?? ''
  );
}

/**
 * Unique across a plan.
 *
 * A name can be a component's, an external's and a variable's at once — and,
 * once something is left out, a component's and a *reference to* a component's
 * at the same time: the file's copy of Send Slack Message is left out on one
 * row while the next says what is kept will point at this workspace's own of
 * that name. Two rows, both true, and they need two keys.
 */
function entryKey(entry: ImportEntry): string {
  return `${entry.carried ? 'held' : 'ref'}:${entry.kind ?? entry.external ?? 'VARIABLE'}:${entry.name}`;
}

/** "Function", "MCP server", "Variable" — the three things an entry can be about. */
function entryKindLabel(entry: ImportEntry): string {
  if (entry.kind !== null) return KIND_LABEL[entry.kind];
  if (entry.external !== null) return EXTERNAL_LABEL[entry.external];
  return 'Variable';
}

export interface UseTemplateButtonProps {
  workspaceId: string;
  /** The page's kind, so the picker offers only templates that hold one. */
  kind: ComponentKind;
  /** Called once something was created, so the list reloads. */
  onImported: () => void;
  label?: string;
}

/**
 * The header control beside Import: the same import, from a stored file.
 *
 * A template is an export the installation keeps, so this is the upload with the
 * file already chosen — same plan, same renaming on collision, same refusal for
 * a variable this workspace does not have. What it adds is the picker, and the
 * one sentence the picker exists to say: a template holds a copy taken when it
 * was published and does not follow what it was made from.
 */
export function UseTemplateButton({ workspaceId, kind, onImported, label = t('Use template') }: UseTemplateButtonProps) {
  const [picking, setPicking] = useState(false);
  const [templates, setTemplates] = useState<ComponentTemplate[] | null>(null);
  /* Every template ticked, used together as one import. Empty while none is being used. */
  const [chosen, setChosen] = useState<ComponentTemplate[]>([]);
  const [error, setError] = useState<string | null>(null);

  function open() {
    setPicking(true);
    setTemplates(null);
    setError(null);
    fetchComponentTemplates(kind)
      .then(setTemplates)
      .catch((cause: unknown) =>
        setError(cause instanceof Error ? cause.message : t('Could not load the templates.')),
      );
  }

  // A string rather than the array, so the plan is asked for again only when the choice changes.
  const templateIds = chosen.map((template) => template.id).join(',');
  const planFor = useCallback(
    (bindings: ComponentBinding[], exclude: ComponentExclusion[], rename: ComponentRename[]) =>
      componentTemplatePlan(workspaceId, templateIds.split(','), bindings, exclude, rename),
    [workspaceId, templateIds],
  );
  const commit = useCallback(
    (bindings: ComponentBinding[], exclude: ComponentExclusion[], rename: ComponentRename[]) =>
      useComponentTemplate(workspaceId, templateIds.split(','), bindings, exclude, rename),
    [workspaceId, templateIds],
  );

  return (
    <>
      <button type="button" className={styles.importButton} onClick={open}>
        {label}
      </button>
      <TemplatePicker
        open={picking}
        templates={templates}
        error={picking ? error : null}
        onChoose={(templates) => {
          setChosen(templates);
          setPicking(false);
        }}
        onClose={() => setPicking(false)}
      />
      <ImportDialog
        open={chosen.length > 0}
        title={chosen.length === 1 ? `Use ${chosen[0].name}` : tf('Use {count} templates', { count: chosen.length })}
        workspaceId={workspaceId}
        planFor={planFor}
        commit={commit}
        confirmLabel={chosen.length === 1 ? t('Use template') : t('Use templates')}
        onClose={() => setChosen([])}
        onImported={() => {
          setChosen([]);
          onImported();
        }}
      />
    </>
  );
}

interface TemplatePickerProps {
  open: boolean;
  /** Null while they are still being fetched. */
  templates: ComponentTemplate[] | null;
  error: string | null;
  /** The ones ticked, in the list's order. */
  onChoose: (templates: ComponentTemplate[]) => void;
  onClose: () => void;
}

/**
 * What is on offer, and what each one holds.
 *
 * A template this installation can no longer read is still listed, greyed, with
 * the reason on it — the envelope's own refusal, in the words it uses. Leaving it
 * out would have somebody hunting for a template an administrator can plainly
 * see on the Templates page.
 */
function TemplatePicker({ open, templates, error, onChoose, onClose }: TemplatePickerProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [ticked, setTicked] = useState<string[]>([]);

  const sizing = useDialogSize({ storageKey: 'orknux.dialog.template-picker.size', open, minWidth: 360, minHeight: 200 });

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog === null) return;
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
    if (open) setTicked([]);
  }, [open]);

  function toggle(id: string) {
    setTicked((held) => (held.includes(id) ? held.filter((one) => one !== id) : [...held, id]));
  }

  return (
    <dialog
      ref={dialogRef}
      className={`${dialogStyles.dialog} ${dialogStyles.dialogWide} ${dialogStyles.dialogResizable}`}
      style={sizing.style}
      data-sized={sizing.sized || undefined}
      onCancel={onClose}
      onClose={onClose}
    >
      <DialogEdges {...sizing.edgeProps} />
      <div className={dialogStyles.body}>
        <header className={dialogStyles.header}>
          <span className={dialogStyles.titleRow}>
            <h2 className={dialogStyles.title}>{t('Use a template')}</h2>
            <FieldHint label={t('Use a template')}>
              {t('Templates are published for the whole installation. Each holds a copy taken when it was published — it does not follow whatever it was made from, so what arrives is what was there that day. Nothing already here is changed: a name that is taken is renamed.')}
            </FieldHint>
          </span>
        </header>

        {templates === null && error === null && <p className={dialogStyles.dialogMessage}>{t('Loading…')}</p>}

        {templates !== null && templates.length === 0 && (
          <p className={dialogStyles.dialogMessage}>
            {t('There are no templates holding one of these yet. An administrator publishes them on the Templates page.')}
          </p>
        )}

        {templates !== null && templates.length > 0 && (
          <ul className={styles.templates}>
            {templates.map((template) => (
              <li className={styles.template} key={template.id}>
                <label
                  className={`${styles.templateChoice} ${template.usable ? '' : styles.templateChoiceOff}`}
                  data-testid="template-choice"
                >
                  <input
                    type="checkbox"
                    className={styles.templateTick}
                    checked={ticked.includes(template.id)}
                    onChange={() => toggle(template.id)}
                    disabled={!template.usable}
                  />
                  <span className={styles.templateText}>
                    <span className={styles.templateName}>{template.name}</span>
                    {template.description !== null && (
                      <span className={styles.templateNote}>{template.description}</span>
                    )}
                    <span className={template.usable ? styles.templateMeta : styles.templateProblem}>
                      {template.usable ? contentsSummary(template) : template.problem}
                      {template.usable && template.fromPlugin !== null && ` · ${tf('from the {name} plugin', { name: template.fromPlugin })}`}
                    </span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
        )}

        {error !== null && (
          <p className={dialogStyles.error} role="alert">
            {error}
          </p>
        )}

        <div className={dialogStyles.actions}>
          <button type="button" className={dialogStyles.ghost} onClick={onClose}>
            {t('Cancel')}
          </button>
          <button
            type="button"
            className={dialogStyles.filled}
            disabled={ticked.length === 0}
            onClick={() => onChoose((templates ?? []).filter((template) => ticked.includes(template.id)))}
          >
            {ticked.length > 1 ? tf('Use {count} templates', { count: ticked.length }) : t('Use template')}
          </button>
        </div>
      </div>
    </dialog>
  );
}

export interface SaveAsTemplateButtonProps extends Omit<ExportComponentButtonProps, 'kind'> {
  /** What is published, for a component; left out where [save] publishes it instead. */
  kind?: ComponentKind;
  /** Renders nothing when false: publishing is installation-wide. */
  canPublish: boolean;
  /**
   * How to publish something that is not a component - a model, whose template
   * carries its provider and is published by its own mutation. Given, the
   * dialog offers no depth: what travels is decided by the thing itself.
   */
  save?: (input: { name: string; description: string | null; replace: boolean }) => Promise<unknown>;
}

/**
 * The row action that publishes this component for the whole installation.
 *
 * Export, download, upload reaches the same row and works — this exists because
 * somebody looking at a function they want to share should not have to leave the
 * page, and because a file that travels through a Downloads folder is a file
 * that can be edited on the way. The server exports it here, with the exporter
 * the download uses, so both routes store the same bytes.
 *
 * Administrators only, and it renders nothing for anybody else rather than
 * offering a button the server refuses.
 */
export function SaveAsTemplateButton({
  workspaceId,
  kind,
  id,
  name,
  className,
  canPublish,
  save,
}: SaveAsTemplateButtonProps) {
  const [open, setOpen] = useState(false);

  if (!canPublish) return null;

  return (
    <>
      <button
        type="button"
        className={className ?? styles.rowAction}
        onClick={() => setOpen(true)}
        aria-label={`Save ${name} as a template`}
        title={`Save ${name} as a template`}
      >
        <img src={layersIcon} alt="" width={14} height={14} />
      </button>
      <SaveAsTemplateDialog
        open={open}
        workspaceId={workspaceId}
        kind={kind}
        id={id}
        name={name}
        onClose={() => setOpen(false)}
        save={save}
      />
    </>
  );
}

interface SaveAsTemplateDialogProps extends Omit<ExportComponentButtonProps, 'kind'> {
  kind?: ComponentKind;
  save?: SaveAsTemplateButtonProps['save'];
  open: boolean;
  onClose: () => void;
}

function SaveAsTemplateDialog({ open, workspaceId, kind, id, name, save, onClose }: SaveAsTemplateDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [templateName, setTemplateName] = useState(name);
  /*
   * Its own names, because every row of a list mounts one of these. Shared,
   * the radios were one group across the page - choosing in the dialog that
   * is open unchecked it, and its dot stayed empty - and the labels pointed
   * at the first row's boxes.
   */
  const own = useId();
  const [description, setDescription] = useState('');
  const [depth, setDepth] = useState<ExportDepth>('DEEP');
  const [leaveOut, setLeaveOut] = useState<ComponentRef[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /*
   * The names templates already have, read when the dialog opens, so a name
   * that would replace one is said before anybody presses anything: the
   * warning shows as the name is typed and the button reads Replace template,
   * and one press does it. Publishing again under a name is how a template is
   * brought up to date. Compared as the server compares, ignoring case.
   *
   * [refusedFor] is the fallback for a list read before somebody else
   * published that name: the server refuses, and the same warning shows.
   */
  const [existing, setExisting] = useState<string[]>([]);
  const [refusedFor, setRefusedFor] = useState<string | null>(null);
  const wanted = templateName.trim();
  const taken =
    existing.find((one) => one.toLowerCase() === wanted.toLowerCase()) ??
    (refusedFor !== null && refusedFor.toLowerCase() === wanted.toLowerCase() ? refusedFor : null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog === null) return;
    if (open && !dialog.open) {
      setTemplateName(name);
      setDescription('');
      setDepth('DEEP');
      setLeaveOut([]);
      setBusy(false);
      setError(null);
      setRefusedFor(null);
      setExisting([]);
      // Every template's name: one installation-wide list, which is what the server holds names unique across.
      fetchComponentTemplates()
        .then((all) => setExisting(all.map((one) => one.name)))
        .catch(() => setExisting([]));
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open, name]);

  async function publish() {
    setBusy(true);
    setError(null);
    const replace = taken !== null;
    try {
      const input = {
        name: templateName.trim(),
        description: description.trim() === '' ? null : description.trim(),
        replace,
      };
      if (save !== undefined) await save(input);
      else if (kind !== undefined) {
        await saveComponentAsTemplate(workspaceId, kind, id, depth, input, depth === 'DEEP' ? leaveOut : []);
      }
      // Published is the end of it: a second dialog saying so was one more thing to close.
      setBusy(false);
      onClose();
      return;
    } catch (cause) {
      if (cause instanceof ApiError && cause.code === 'TemplateNameTaken' && !replace) {
        setRefusedFor(templateName.trim());
      } else {
        setError(cause instanceof Error ? cause.message : t('Could not publish it.'));
      }
    }
    setBusy(false);
  }

  return (
    <dialog ref={dialogRef} className={dialogStyles.dialog} onCancel={onClose} onClose={onClose}>
      <div className={dialogStyles.body}>
        <header className={dialogStyles.header}>
          <span className={dialogStyles.titleRow}>
            <h2 className={dialogStyles.title}>Save {name} as a template</h2>
            <FieldHint label={t('Save as a template')}>
              Every workspace on this installation is offered it. It stores a copy taken now: editing{' '}
              {name} afterwards does not change the template, and replacing its file on the Templates page
              is what brings it up to date.
            </FieldHint>
          </span>
        </header>

            <div className={dialogStyles.field}>
              <label className={dialogStyles.label} htmlFor={`${own}-name`}>{t('Name')}</label>
              <input
                id={`${own}-name`}
                className={dialogStyles.input}
                value={templateName}
                onChange={(event) => setTemplateName(event.target.value)}
                maxLength={120}
              />
            </div>
            <div className={dialogStyles.field}>
              <label className={dialogStyles.label} htmlFor={`${own}-description`}>
                {t('Description')}
              </label>
              <textarea
                id={`${own}-description`} data-template-description=""
                className={`${dialogStyles.input} ${dialogStyles.textarea} ${dialogStyles.textareaAlone}`}
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                maxLength={1000}
                rows={3}
                placeholder={t('What it is for, and when somebody would reach for it')}
              />
            </div>

            {save === undefined && <div className={styles.choices}>
              <label className={`${styles.choice} ${depth === 'DEEP' ? styles.choiceSelected : ''}`}>
                <input
                  type="radio"
                  name={`${own}-depth`}
                  checked={depth === 'DEEP'}
                  onChange={() => setDepth('DEEP')}
                />
                <span className={styles.choiceText}>
                  <span className={styles.choiceTitle}>{t('Everything it uses')}</span>
                  <span className={styles.choiceNote}>
                    {t('So it lands in a workspace that has none of this yet.')}
                  </span>
                </span>
              </label>
              <label className={`${styles.choice} ${depth === 'SHALLOW' ? styles.choiceSelected : ''}`}>
                <input
                  type="radio"
                  name={`${own}-depth`}
                  checked={depth === 'SHALLOW'}
                  onChange={() => setDepth('SHALLOW')}
                />
                <span className={styles.choiceText}>
                  <span className={styles.choiceTitle}>{t('This one only')}</span>
                  <span className={styles.choiceNote}>
                    {t('For workspaces that already have what it points at; using it refuses where they do not.')}
                  </span>
                </span>
              </label>
            </div>}

            {save === undefined && kind !== undefined && open && depth === 'DEEP' && (
              <ExportContents workspaceId={workspaceId} kind={kind} id={id} leaveOut={leaveOut} onChange={setLeaveOut} />
            )}

        {taken !== null && (
          <p className={dialogStyles.caution} role="alert" data-template-taken="">
            {tf('A template called {name} already exists. Publishing replaces its contents and description.', { name: taken })}
          </p>
        )}
        {error !== null && (
          <p className={dialogStyles.error} role="alert">
            {error}
          </p>
        )}

        <div className={dialogStyles.actions}>
          <button type="button" className={dialogStyles.ghost} onClick={onClose} disabled={busy}>
            {t('Cancel')}
          </button>
          <button
            type="button"
            className={dialogStyles.filled}
            onClick={() => void publish()}
            disabled={busy || templateName.trim() === ''}
            data-template-publish=""
          >
            {busy ? t('Publishing…') : taken !== null ? t('Replace template') : t('Publish template')}
          </button>
        </div>
      </div>
    </dialog>
  );
}

function badgeOf(entry: ImportEntry): string {
  switch (entry.disposition) {
    case 'CREATE':
      return styles.badgeCreate;
    case 'RENAME':
      return styles.badgeRename;
    case 'REUSE':
      return styles.badgeReuse;
    case 'MISSING':
      return styles.badgeMissing;
    case 'EXCLUDE':
      return styles.badgeExclude;
  }
}

export const transferStyles = styles;
