/**
 * A small, strict XML parser for verifying exported SVG/OOXML parts in Node (no DOM): checks well-formedness
 * (matching tags, quoted unique attributes, valid entity references, one root) and returns an element tree.
 *
 * @packageDocumentation
 */
import { unescapeXml } from '../ooxml/custom-props.js';

/** A parsed XML element. */
export interface XmlElement {
  name: string;
  attrs: Record<string, string>;
  children: XmlElement[];
  /** Concatenated text content directly inside this element (entities decoded). */
  text: string;
}

const NAME = /^[A-Za-z_:][\w.:-]*/;

/** Parses `xml`; throws `Error('XML: …')` with an offset on the first well-formedness error. */
export function parseXml(xml: string): XmlElement {
  let i = 0;
  const fail = (msg: string): never => {
    throw new Error(`XML: ${msg} at offset ${i}`);
  };
  const checkEntities = (s: string): void => {
    const bad = /&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)/.exec(s);
    if (bad) fail(`bad entity reference near "${s.slice(bad.index, bad.index + 12)}"`);
  };
  const skipMisc = (): void => {
    for (;;) {
      while (i < xml.length && /\s/.test(xml[i] as string)) i++;
      if (xml.startsWith('<?', i)) {
        const end = xml.indexOf('?>', i);
        if (end < 0) fail('unterminated processing instruction');
        i = end + 2;
      } else if (xml.startsWith('<!--', i)) {
        const end = xml.indexOf('-->', i);
        if (end < 0) fail('unterminated comment');
        i = end + 3;
      } else if (xml.startsWith('<!DOCTYPE', i)) {
        const end = xml.indexOf('>', i);
        if (end < 0) fail('unterminated doctype');
        i = end + 1;
      } else return;
    }
  };
  const element = (): XmlElement => {
    if (xml[i] !== '<') fail('expected <');
    i++;
    const m = NAME.exec(xml.slice(i, i + 200));
    if (!m) return fail('bad element name');
    const name = m[0];
    i += name.length;
    const attrs: Record<string, string> = {};
    for (;;) {
      const ws = /^\s*/.exec(xml.slice(i, i + 1000))?.[0].length ?? 0;
      i += ws;
      if (xml.startsWith('/>', i)) {
        i += 2;
        return { name, attrs, children: [], text: '' };
      }
      if (xml[i] === '>') {
        i++;
        break;
      }
      if (!ws) fail('expected whitespace before attribute');
      const an = NAME.exec(xml.slice(i, i + 200));
      if (!an) return fail('bad attribute name');
      i += an[0].length;
      if (xml[i] !== '=') fail(`attribute ${an[0]} without value`);
      i++;
      const q = xml[i];
      if (q !== '"' && q !== "'") return fail('unquoted attribute');
      const end = xml.indexOf(q, i + 1);
      if (end < 0) fail('unterminated attribute');
      const raw = xml.slice(i + 1, end);
      if (raw.includes('<')) fail('< in attribute value');
      checkEntities(raw);
      if (an[0] in attrs) fail(`duplicate attribute ${an[0]}`);
      attrs[an[0]] = unescapeXml(raw);
      i = end + 1;
    }
    const children: XmlElement[] = [];
    let text = '';
    for (;;) {
      if (i >= xml.length) fail(`unclosed <${name}>`);
      if (xml.startsWith('</', i)) {
        i += 2;
        const close = NAME.exec(xml.slice(i, i + 200))?.[0];
        if (close !== name) fail(`</${close}> does not close <${name}>`);
        i += name.length;
        while (/\s/.test(xml[i] ?? '')) i++;
        if (xml[i] !== '>') fail('bad closing tag');
        i++;
        return { name, attrs, children, text };
      }
      if (xml.startsWith('<!--', i)) {
        const end = xml.indexOf('-->', i);
        if (end < 0) fail('unterminated comment');
        i = end + 3;
      } else if (xml.startsWith('<![CDATA[', i)) {
        const end = xml.indexOf(']]>', i);
        if (end < 0) fail('unterminated CDATA');
        text += xml.slice(i + 9, end);
        i = end + 3;
      } else if (xml[i] === '<') {
        children.push(element());
      } else {
        const end = xml.indexOf('<', i);
        const raw = xml.slice(i, end < 0 ? xml.length : end);
        checkEntities(raw);
        text += unescapeXml(raw);
        i = end < 0 ? xml.length : end;
      }
    }
  };
  skipMisc();
  const root = element();
  skipMisc();
  if (i < xml.length) fail('content after the root element');
  return root;
}

/** All descendants (and the element itself) with the given name. */
export function findAll(el: XmlElement, name: string): XmlElement[] {
  const out: XmlElement[] = [];
  const visit = (e: XmlElement): void => {
    if (e.name === name) out.push(e);
    e.children.forEach(visit);
  };
  visit(el);
  return out;
}

/** Text of an element and all its descendants. */
export function deepText(el: XmlElement): string {
  return el.text + el.children.map(deepText).join('');
}
