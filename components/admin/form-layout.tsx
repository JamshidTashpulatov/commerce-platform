"use client";

import { useId, type ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * Compact form layout for the back office. Refactoring UI rules baked in:
 * - groups are separated by space (gap-8 between sections, gap-4 inside), not boxes or rules;
 * - a section title is small and semibold; hierarchy comes from weight and colour, not size;
 * - on wide screens the title column sits left of the fields, so long forms read as a short list.
 *
 * Usage:
 *   <FormSections>
 *     <FormSection title="Mijoz" description="Kim sotib olyapti.">
 *       <FormRow>
 *         <TextField label="Ism">{id => <Input id={id} />}</TextField>
 *         <TextField label="Telefon">{id => <Input id={id} />}</TextField>
 *       </FormRow>
 *     </FormSection>
 *   </FormSections>
 *   <FormActions>…buttons…</FormActions>
 */
export function FormSections({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("flex flex-col gap-8", className)}>{children}</div>;
}

export function FormSection({ title, description, aside = true, children, className }: { title: string; description?: ReactNode; /** Title column beside the fields from `lg` up. Set false inside narrow containers (dialogs, sheets). */ aside?: boolean; children: ReactNode; className?: string }) {
  const titleId = useId();
  // role="group" + aria-labelledby instead of <fieldset><legend>: a legend cannot sit in the grid's title column.
  return (
    <div role="group" aria-labelledby={titleId} className={cn("grid min-w-0 gap-x-8 gap-y-4", aside && "lg:grid-cols-[minmax(0,14rem)_minmax(0,1fr)]", className)}>
      <div className="flex min-w-0 flex-col gap-1">
        <h3 id={titleId} className="text-sm font-semibold text-foreground">{title}</h3>
        {description && <p className="max-w-prose text-xs text-pretty text-muted-foreground">{description}</p>}
      </div>
      <div className="flex min-w-0 flex-col gap-4">{children}</div>
    </div>
  );
}

/** Fields side by side on wider screens, stacked on phones. `cols` caps the column count. */
export function FormRow({ cols = 2, children, className }: { cols?: 2 | 3 | 4; children: ReactNode; className?: string }) {
  return <div className={cn("grid min-w-0 gap-4", cols === 2 && "sm:grid-cols-2", cols === 3 && "sm:grid-cols-2 lg:grid-cols-3", cols === 4 && "sm:grid-cols-2 lg:grid-cols-4", className)}>{children}</div>;
}

/**
 * The action row at the end of a form. Primary action last (trailing edge); on phones the row
 * sticks to the bottom of the viewport so Save is always one tap away on long forms.
 */
export function FormActions({ children, sticky, className }: { children: ReactNode; sticky?: boolean; className?: string }) {
  return (
    <div
      className={cn(
        "flex flex-wrap items-center justify-end gap-2 pt-2",
        sticky && "sticky bottom-0 z-10 -mx-4 border-t bg-background/95 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur-sm supports-[backdrop-filter]:bg-background/80 sm:static sm:mx-0 sm:border-0 sm:bg-transparent sm:px-0 sm:py-0 sm:pt-2 sm:backdrop-blur-none",
        className
      )}
    >
      {children}
    </div>
  );
}
