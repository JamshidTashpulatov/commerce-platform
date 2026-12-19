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

## Page frame (every staff screen)
- `PageHeader` (kit): title, actions on the right while they fit, description below. One primary button per screen; `RefreshButton` is outline and shrinks to an icon on phones.
- Record and multi-step pages start with `BackLink` (kit) directly above the title (ghost, muted, same offset everywhere).
- `Section` titles are `text-base font-semibold`, same as order blocks and stepper steps.
- Key numbers on any screen use `Figures` / `Figure` (the old `Stat` tiles are gone). Hints wrap, they never truncate.
- `EmptyState` is a compact dashed box; it never stretches to fill the page.
- Lists: search field first, then a `Segmented` status filter (scrolls sideways on a phone when it has many options).
- Every status pill carries the dot (`StatusBadge` default). The normal, nothing-to-do state of a catalog row is quiet text, not a green badge.

## Loading
- Client reads pass an `AbortSignal` (`staffFetch(url, "GET", undefined, signal)`) and abort on cleanup; independent reads run in `Promise.all`, never one after another.
- First load shows a skeleton; later reloads keep the current content on screen (dimmed, `aria-busy`) so nothing jumps.

## Finance and reports (investors, fond hisoboti, kassa, sozlamalar)
- **Key figures first.** `Figures` / `Figure` (kit): one framed strip with hairline dividers, number `text-lg` semibold tabular, label muted above, optional hint below. `tone` colours the number only when it means something: `success` money in or profit, `danger` overdue or negative, `muted` zero/inactive. Secondary numbers go in `DetailList` (label left, value right, dashed rule), never in more tiles.
- **Advanced content folded away.** `FoldSection` (native details/summary, count badge): history tables, monthly breakdowns, reconciliation, closed reviews. The screen shows totals; detail is one click away.
- **Phones get cards, not scrolling tables.** Render the table in `hidden sm:block` and the same rows as `CardList` / `CardListItem` (`sm:hidden`): title + meta on the left, the one key amount right-aligned.
- **Report periods.** `PeriodPicker` (components/admin/period-picker.tsx): `Segmented` presets Bu oy / O‘tgan oy / Bu yil applied on tap, "Boshqa" reveals the two date fields.
- **Money actions in a dialog with a review step.** `CapitalEntryDialog`: step 1 investor (`Choice`), operation (`Segmented`), amount; step 2 `SummaryList` with the single primary "Qaydni saqlash". One primary button per screen (e.g. "Kapital qaydi"); "Investor qo‘shish" is outline.
- **Server-first data.** Finance pages are server components that read through `lib/server/finance-reports.ts` (`adminRead(fn)` checks owner/admin, returns null on failure) and hand the first data to a client view; the same functions back the API routes, so contracts stay identical. Later reloads go through the API with `AbortController`; independent reads use `Promise.allSettled` so one failure keeps the other on screen.
- **Shell.** Sidebar groups Savdo / Katalog va ombor / Moliya; Sozlamalar sits in the footer above the account menu. Header shows a breadcrumb (`Investorlar › Investor`) on record pages.

## Catalog and stock (PR redesign/catalog)
- **Long editors become tabs, not one page.** `ProductEditor`: Asosiy · Rasmlar · Variantlar · Narx va qoldiq, one save for all. New records walk the tabs with a sticky footer (Ortga / Keyingi → final "…yaratish"); a tab blocks Next only for its own missing fields. Existing records: tabs are free, the footer holds Bekor qilish + Saqlash (disabled until something changes). A small red dot on a tab marks where a problem is.
- **Validate late, not on arrival.** Fields turn red after a Next/Save attempt (or once the user typed into them), never on first paint. Forms use `noValidate`: our messages, not browser bubbles.
- **Rarely used fields** go behind `Disclosure` (kit.tsx): a chevron row that says what is inside and, closed, what is set ("Model: iPhone 16 (avtomatik)").
- **Publish state** is a `Segmented` (Qoralama / Saytda) next to the title, not a dropdown.
- **Lists:** `SearchInput` (kit.tsx) + `Segmented` filter + `Choice` for long filters. Tables from `sm`, tappable cards below. Badges only for states that need attention (draft, out of stock, inactive); the normal state is quiet. Zero stock reads as warning-coloured text ("Tugagan").
- **Stock changes** are entered as the operation people think in — Kirim (+n) / Chiqim (−n) / Sanoq (exact) — with one-tap reasons; the client converts to the absolute quantity the API expects.
- **Segmented inline** (not full width): `className="w-auto shrink-0 *:flex-none"` so labels never truncate.
- **Sticky footer:** `FormActions sticky` on short settings forms; status text on the left ("Saqlanmagan o‘zgarishlar"), one primary action on the right.
