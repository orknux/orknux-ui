import type { KeyboardEvent } from 'react';

import { t } from '../../i18n';
import styles from './TemplateMarketplace.module.css';

interface Point {
  key: string;
  name: string;
  x: number;
  y: number;
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function point(node: unknown): Point | null {
  if (!record(node) || typeof node.key !== 'string' || typeof node.x !== 'number' || typeof node.y !== 'number'
    || !Number.isFinite(node.x) || !Number.isFinite(node.y)) return null;
  const name = typeof node.name === 'string' && node.name ? node.name : String(node.kind ?? node.key);
  return { key: node.key, name, x: node.x, y: node.y };
}

/** One workflow as it is laid out. With [onPick] each step is a button, and the one [picked] is marked. */
export function Drawing({ workflow, picked, onPick }: { workflow: Record<string, unknown>; picked?: string | null; onPick?: (key: string) => void }) {
  if (!Array.isArray(workflow.nodes)) return null;
  const nodes = workflow.nodes.map(point).filter((node) => node !== null);
  if (!nodes.length) return null;
  const byKey = new Map(nodes.map(node => [node.key, node]));
  let left = nodes[0].x;
  let right = left;
  let top = nodes[0].y;
  let bottom = top;
  for (const node of nodes) {
    left = Math.min(left, node.x);
    right = Math.max(right, node.x);
    top = Math.min(top, node.y);
    bottom = Math.max(bottom, node.y);
  }
  const edges: unknown[] = Array.isArray(workflow.edges) ? workflow.edges : [];
  return (
    <figure className={styles.preview}>
      <figcaption>{String(workflow.name ?? '')}</figcaption>
      <svg role={onPick === undefined ? 'img' : 'group'} aria-label={t('Workflow layout')} viewBox={`${left - 96} ${top - 36} ${right - left + 192} ${bottom - top + 72}`}>
        {edges.map((edge, index) => {
          if (!record(edge)) return null;
          const from = byKey.get(String(edge.source));
          const to = byKey.get(String(edge.target));
          if (!from || !to) return null;
          return <line key={index} x1={from.x} y1={from.y} x2={to.x} y2={to.y} />;
        })}
        {nodes.map(node => (
          <g key={node.key} transform={`translate(${node.x} ${node.y})`} data-template-step={onPick === undefined ? undefined : node.key}
            {...(onPick === undefined ? {} : {
              role: 'button', tabIndex: 0, 'aria-label': node.name, 'aria-pressed': picked === node.key, className: styles.pick,
              onClick: () => onPick(node.key),
              onKeyDown: (event: KeyboardEvent) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onPick(node.key); } },
            })}>
            <title>{node.name}</title>
            <rect x={-82} y={-21} width={164} height={42} rx={6} />
            <text textAnchor="middle" dominantBaseline="middle">
              {node.name.length > 18 ? node.name.slice(0, 17) + '…' : node.name}
            </text>
          </g>
        ))}
      </svg>
    </figure>
  );
}

export function WorkflowPreview({ envelope }: { envelope: string }) {
  let parsed: unknown;
  try {
    parsed = JSON.parse(envelope);
  } catch {
    return <p role="alert">{t('Invalid template file.')}</p>;
  }
  if (!record(parsed) || !Array.isArray(parsed.components)) return null;
  return parsed.components.map((item: unknown, index: number) =>
    record(item) && item.kind === 'WORKFLOW' ? <Drawing key={index} workflow={item} /> : null,
  );
}
