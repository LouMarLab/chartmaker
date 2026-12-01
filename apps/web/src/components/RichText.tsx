/**
 * Light markup of text blocks (`TextBlockSpec`): `**bold**`, `_italic_` and lines starting with `•` or `- ` as
 * bullets. Everything else is plain text (no HTML is interpreted).
 */
import { Fragment, type ReactElement, type ReactNode } from 'react';

function inline(s: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /\*\*([^*]+)\*\*|_([^_]+)_/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) {
    if (m.index > last) out.push(s.slice(last, m.index));
    out.push(m[1] !== undefined ? <strong key={m.index}>{m[1]}</strong> : <em key={m.index}>{m[2]}</em>);
    last = m.index + m[0].length;
  }
  if (last < s.length) out.push(s.slice(last));
  return out;
}

/** Renders light-markup text as paragraphs and bullet lists. */
export function RichText({ text, className }: { text: string; className?: string }): ReactElement {
  const blocks: ReactNode[] = [];
  let bullets: string[] = [];
  const flush = (): void => {
    if (!bullets.length) return;
    blocks.push(
      <ul key={`ul-${blocks.length}`}>
        {bullets.map((b, i) => (
          <li key={i}>{inline(b)}</li>
        ))}
      </ul>,
    );
    bullets = [];
  };
  for (const line of text.split('\n')) {
    const b = /^\s*(?:•|-)\s+(.*)$/.exec(line);
    if (b) {
      bullets.push(b[1]!);
      continue;
    }
    flush();
    if (line.trim()) blocks.push(<p key={`p-${blocks.length}`}>{inline(line)}</p>);
  }
  flush();
  return <div className={`rich-text${className ? ` ${className}` : ''}`}>{blocks.map((b, i) => <Fragment key={i}>{b}</Fragment>)}</div>;
}
