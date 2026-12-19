# Design system: back office

Base: SortUI / shadcn components in `components/ui` (Base UI primitives, Tailwind 4). Admin pages render inside `data-ui-size="m"` (root 112.5%), so every rem value is 1.125× its nominal pixel size.

## Colour (app/globals.css)
- **One accent for the whole app: blue `--primary` oklch(0.56 0.185 257)**, the storefront's Apple blue. Only for primary actions, selection, focus rings and links.
- **Status tones** `success | warning | danger | info`, each with four roles: `--{tone}` (solid: dots, icons), `--{tone}-soft` (tinted surface), `--{tone}-foreground` (text on soft, ≥4.5:1 measured), `--{tone}-border`. Utilities: `bg-success-soft text-success-foreground border-success-border bg-success`. Light and `.dark` values exist.
- Neutral states get no colour (`bg-fill-2 text-muted-foreground`).
- Never use raw palette classes (`text-green-600`, `bg-blue-500`) in admin code; add a token instead.

## Status → tone
`lib/ui/status-tone.ts`: `toneFor(domain, status)` is the only place a status picks a colour. Render with `<StatusBadge tone={toneFor(...)}>` (components/admin/kit.tsx) or `<Badge variant={tone} dot?>`.

## Components
- `Badge` variants: `neutral success warning danger info` (soft) + shadcn ones; `dot` prop.
- `Alert` variants: `default info success warning danger` (`destructive` alias). Semantic variants draw their own icon (`icon` prop to override/false). `Notice tone=…`, `ErrorState`, `InlineError` in kit.
- `Choice` (components/admin/choice.tsx): the only dropdown. Select for ≤8 options, searchable Combobox above that (or `search`). `value`/`onValueChange` strings, `name` → hidden input. No native `<select>` in admin.
- `FormSections / FormSection / FormRow / FormActions` (components/admin/form-layout.tsx): compact form layout, title column on `lg`.
- `Segmented` (components/admin/choice.tsx): 2–4 short options shown at once (payment type, method). Native radios, so keyboard and forms just work.
- `Stepper` / `useStepper` (components/admin/stepper.tsx): multi-step form shell with segmented progress, Back/Next, per-step `validate()` (sync or async, returns an error string to block).

## Type, space, shape
- Sizes: `text-2xs` 12, `text-xs` 13, `text-sm` 14, `text-base` 16 (nominal px). Page title `text-xl font-semibold`, section title `text-base font-medium` or `text-sm font-semibold`. Hierarchy by weight and colour, not size.
- Spacing on the 4px scale: 4 inside a field group, 8 between sections, 16 inside a card.
- Radius: controls `rounded-lg`, cards/alerts `rounded-xl`, badges `rounded-full`. Elevation: either a border or a shadow, never both.

## Loading
- Client reads pass an `AbortSignal` (`staffFetch(url, "GET", undefined, signal)`) and abort on cleanup; independent reads run in `Promise.all`, never one after another.
- First load shows a skeleton; later reloads keep the current content on screen (dimmed, `aria-busy`) so nothing jumps.

## Catalog and stock (PR redesign/catalog)
- **Long editors become tabs, not one page.** `ProductEditor`: Asosiy · Rasmlar · Variantlar · Narx va qoldiq, one save for all. New records walk the tabs with a sticky footer (Ortga / Keyingi → final "…yaratish"); a tab blocks Next only for its own missing fields. Existing records: tabs are free, the footer holds Bekor qilish + Saqlash (disabled until something changes). A small red dot on a tab marks where a problem is.
- **Validate late, not on arrival.** Fields turn red after a Next/Save attempt (or once the user typed into them), never on first paint. Forms use `noValidate`: our messages, not browser bubbles.
- **Rarely used fields** go behind `Disclosure` (kit.tsx): a chevron row that says what is inside and, closed, what is set ("Model: iPhone 16 (avtomatik)").
- **Publish state** is a `Segmented` (Qoralama / Saytda) next to the title, not a dropdown.
- **Lists:** `SearchInput` (kit.tsx) + `Segmented` filter + `Choice` for long filters. Tables from `sm`, tappable cards below. Badges only for states that need attention (draft, out of stock, inactive); the normal state is quiet. Zero stock reads as warning-coloured text ("Tugagan").
- **Stock changes** are entered as the operation people think in — Kirim (+n) / Chiqim (−n) / Sanoq (exact) — with one-tap reasons; the client converts to the absolute quantity the API expects.
- **Segmented inline** (not full width): `className="w-auto shrink-0 *:flex-none"` so labels never truncate.
- **Sticky footer:** `FormActions sticky` on short settings forms; status text on the left ("Saqlanmagan o‘zgarishlar"), one primary action on the right.
