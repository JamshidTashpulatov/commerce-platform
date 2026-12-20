"use client";

import { useEffect, useRef, useState } from "react";
import { BoldIcon, Heading2Icon, Heading3Icon, ItalicIcon, LinkIcon, ListIcon, ListOrderedIcon, PilcrowIcon, RemoveFormattingIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { safeHref, tidyBody, type Block, type Inline } from "@/lib/product-content";

// A small formatted-text editor: paragraphs, two heading sizes, lists, bold, italic and links.
// What is typed is read back from the page into the closed block list of lib/product-content.ts,
// so nothing but those blocks is ever saved, whatever the browser puts in the editable area.

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
function runsHtml(c: Inline[]) {
  return c.map(x => {
    let h = esc(x.text).replace(/\n/g, "<br>");
    if (x.i) h = `<i>${h}</i>`;
    if (x.b) h = `<b>${h}</b>`;
    if (x.href) h = `<a href="${esc(x.href)}">${h}</a>`;
    return h;
  }).join("");
}
export function blocksHtml(body: Block[]) {
  return body.map(b => ("items" in b ? `<${b.t}>${b.items.map(i => `<li>${runsHtml(i)}</li>`).join("")}</${b.t}>` : `<${b.t}>${runsHtml(b.c)}</${b.t}>`)).join("") || "<p><br></p>";
}

type Marks = { b?: true; i?: true; href?: string };
function readRuns(node: Node, marks: Marks, out: Inline[]) {
  if (node.nodeType === Node.TEXT_NODE) {
    const text = (node.textContent ?? "").replace(/\u00a0/g, " ").replace(/[ \t\r\n]+/g, " ");
    if (text) out.push({ text, ...marks });
    return;
  }
  if (!(node instanceof HTMLElement)) return;
  const tag = node.tagName;
  if (tag === "BR") { out.push({ text: "\n", ...marks }); return; }
  const next: Marks = { ...marks };
  const weight = node.style.fontWeight;
  if (tag === "B" || tag === "STRONG" || weight === "bold" || Number(weight) >= 600) next.b = true;
  if (tag === "I" || tag === "EM" || node.style.fontStyle === "italic") next.i = true;
  if (tag === "A") { const href = node.getAttribute("href") ?? ""; if (safeHref(href)) next.href = href; }
  node.childNodes.forEach(n => readRuns(n, next, out));
}
const runsOf = (el: Node) => { const out: Inline[] = []; el.childNodes.forEach(n => readRuns(n, {}, out)); return out; };

/** Reads the editable area back into blocks. Unknown elements count as paragraphs or are looked into. */
export function readBlocks(root: HTMLElement): Block[] {
  const blocks: Block[] = [];
  let loose: Inline[] = [];
  const flush = () => { if (loose.length) blocks.push({ t: "p", c: loose }); loose = []; };
  const walk = (parent: Node) => parent.childNodes.forEach(n => {
    if (!(n instanceof HTMLElement) || ["B", "STRONG", "I", "EM", "A", "SPAN", "BR", "U", "FONT"].includes(n.tagName)) {
      if (n instanceof HTMLElement && n.tagName === "BR") { flush(); return; }
      readRuns(n, {}, loose);
      return;
    }
    flush();
    const tag = n.tagName;
    if (tag === "UL" || tag === "OL") {
      const items: Inline[][] = [];
      n.querySelectorAll("li").forEach(li => {
        // A nested list is flattened into the outer one.
        const clone = li.cloneNode(true) as HTMLElement;
        clone.querySelectorAll("ul,ol").forEach(x => x.remove());
        items.push(runsOf(clone));
      });
      blocks.push({ t: tag === "OL" ? "ol" : "ul", items });
    } else if (tag === "H1" || tag === "H2") blocks.push({ t: "h2", c: runsOf(n) });
    else if (/^H[3-6]$/.test(tag)) blocks.push({ t: "h3", c: runsOf(n) });
    else if (n.querySelector("p,div,ul,ol,h1,h2,h3,h4,h5,h6")) walk(n);
    else blocks.push({ t: "p", c: runsOf(n) });
  });
  walk(root);
  flush();
  return tidyBody(blocks);
}

export function RichText({ value, onChange, disabled, id, placeholder, invalid }: { value: Block[]; onChange: (v: Block[]) => void; disabled?: boolean; id?: string; placeholder?: string; invalid?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const last = useRef<string>("");
  const [empty, setEmpty] = useState(!value.length);
  const [state, setState] = useState({ b: false, i: false, block: "p" });

  // The area is filled from the value only when the value changes from outside (first load, discard).
  useEffect(() => {
    const json = JSON.stringify(value);
    if (!ref.current || json === last.current) return;
    ref.current.innerHTML = blocksHtml(value);
    last.current = json;
    setEmpty(!value.length);
  }, [value]);

  const read = () => {
    if (!ref.current) return;
    const blocks = readBlocks(ref.current);
    last.current = JSON.stringify(blocks);
    setEmpty(!blocks.length);
    onChange(blocks);
  };
  const refresh = () => {
    const sel = document.getSelection();
    if (!ref.current || !sel?.anchorNode || !ref.current.contains(sel.anchorNode)) return;
    let el: Node | null = sel.anchorNode, block = "p";
    while (el && el !== ref.current) {
      if (el instanceof HTMLElement && /^(H1|H2|H3|H4|UL|OL)$/.test(el.tagName)) { block = el.tagName === "H1" ? "h2" : el.tagName.toLowerCase(); if (block === "h4") block = "h3"; break; }
      el = el.parentNode;
    }
    setState({ b: document.queryCommandState("bold"), i: document.queryCommandState("italic"), block });
  };
  useEffect(() => {
    document.addEventListener("selectionchange", refresh);
    return () => document.removeEventListener("selectionchange", refresh);
  });

  const run = (command: string, arg?: string) => {
    ref.current?.focus();
    document.execCommand(command, false, arg);
    read();
    refresh();
  };
  const block = (tag: "p" | "h2" | "h3") => run("formatBlock", state.block === tag && tag !== "p" ? "<p>" : `<${tag}>`);
  const link = () => {
    const sel = document.getSelection();
    if (!sel || sel.isCollapsed) return;
    const href = window.prompt("Havola: saytdagi sahifa (/catalog) yoki to‘liq manzil (https://…)", "/");
    if (href === null) return;
    if (!href.trim()) return run("unlink");
    if (!safeHref(href.trim())) return void window.alert("Havola “/” yoki “https://” bilan boshlanishi kerak.");
    run("createLink", href.trim());
  };

  const tools: { label: string; icon: React.ReactNode; on: boolean; act: () => void }[] = [
    { label: "Oddiy matn", icon: <PilcrowIcon />, on: state.block === "p", act: () => block("p") },
    { label: "Sarlavha", icon: <Heading2Icon />, on: state.block === "h2", act: () => block("h2") },
    { label: "Kichik sarlavha", icon: <Heading3Icon />, on: state.block === "h3", act: () => block("h3") },
    { label: "Qalin", icon: <BoldIcon />, on: state.b, act: () => run("bold") },
    { label: "Kursiv", icon: <ItalicIcon />, on: state.i, act: () => run("italic") },
    { label: "Ro‘yxat", icon: <ListIcon />, on: state.block === "ul", act: () => run("insertUnorderedList") },
    { label: "Raqamli ro‘yxat", icon: <ListOrderedIcon />, on: state.block === "ol", act: () => run("insertOrderedList") },
    { label: "Havola", icon: <LinkIcon />, on: false, act: link },
    { label: "Formatni tozalash", icon: <RemoveFormattingIcon />, on: false, act: () => { run("removeFormat"); run("unlink"); } },
  ];

  return (
    <div className={cn("overflow-hidden rounded-lg border bg-background shadow-xs focus-within:ring-3 focus-within:ring-ring/50 focus-within:border-ring", invalid && "border-destructive", disabled && "opacity-60")}>
      <div role="toolbar" aria-label="Matnni formatlash" className="flex flex-wrap gap-0.5 border-b bg-muted/40 p-1">
        {tools.map((t, i) => (
          <button
            key={t.label}
            type="button"
            title={t.label}
            aria-label={t.label}
            aria-pressed={t.on}
            disabled={disabled}
            // Keeps the selection in the text while the button is pressed.
            onMouseDown={e => e.preventDefault()}
            onClick={t.act}
            className={cn("inline-flex size-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-background hover:text-foreground disabled:pointer-events-none [&_svg]:size-4", t.on && "bg-background text-foreground shadow-xs", (i === 3 || i === 5 || i === 7) && "ml-1.5")}
          >
            {t.icon}
          </button>
        ))}
      </div>
      <div className="relative">
        {empty && placeholder && <p className="pointer-events-none absolute top-3 left-3 text-sm text-muted-foreground">{placeholder}</p>}
        <div
          ref={ref}
          id={id}
          role="textbox"
          aria-multiline="true"
          aria-label="Mahsulot tavsifi"
          contentEditable={!disabled}
          suppressContentEditableWarning
          onInput={read}
          onBlur={read}
          // Pasted text keeps no outside formatting: paragraphs come from its line breaks.
          onPaste={e => {
            e.preventDefault();
            const text = e.clipboardData.getData("text/plain");
            document.execCommand("insertHTML", false, text.split(/\r?\n/).map(l => (l.trim() ? `<p>${esc(l)}</p>` : "")).join(""));
            read();
          }}
          className="min-h-56 px-3 py-3 text-sm leading-relaxed outline-none [&_a]:text-primary [&_a]:underline [&_h2]:mt-3 [&_h2]:mb-1 [&_h2]:text-lg [&_h2]:font-semibold [&_h3]:mt-2 [&_h3]:mb-1 [&_h3]:font-semibold [&_li]:my-0.5 [&_ol]:list-decimal [&_ol]:pl-6 [&_p]:my-1.5 [&_ul]:list-disc [&_ul]:pl-6"
        />
      </div>
    </div>
  );
}
