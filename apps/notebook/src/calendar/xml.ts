import { Err, Ok } from "@studio/utils";
import type { ParseError, Result } from "@studio/utils";

/**
 * An XML element by its local name, its namespace prefix dropped: the
 * multistatus replies CalDAV servers send use DAV: and CalDAV names that never
 * clash, under whatever prefixes each server picks.
 */
export type XmlElement = {
  readonly name: string;
  /** By local name, as `name` is: `<c:comp name="VEVENT"/>` has `{ name: "VEVENT" }`. */
  readonly attributes: Readonly<Record<string, string>>;
  readonly children: readonly XmlElement[];
  /** The text directly inside it, entities and CDATA read. */
  readonly text: string;
};

/**
 * Reads a CalDAV reply. Written here rather than with `DOMParser`, which a
 * Web Worker lacks and the tests' DOM (happy-dom) misreads, refusing CDATA.
 * It reads elements, text, CDATA and the five named and numeric entities,
 * skips comments, processing instructions and declarations such as a DOCTYPE,
 * and refuses unbalanced tags.
 */
export function parseXml(source: string): Result<XmlElement, ParseError> {
  const invalid = Err<ParseError>({ kind: "invalid", label: "XML" });
  type Open = XmlElement & { children: XmlElement[]; text: string };
  const stack: Open[] = [{ name: "", attributes: {}, children: [], text: "" }];
  const top = () => stack[stack.length - 1]!;
  let at = 0;
  while (at < source.length) {
    const tag = source.indexOf("<", at);
    const textEnd = tag === -1 ? source.length : tag;
    if (textEnd > at) {
      const text = decodeEntities(source.slice(at, textEnd));
      if (text === null) return invalid;
      top().text += text;
    }
    if (tag === -1) break;

    if (source.startsWith("<![CDATA[", tag)) {
      const end = source.indexOf("]]>", tag);
      if (end === -1) return invalid;
      top().text += source.slice(tag + 9, end);
      at = end + 3;
      continue;
    }
    if (source.startsWith("<!", tag) || source.startsWith("<?", tag)) {
      // A comment, a processing instruction such as `<?xml …?>`, or a declaration such as `<!DOCTYPE …>`
      const closer = source.startsWith("<!--", tag) ? "-->" : source[tag + 1] === "?" ? "?>" : ">";
      const end = source.indexOf(closer, tag);
      if (end === -1) return invalid;
      at = end + closer.length;
      continue;
    }

    const end = tagEnd(source, tag);
    if (end === -1) return invalid;
    const inside = source.slice(tag + 1, end);
    at = end + 1;
    if (inside.startsWith("/")) {
      const closing = stack.pop();
      if (closing === undefined || stack.length === 0) return invalid;
      if (closing.name !== localName(inside.slice(1).trim())) return invalid;
      top().children.push(closing);
      continue;
    }
    const selfClosing = inside.endsWith("/");
    const name = localName(/^[^\s/]+/.exec(inside)?.[0] ?? "");
    if (name === "") return invalid;
    const attributes: Record<string, string> = {};
    for (const [, attribute, quoted] of inside.matchAll(/([^\s=/]+)\s*=\s*("[^"]*"|'[^']*')/g)) {
      const value = decodeEntities(quoted!.slice(1, -1));
      if (value === null) return invalid;
      attributes[localName(attribute!)] = value;
    }
    const element = { name, attributes, children: [], text: "" };
    if (selfClosing) top().children.push(element);
    else stack.push(element);
  }
  const [root] = stack.length === 1 ? stack[0]!.children : [];
  return root === undefined ? invalid : Ok(root);
}

/** Where the tag starting at `from` ends: its first `>` outside a quoted attribute value, or -1. */
function tagEnd(source: string, from: number): number {
  let quote: string | null = null;
  for (let at = from; at < source.length; at++) {
    const char = source[at];
    if (quote !== null) {
      if (char === quote) quote = null;
    } else if (char === '"' || char === "'") {
      quote = char;
    } else if (char === ">") {
      return at;
    }
  }
  return -1;
}

function localName(qualified: string): string {
  return qualified.slice(qualified.indexOf(":") + 1);
}

const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

function decodeEntities(text: string): string | null {
  let unreadable = false;
  const decoded = text.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, (whole, entity: string) => {
    if (entity.startsWith("#")) {
      const code =
        entity[1] === "x" ? parseInt(entity.slice(2), 16) : parseInt(entity.slice(1), 10);
      if (code <= 0x10ffff) return String.fromCodePoint(code);
    } else if (Object.hasOwn(NAMED, entity)) {
      return NAMED[entity]!;
    }
    unreadable = true;
    return whole;
  });
  return unreadable ? null : decoded;
}

/** The element's descendants named `name`, in document order. */
export function descendants(element: XmlElement, name: string): XmlElement[] {
  const found: XmlElement[] = [];
  for (const child of element.children) {
    if (child.name === name) found.push(child);
    found.push(...descendants(child, name));
  }
  return found;
}

/** The text of the element's first descendant named `name`, trimmed, or null. */
export function descendantText(element: XmlElement, name: string): string | null {
  const [first] = descendants(element, name);
  return first === undefined ? null : first.text.trim();
}
