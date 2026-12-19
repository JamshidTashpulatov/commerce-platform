import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "cn"
import { CircleAlertIcon, CircleCheckIcon, InfoIcon, TriangleAlertIcon } from "lucide-react"

const alertVariants = cva(
  "group/alert relative grid w-full gap-0.5 rounded-xl border px-3.5 py-3 text-left text-sm not-has-data-[slot=alert-description]:gap-y-0 has-data-[slot=alert-action]:grid-cols-[1fr_auto] has-data-[slot=alert-action]:gap-x-3 has-[>svg]:grid-cols-[auto_1fr] has-[>svg]:gap-x-2.5 has-[>svg]:has-data-[slot=alert-action]:grid-cols-[auto_1fr_auto] *:[svg]:row-span-2 *:[svg]:translate-y-0.5 *:[svg]:text-current *:[svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default: "border-border bg-card text-card-foreground",
        // Semantic tones: soft surface, hairline of the same hue, title and icon in the tone's text colour.
        // The description stays in that colour too (measured >= 4.5:1); weight, not a paler shade, separates it.
        info: "border-info-border bg-info-soft text-info-foreground *:data-[slot=alert-description]:text-info-foreground",
        success:
          "border-success-border bg-success-soft text-success-foreground *:data-[slot=alert-description]:text-success-foreground",
        warning:
          "border-warning-border bg-warning-soft text-warning-foreground *:data-[slot=alert-description]:text-warning-foreground",
        danger:
          "border-danger-border bg-danger-soft text-danger-foreground *:data-[slot=alert-description]:text-danger-foreground",
        /** Alias of `danger`, kept for shadcn compatibility. */
        destructive:
          "border-danger-border bg-danger-soft text-danger-foreground *:data-[slot=alert-description]:text-danger-foreground",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
)

const toneIcon = {
  info: InfoIcon,
  success: CircleCheckIcon,
  warning: TriangleAlertIcon,
  danger: CircleAlertIcon,
  destructive: CircleAlertIcon,
} as const

/**
 * Semantic variants draw their own leading icon. Pass `icon` to replace it, or `icon={false}` for none.
 * `role` defaults to "alert" only for danger; other tones are status messages that must not interrupt.
 */
function Alert({
  className,
  variant,
  icon,
  children,
  ...props
}: React.ComponentProps<"div"> &
  VariantProps<typeof alertVariants> & { icon?: React.ReactNode | false }) {
  const Icon = variant && variant !== "default" ? toneIcon[variant] : null
  const leading = icon === false ? null : icon ?? (Icon ? <Icon aria-hidden="true" /> : null)
  const urgent = variant === "danger" || variant === "destructive"
  return (
    <div
      data-slot="alert"
      data-variant={variant ?? "default"}
      role={urgent ? "alert" : "status"}
      className={cn(alertVariants({ variant }), className)}
      {...props}
    >
      {leading}
      {children}
    </div>
  )
}

function AlertTitle({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="alert-title"
      className={cn(
        "font-medium group-has-[>svg]/alert:col-start-2 [&_a]:underline [&_a]:underline-offset-3",
        className
      )}
      {...props}
    />
  )
}

function AlertDescription({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="alert-description"
      className={cn(
        "text-sm text-pretty text-muted-foreground [&_a]:underline [&_a]:underline-offset-3 [&_p:not(:last-child)]:mb-2",
        className
      )}
      {...props}
    />
  )
}

function AlertAction({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="alert-action"
      className={cn(
        "col-start-2 row-span-2 row-start-1 self-start group-has-[>svg]/alert:col-start-3",
        className
      )}
      {...props}
    />
  )
}

export { Alert, AlertTitle, AlertDescription, AlertAction }
