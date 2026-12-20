// A product's long description and its specifications. The description is stored as a small,
// closed set of blocks (never HTML), so the storefront draws only what this file allows.
// Used by the server (the authority), the admin editor and the storefront.

export type Inline = { text: string; b?: true; i?: true; href?: string };
export type Block =
  | { t: "p" | "h2" | "h3"; c: Inline[] }
  | { t: "ul" | "ol"; items: Inline[][] };
export type SpecRow = { label: string; value: string };
export type SpecSection = { title: string; rows: SpecRow[] };

export const BODY_LIMITS = { blocks: 120, items: 60, inlines: 80, chars: 12000, text: 4000 };
export const SPEC_LIMITS = { sections: 20, rows: 40, label: 80, value: 300, title: 80 };

const plain = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
/** A link stays on this site ("/catalog") or goes to a web address. */
export const safeHref = (v: string) => (/^\/(?!\/)/.test(v) || /^https?:\/\/[^\s/]+\.[^\s]+$/i.test(v)) && v.length <= 500 && !/\s/.test(v);

function inlines(v: unknown): v is Inline[] {
  return Array.isArray(v) && v.length <= BODY_LIMITS.inlines && v.every(x => plain(x)
    && typeof x.text === "string" && x.text.length > 0 && x.text.length <= BODY_LIMITS.text
    && (x.b === undefined || x.b === true) && (x.i === undefined || x.i === true)
    && (x.href === undefined || (typeof x.href === "string" && safeHref(x.href)))
    && Object.keys(x).every(k => k === "text" || k === "b" || k === "i" || k === "href"));
}

/** The whole description, or null if anything in it is not allowed. */
export function validBody(v: unknown): v is Block[] {
  if (!Array.isArray(v) || v.length > BODY_LIMITS.blocks) return false;
  let chars = 0;
  for (const b of v) {
    if (!plain(b)) return false;
    if (b.t === "p" || b.t === "h2" || b.t === "h3") {
      if (!inlines(b.c) || Object.keys(b).length !== 2) return false;
      chars += b.c.reduce((a, x) => a + x.text.length, 0);
    } else if (b.t === "ul" || b.t === "ol") {
      if (!Array.isArray(b.items) || !b.items.length || b.items.length > BODY_LIMITS.items || !b.items.every(inlines) || Object.keys(b).length !== 2) return false;
      chars += b.items.flat().reduce((a, x) => a + x.text.length, 0);
    } else return false;
  }
  return chars <= BODY_LIMITS.chars;
}

export function validSpecs(v: unknown): v is SpecSection[] {
  const str = (x: unknown, max: number, min = 1) => typeof x === "string" && x.trim().length >= min && x.length <= max;
  return Array.isArray(v) && v.length <= SPEC_LIMITS.sections && v.every(s => plain(s) && str(s.title, SPEC_LIMITS.title, 0)
    && Array.isArray(s.rows) && s.rows.length > 0 && s.rows.length <= SPEC_LIMITS.rows
    && s.rows.every(r => plain(r) && str(r.label, SPEC_LIMITS.label) && str(r.value, SPEC_LIMITS.value)));
}

/** Drops empty paragraphs and list items and joins neighbouring runs with the same marks. */
export function tidyBody(body: Block[]): Block[] {
  const merge = (c: Inline[]) => {
    const out: Inline[] = [];
    for (const x of c) {
      if (!x.text) continue;
      const last = out[out.length - 1];
      if (last && !!last.b === !!x.b && !!last.i === !!x.i && last.href === x.href) last.text += x.text;
      else out.push({ ...x });
    }
    if (out.length) { out[0].text = out[0].text.replace(/^\s+/, ""); out[out.length - 1].text = out[out.length - 1].text.replace(/\s+$/, ""); }
    return out.filter(x => x.text);
  };
  const res: Block[] = [];
  for (const b of body) {
    if ("items" in b) {
      const items = b.items.map(merge).filter(i => i.length);
      if (items.length) res.push({ t: b.t, items });
    } else {
      const c = merge(b.c);
      if (c.length) res.push({ t: b.t, c });
    }
  }
  return res;
}

/** Trimmed sections with empty rows and sections removed. */
export function tidySpecs(specs: SpecSection[]): SpecSection[] {
  return specs
    .map(s => ({ title: s.title.trim(), rows: s.rows.map(r => ({ label: r.label.trim(), value: r.value.trim() })).filter(r => r.label && r.value) }))
    .filter(s => s.rows.length);
}

/** The description as plain text, for search engines and short previews. */
export function bodyText(body: Block[]): string {
  const line = (c: Inline[]) => c.map(x => x.text).join("");
  return body.map(b => ("items" in b ? b.items.map(i => "• " + line(i)).join("\n") : line(b.c))).join("\n").trim();
}
