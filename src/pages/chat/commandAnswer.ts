import { t, tf } from '../../i18n';

/**
 * A slash command's answer, as the chat shows it.
 *
 * The server answers every command with what its orknux tool said, which is
 * JSON, and leaves the formatting to each surface (ChatCommands says why). The
 * chat drew that JSON as it came, so /schedules was a wall of braces. Here it
 * becomes markdown the message already knows how to draw: a table for a list,
 * a line with a link for one thing started or filed, the sentence for a
 * refusal. Anything not recognised is shown as a code block - still the whole
 * answer, never less of it.
 */
export function commandAnswer(command: string, answer: string): string {
  let parsed: unknown;
  try {
    parsed = JSON.parse(answer);
  } catch {
    return answer;
  }
  if (!isRecord(parsed)) return fenced(answer);
  if (typeof parsed.error === 'string') return parsed.error;

  switch (command.toLowerCase()) {
    case 'schedules':
      return schedules(parsed) ?? fenced(answer);
    case 'runs':
      return runs(parsed) ?? fenced(answer);
    default:
      return oneThing(parsed) ?? fenced(answer);
  }
}

type Row = Record<string, unknown>;

function isRecord(value: unknown): value is Row {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function fenced(text: string): string {
  let pretty = text;
  try {
    pretty = JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    /* shown as it came */
  }
  return '```json\n' + pretty + '\n```';
}

/** A cell that cannot break the table it sits in. */
function cell(value: unknown): string {
  if (value === null || value === undefined || value === '') return '—';
  return String(value).replace(/\|/g, '\\|').replace(/\s*\n\s*/g, ' ');
}

function when(value: unknown): string {
  if (typeof value !== 'string') return '—';
  const at = new Date(value);
  if (Number.isNaN(at.getTime())) return cell(value);
  return at.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

function linked(label: string, url: unknown): string {
  return typeof url === 'string' && url !== '' ? `[${label.replace(/[[\]]/g, '')}](${url})` : label;
}

function schedules(answer: Row): string | null {
  const coming = answer.coming;
  if (!Array.isArray(coming)) return null;
  if (coming.length === 0) return typeof answer.note === 'string' ? answer.note : t('Nothing is scheduled in this workspace.');
  const rows = coming.filter(isRecord);
  const lines = [
    tf('**{count} scheduled** in this workspace', { count: String(rows.length) }),
    '',
    `| ${t('Next', 'when next')} | ${t('What')} | ${t('Kind')} | ${t('Who')} | ${t('Schedule')} |`,
    '|---|---|---|---|---|',
    ...rows.map((row) => `| ${when(row.next)} | ${cell(row.what)} | ${cell(row.kind)} | ${cell(row.who)} | ${cell(row.when)} |`),
  ];
  return lines.join('\n');
}

function runs(answer: Row): string | null {
  const executions = answer.executions;
  if (!Array.isArray(executions)) return null;
  if (executions.length === 0) return t('No runs in this workspace yet.');
  const rows = executions.filter(isRecord);
  const lines = [
    tf('**{shown} most recent runs** of {total}', { shown: String(rows.length), total: cell(answer.total) }),
    '',
    `| ${t('Run', 'a run')} | ${t('Workflow')} | ${t('Status')} | ${t('Started')} | ${t('Took')} |`,
    '|---|---|---|---|---|',
    ...rows.map((row) => {
      const took = typeof row.durationSeconds === 'number' ? `${Math.round(row.durationSeconds)} s` : '—';
      const status = typeof row.error === 'string' && row.error !== '' ? `${cell(row.status)}: ${cell(row.error)}` : cell(row.status);
      return `| ${linked(`#${cell(row.id)}`, row.url)} | ${cell(row.workflow)} | ${status} | ${when(row.startedAt)} | ${took} |`;
    }),
  ];
  return lines.join('\n');
}

/** A workflow started or an issue filed: one line, linked to where it can be followed. */
function oneThing(answer: Row): string | null {
  if (answer.started !== undefined) {
    return tf('Started {workflow}: {run} ({status}).', {
      workflow: cell(answer.workflow),
      run: linked(tf('run #{id}', { id: cell(answer.started) }), answer.url),
      status: cell(answer.status).toLowerCase(),
    });
  }
  const issue = isRecord(answer.issue) ? answer.issue : answer;
  if (issue.number !== undefined && typeof issue.title === 'string') {
    return tf('Filed {issue}.', { issue: linked(`#${cell(issue.number)} ${issue.title}`, issue.url ?? answer.url) });
  }
  return null;
}
