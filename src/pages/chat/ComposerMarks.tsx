import { Fragment } from 'react';
import { composerSegments, type MarkedPiece } from './commandMarks';
import styles from './ChatPage.module.css';

/**
 * What the composer's overlay draws over the typed text, which it holds
 * invisible so every mark lands on the words the box itself draws: a tint on
 * a command, and a band behind a fenced block.
 *
 * The band is all a block can be given. The box is one textarea in one font,
 * and the overlay must break its lines exactly where the box does or the
 * marks drift away from the caret - so the code inside a fence cannot be
 * drawn in the code face, and its text cannot be recoloured either, the box
 * being the one that draws it. What the overlay can do is lie over it: a
 * tinted band with an edge on the left for the block, and the fence lines
 * veiled in the box's own colour, which dims the backticks beneath.
 */
export function ComposerMarks({ draft, pieces }: { draft: string; pieces: MarkedPiece[] }) {
  return (
    <>
      {composerSegments(draft, pieces).map((segment, at) =>
        segment.kind === 'text' ? (
          <Fragment key={at}>
            {segment.pieces.map((piece, index) =>
              piece.command ? (
                <span key={index} className={styles.composerCommand} data-composer-command="">
                  {piece.text}
                </span>
              ) : (
                <Fragment key={index}>{piece.text}</Fragment>
              ),
            )}
          </Fragment>
        ) : (
          <span key={at} className={styles.composerCode} data-composer-code="">
            {segment.lines.map((line, index) => (
              <Fragment key={index}>
                {index > 0 && '\n'}
                {line.fence ? (
                  <>
                    {/*
                      Only the backticks are covered. Covering the whole line hid whatever was typed on it - a
                      language, or words typed right after ``` - so the box looked as if it took nothing.
                    */}
                    {line.text.match(/^\s*/)?.[0]}
                    <span className={styles.composerFence} data-composer-fence="">
                      {line.text.replace(/^\s*/, '').match(/^`+/)?.[0] ?? ''}
                    </span>
                    {line.text.replace(/^\s*`+/, '')}
                  </>
                ) : (
                  // An empty line is given a zero-width space, so a block's last line, empty while it is being typed, still takes its height.
                  line.text || '​'
                )}
              </Fragment>
            ))}
          </span>
        ),
      )}
    </>
  );
}
