import type { ReactNode } from 'react';

import styles from '../login/LoginPage.module.css';

/**
 * A translated sentence with its {placeholders} filled by drawn pieces rather
 * than text, so a name can be set apart from the words around it.
 */
export function filled(sentence: string, pieces: Record<string, ReactNode>): ReactNode[] {
  return sentence.split(/(\{\w+\})/).map((part, at) => {
    const key = /^\{(\w+)\}$/.exec(part)?.[1];
    return key !== undefined && key in pieces ? <span key={at}>{pieces[key]}</span> : part;
  });
}

/** A Slack user's name drawn as Slack draws a mention, so whose account this is cannot be read past. */
export function Mention({ name }: { name: string }) {
  return <span className={styles.mention} data-slack-mention="">{name}</span>;
}

