import { useId } from 'react';
import type { ProviderType } from '../api/models';
import anthropicLogo from '../assets/provider-anthropic.svg?raw';
import geminiLogo from '../assets/provider-gemini.svg?raw';
import ollamaLogo from '../assets/provider-ollama.svg?raw';
import openaiLogo from '../assets/provider-openai.svg?raw';
import styles from './ProviderLogo.module.css';

/**
 * The vendor's mark, where it publishes one free to use (Simple Icons, CC0):
 * drawn in the text's own colour, so it reads in either theme. Gemini's is the
 * exception - its mark is the colours, so the file carries its own gradients
 * and the text's colour never reaches it.
 * A type with no such mark - Azure, llama.cpp, the Stable Diffusion servers,
 * System One - gets its initials in a badge rather than an imitation of a logo.
 */
const MARKS: Partial<Record<ProviderType, string>> = {
  ANTHROPIC: anthropicLogo,
  GEMINI: geminiLogo,
  OPENAI: openaiLogo,
  OLLAMA: ollamaLogo,
};

const INITIALS: Record<ProviderType, string> = {
  OPENAI: 'OA',
  ANTHROPIC: 'A',
  AZURE_OPENAI: 'Az',
  GEMINI: 'G',
  OLLAMA: 'O',
  SYSTEM_ONE: 'S1',
  LLAMA_CPP: 'L',
  STABLE_DIFFUSION_CPP: 'SD',
  STABLE_DIFFUSION_WEBUI: 'SD',
};

/**
 * A mark's ids made this instance's own. An id in an inlined SVG is an id in the page, and a picker draws
 * the same mark on a dozen rows: with one shared `id`, every `url(#…)` resolves to the first copy, and once
 * that copy is hidden or removed the others draw nothing at all.
 */
function scoped(mark: string, prefix: string): string {
  if (!mark.includes('id="')) return mark;
  return mark.replace(/id="([^"]+)"/g, `id="${prefix}-$1"`).replace(/url\(#([^)]+)\)/g, `url(#${prefix}-$1)`);
}

export function ProviderLogo({ type, size = 16 }: { type: ProviderType | null | undefined; size?: number }) {
  const prefix = `pl${useId().replace(/[^A-Za-z0-9_-]/g, '')}`;
  if (!type) return null;
  const mark = MARKS[type];
  if (mark) {
    return (
      <span
        className={styles.mark}
        style={{ width: size, height: size }}
        aria-hidden="true"
        data-provider-logo={type}
        // The vendor's own SVG, written into the page so it takes the text's colour. It was a CSS mask
        // over an inlined data: address, which the build writes unquoted - not valid in url(), so the
        // mask was dropped and every mark drew as a filled square. Our own files, never a person's input.
        dangerouslySetInnerHTML={{ __html: scoped(mark, prefix) }}
      />
    );
  }
  return (
    <span className={styles.badge} style={{ width: size, height: size, fontSize: Math.round(size * 0.5) }} aria-hidden="true" data-provider-logo={type}>
      {INITIALS[type] ?? '?'}
    </span>
  );
}
