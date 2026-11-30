/**
 * Forward-only XML helpers for the SpreadsheetML parts we read (no DOMParser – it is not available in
 * workers and is slow on 30 MB sheets).
 *
 * @packageDocumentation
 */

const ENTITY_RE = /&(#x[0-9a-fA-F]+|#\d+|lt|gt|amp|quot|apos);/g;
const XSTRING_RE = /_x([0-9a-fA-F]{4})_/g;

function entity(_m: string, e: string): string {
  switch (e) {
    case 'lt':
      return '<';
    case 'gt':
      return '>';
    case 'amp':
      return '&';
    case 'quot':
      return '"';
    case 'apos':
      return "'";
    default:
      return String.fromCodePoint(
        e[1] === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10),
      );
  }
}

/** Decodes XML entities (`&amp;`, `&#10;` …). */
export function decodeEntities(s: string): string {
  return s.indexOf('&') < 0 ? s : s.replace(ENTITY_RE, entity);
}

/** Decodes XML entities and the OOXML `_xHHHH_` escapes used in cell text (`_x000D_` → CR). */
export function decodeText(s: string): string {
  const t = decodeEntities(s);
  return t.indexOf('_x') < 0
    ? t
    : t.replace(XSTRING_RE, (_m, h: string) => String.fromCharCode(parseInt(h, 16)));
}

/**
 * Value of attribute `name` inside one tag's text (e.g. `<c r="A1" t="s">`), entity-decoded; `undefined`
 * when absent. Matches whole attribute names only (preceded by whitespace).
 */
export function attr(tag: string, name: string): string | undefined {
  let from = 0;
  for (;;) {
    const i = tag.indexOf(name, from);
    if (i < 0) return undefined;
    const before = tag.charCodeAt(i - 1);
    let j = i + name.length;
    while (tag.charCodeAt(j) === 32) j++;
    if ((before === 32 || before === 9 || before === 10 || before === 13) && tag[j] === '=') {
      j++;
      while (tag.charCodeAt(j) === 32) j++;
      const q = tag[j];
      if (q === '"' || q === "'") {
        const end = tag.indexOf(q, j + 1);
        if (end < 0) return undefined;
        return decodeEntities(tag.slice(j + 1, end));
      }
    }
    from = i + name.length;
  }
}

/** Value of the first attribute whose local name is `local` regardless of prefix (`r:id`, `ns2:id`). */
export function attrLocal(tag: string, local: string): string | undefined {
  const re = new RegExp(`\\s(?:[\\w.-]+:)?${local}\\s*=\\s*(["'])(.*?)\\1`);
  const m = re.exec(tag);
  return m ? decodeEntities(m[2]!) : undefined;
}

/**
 * Iterates the start tags named `name` in `xml` (from `from` to `to`), yielding the tag text
 * (`<name …>` or `<name …/>`) and, for non-self-closing tags, the inner text up to the matching
 * `</name>` (no nesting of the same name is assumed – true for every part we read).
 */
export function* elements(
  xml: string,
  name: string,
  from = 0,
  to = xml.length,
): Generator<{ tag: string; inner: string | null; start: number; end: number }> {
  const open = `<${name}`;
  const close = `</${name}>`;
  let p = from;
  for (;;) {
    const i = xml.indexOf(open, p);
    if (i < 0 || i >= to) return;
    const c = xml.charCodeAt(i + open.length);
    // whole-name match: next char must end the name
    if (c !== 32 && c !== 62 && c !== 47 && c !== 9 && c !== 10 && c !== 13) {
      p = i + open.length;
      continue;
    }
    const gt = xml.indexOf('>', i);
    if (gt < 0) return;
    const tag = xml.slice(i, gt + 1);
    if (xml.charCodeAt(gt - 1) === 47) {
      yield { tag, inner: null, start: i, end: gt + 1 };
      p = gt + 1;
      continue;
    }
    const ce = xml.indexOf(close, gt);
    const innerEnd = ce < 0 ? to : ce;
    yield {
      tag,
      inner: xml.slice(gt + 1, innerEnd),
      start: i,
      end: ce < 0 ? to : ce + close.length,
    };
    p = ce < 0 ? to : ce + close.length;
  }
}

/**
 * Concatenated text of every `<t>` element in a string item (`<si>` / `<is>`), skipping phonetic runs
 * (`<rPh>`): rich-text runs are joined in order.
 */
export function stringItemText(inner: string): string {
  let s = inner;
  if (s.indexOf('<rPh') >= 0) s = s.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '');
  let out = '';
  for (const t of elements(s, 't')) if (t.inner !== null) out += t.inner;
  return decodeText(out);
}
