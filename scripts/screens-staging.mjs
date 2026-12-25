/**
 * The gate between the browser and `public/screens/`.
 *
 * The capture used to write straight into the folder the manual serves its
 * pictures from, which meant a run that died halfway left the documentation
 * half old and half new - or, worse, one picture replaced by a partly written
 * file that no reader could tell from a real one. And a capture that
 * *succeeded* could still be a picture of nothing: the stand-in model these
 * are taken against answers "There is nothing here I can draw" when it has
 * nothing to draw, and a screenshot of that sentence is not a picture of the
 * feature the chapter beside it describes.
 *
 * So the captures land in a fresh empty staging folder of their own, and only
 * a run in which every expected picture is present, non-empty and free of the
 * fallback sentence reaches `public/screens/` - copied there at the end, in
 * one pass, by `finalizeCaptures`. Anything short of that prints the exact
 * names it could not take and leaves what is published exactly as it was.
 *
 * Kept apart from `screenshots.mjs` so the gate can be tested without a
 * browser: `scripts/screenshots-atomic-check.mjs` exercises this file against
 * temporary folders in milliseconds.
 */
import { copyFile, mkdir, mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/**
 * What the scripted stand-in model answers when it has nothing to draw.
 *
 * Whatever page shows this sentence is a page whose picture would teach a
 * reader that the feature answered when it did not, so a capture that shows
 * it is refused rather than filed.
 */
export const MODEL_FALLBACK_TEXT = 'There is nothing here I can draw';

/** Whether a page's own text is the scripted model apologising. */
export function pageShowsModelFallback(text) {
  return typeof text === 'string' && text.includes(MODEL_FALLBACK_TEXT);
}

/**
 * A fresh, empty staging folder, used for one run and removed by it.
 *
 * In the system's own temporary directory rather than beside the target: a
 * leftover folder inside `public/` would be served, and a leftover folder
 * anywhere in the repository is one more thing a diff has to explain. Fresh
 * rather than reused, so no picture of a previous run can survive into this
 * one and pass the presence check below.
 */
export async function makeStagingDir() {
  return mkdtemp(join(tmpdir(), 'orknux-screens-'));
}

/** The size of a file, and zero where there is none - empty is as bad as absent. */
async function byteSize(path) {
  try {
    return (await stat(path)).size;
  } catch {
    return 0;
  }
}

/**
 * What the capture left behind, checked against what it was asked for.
 *
 * `failed` is the capture's own account of what went wrong - pairs of
 * `[name, reason]` - and takes precedence: a shot that failed has had whatever
 * half-written file it left taken back already, so its absence is the reason,
 * not a second one. A shot that claims success but wrote nothing, or nothing
 * worth having, is named here instead.
 */
export async function verifyCaptures({ stagingDir, expected, failed = [] }) {
  const reasons = new Map(failed);
  const missing = [];
  for (const name of expected) {
    const reason = reasons.get(name);
    if (reason !== undefined) {
      missing.push({ name, reason });
      continue;
    }
    const size = await byteSize(join(stagingDir, `${name}.png`));
    if (size === 0) missing.push({ name, reason: 'no picture was written, or the file is empty' });
  }
  return { ok: missing.length === 0, missing };
}

/**
 * The commit: every name copied over what the manual serves now.
 *
 * Only ever called with every expected picture verified present and
 * non-empty, which is what makes this safe to run against a folder readers
 * are using - the check happened in `verifyCaptures`, so nothing here can
 * half-arrive. The staging folder goes with it: one run, one folder, no
 * leftovers.
 */
export async function commitStaging({ stagingDir, target, names }) {
  await mkdir(target, { recursive: true });
  for (const name of names) {
    await copyFile(join(stagingDir, `${name}.png`), join(target, `${name}.png`));
  }
  await rm(stagingDir, { recursive: true, force: true });
}

/**
 * The whole gate, as the capture script calls it.
 *
 * Verifies, and then either names what is missing and leaves `target` byte
 * for byte as it was, or copies everything through and says what was
 * published. The staging folder is removed on both paths, so a failed run
 * costs nothing but the run itself.
 */
export async function finalizeCaptures({ stagingDir, target, expected, failed = [], out = console }) {
  const verdict = await verifyCaptures({ stagingDir, expected, failed });
  if (!verdict.ok) {
    out.error(`\n${verdict.missing.length} of ${expected.length} could not be taken; public/screens/ is left untouched:`);
    for (const { name, reason } of verdict.missing) out.error(`  ${name}: ${reason}`);
    await rm(stagingDir, { recursive: true, force: true });
    return { ok: false, missing: verdict.missing };
  }
  await commitStaging({ stagingDir, target, names: [...expected] });
  return { ok: true, copied: [...expected] };
}
