import { Link } from 'react-router-dom';

import { UPLOAD_LIMIT_SETTING } from './settingLinks';

/**
 * The places a sentence names, made into links to them. A refusal says where
 * the setting behind it is - "Admin Settings → Attachments" - and a reader who
 * has to go and find it is a reader who gives up; so where the words name one
 * the interface knows the address of, they are the link.
 *
 * Matched on the words as each language says them, since the sentence arrives
 * already translated.
 */
const PLACES: { said: string; to: string }[] = [
  { said: 'Admin Settings → Attachments', to: UPLOAD_LIMIT_SETTING },
  { said: 'Ustawieniach administratora → Załączniki', to: UPLOAD_LIMIT_SETTING },
];

export function SaidWithLinks({ text }: { text: string }) {
  const place = PLACES.find((one) => text.includes(one.said));
  if (place === undefined) return <>{text}</>;
  const at = text.indexOf(place.said);
  return (
    <>
      {text.slice(0, at)}
      <Link to={place.to} data-testid="said-setting-link" style={{ color: 'inherit', textDecoration: 'underline' }}>
        {place.said}
      </Link>
      {text.slice(at + place.said.length)}
    </>
  );
}
