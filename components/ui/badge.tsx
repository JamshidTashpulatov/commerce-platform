import { mergeProps } from "@base-ui/react/merge-props"
import { useRender } from "@base-ui/react/use-render"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "cn"

const badgeVariants = cva(
  "group/badge inline-flex w-fit shrink-0 items-center justify-center gap-1.5 overflow-hidden rounded-full py-0.5 text-2xs font-medium whitespace-nowrap tabular-nums outline-1 -outline-offset-1 outline-transparent transition-all outline-solid focus-visible:ring-3 focus-visible:ring-ring/30 focus-visible:outline-ring aria-invalid:ring-destructive/20 aria-invalid:outline-destructive dark:aria-invalid:ring-destructive/40 [&>svg]:pointer-events-none [&>svg]:size-3!",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground [a]:hover:bg-primary/80",
        secondary: "bg-fill-2 text-foreground",
        destructive:
          "bg-destructive/10 text-destructive-foreground focus-visible:ring-destructive/20 focus-visible:outline-destructive/50 [a]:hover:bg-destructive/15",
        outline:
          "bg-control text-foreground outline-1 -outline-offset-1 outline-border [a]:hover:bg-fill-2",
        ghost: "text-foreground hover:bg-fill-2",
        link: "text-primary underline underline-offset-4",
        // Soft status tones: tinted surface, darker text of the same hue, no border (colour carries the frame).
        neutral: "bg-fill-2 text-muted-foreground [a]:hover:bg-fill-3",
        success: "bg-success-soft text-success-foreground",
        warning: "bg-warning-soft text-warning-foreground",
        danger: "bg-danger-soft text-danger-foreground",
        info: "bg-info-soft text-info-foreground",
      },
      size: {
        default:
          "h-5 min-w-5 px-2 has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5",
        lg: "h-6 px-2.5 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2 [&>svg]:size-4!",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

// Dot colour per tone: the solid step of the status ramp.
const dotTone: Record<string, string> = {
  neutral: "bg-muted-foreground/60",
  success: "bg-success",
  warning: "bg-warning",
  danger: "bg-danger",
  info: "bg-info",
  destructive: "bg-danger",
}

function Badge({
  className,
  variant = "default",
  size = "default",
  dot = false,
  render,
  children,
  ...props
}: useRender.ComponentProps<"span"> &
  VariantProps<typeof badgeVariants> & {
    /** A small leading dot in the tone's solid colour. Decorative: the label still names the state. */
    dot?: boolean
  }) {
  return useRender({
    defaultTagName: "span",
    props: mergeProps<"span">(
      {
        className: cn(badgeVariants({ variant, size }), dot && "pl-1.5", className),
        children: (
          <>
            {dot && (
              <span
                aria-hidden="true"
                data-slot="badge-dot"
                className={cn("size-1.5 shrink-0 rounded-full", dotTone[variant ?? ""] ?? "bg-current")}
              />
            )}
            {children}
          </>
        ),
      },
      props
    ),
    render,
    state: {
      slot: "badge",
      variant,
      size,
    },
  })
}

export { Badge, badgeVariants }
