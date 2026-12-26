import type { ProviderType } from '../api/models';
import ollamaLogo from '../assets/provider-ollama.svg?raw';
import styles from './ProviderLogo.module.css';

/**
 * A provider's face: a letter or two in a coloured badge of our own. OpenAI, Anthropic and Google each ask for
 * permission before their logo is shown, a drawing somebody else put under a free licence included, so theirs
 * are not drawn (#117). Do not bring one back without that permission. Ollama's, which says nothing against it, is.
 */
const MARKS: Partial<Record<ProviderType, string>> = {
  OLLAMA: ollamaLogo,
};

const INITIALS: Record<ProviderType, string> = {
  OPENAI: 'O',
  ANTHROPIC: 'A',
  AZURE_OPENAI: 'Az',
  GEMINI: 'G',
  OLLAMA: 'O',
  SYSTEM_ONE: 'S1',
  LLAMA_CPP: 'L',
  STABLE_DIFFUSION_CPP: 'SD',
  STABLE_DIFFUSION_WEBUI: 'SD',
};

export function ProviderLogo({ type, size = 16 }: { type: ProviderType | null | undefined; size?: number }) {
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
        dangerouslySetInnerHTML={{ __html: mark }}
      />
    );
  }
  const initials = INITIALS[type] ?? '?';
  return (
    <span
      className={styles.badge}
      style={{ width: size, height: size, fontSize: Math.round(size * (initials.length > 1 ? 0.6 : 0.82)) }}
      aria-hidden="true"
      data-provider-logo={type}
    >
      {initials}
    </span>
  );
}
