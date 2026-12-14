import { splitCode } from './markdownMath';

/**
 * A link written in Slack's spelling, `<https://…|words>`, read as the link it is.
 *
 * Models that also answer in Slack write links the way Slack wants them and
 * carry the habit into a chat here, where markdown reads the angle brackets
 * as an autolink and the bar and the words as part of the address: what was
 * drawn was one long link ending in the first word, and the rest of the words
 * and a stray `>` after it. Whatever told the model, the reader should get a
 * link with its words, so the spelling is rewritten to markdown's before it is
 * parsed. Only an address with a scheme counts, and code is left as written.
 */
export function normaliseLinks(source: string): string {
  if (!source.includes('|')) return source;
  return splitCode(source)
    .map(([text, code]) =>
      code
        ? text
        : text.replace(/<((?:https?|mailto):[^\s|<>]+)\|([^<>\n]+?)>/g, (_, address: string, words: string) =>
            `[${words.trim().replace(/[[\]]/g, (bracket) => `\\${bracket}`)}](<${address}>)`,
          ),
    )
    .join('');
}
