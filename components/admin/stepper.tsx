"use client";

import { useCallback, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { ArrowLeftIcon, CheckIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";

export type StepDef = {
  id: string;
  title: string;
  /** One short line under the title, shown for the active step. */
  description?: string;
  content: ReactNode;
  /**
   * Runs when the user presses Next (or Finish on the last step). Return an error message to stay on
   * the step, or nothing to move on. May be async (for a server check). Field-level errors belong
   * to the fields; the returned message is shown once above the actions.
   */
  validate?: () => string | void | null | undefined | Promise<string | void | null | undefined>;
  /** Optional step: Next is allowed without validation and the indicator says so. */
  optional?: boolean;
};

export type StepperState = {
  index: number;
  count: number;
  step: StepDef;
  isFirst: boolean;
  isLast: boolean;
  busy: boolean;
  error: string;
  next: () => Promise<void>;
  back: () => void;
  goTo: (index: number) => void;
};

/**
 * Multi-step state with per-step validation. Exposed separately so a page can drive its own layout;
 * most pages use <Stepper> below, which wires this to the standard progress header and footer.
 */
export function useStepper({ steps, onFinish, initial = 0 }: { steps: StepDef[]; onFinish: () => void | Promise<void>; initial?: number }): StepperState {
  const [index, setIndex] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const running = useRef(false);
  const count = steps.length;
  const step = steps[Math.min(index, count - 1)];

  const next = useCallback(async () => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError("");
    try {
      const message = await step.validate?.();
      if (message) {
        setError(message);
        return;
      }
      if (index < count - 1) setIndex(index + 1);
      else await onFinish();
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : "Xatolik yuz berdi. Qayta urinib ko‘ring.");
    } finally {
      running.current = false;
      setBusy(false);
    }
  }, [step, index, count, onFinish]);

  const back = useCallback(() => {
    setError("");
    setIndex(i => Math.max(0, i - 1));
  }, []);

  // Only earlier steps are reachable directly: later ones must pass validation first.
  const goTo = useCallback((target: number) => {
    setError("");
    setIndex(i => (target >= 0 && target < i ? target : i));
  }, []);

  return { index, count, step, isFirst: index === 0, isLast: index === count - 1, busy, error, next, back, goTo };
}

/**
 * Progress header: "2 / 4" with the step title, plus a segmented bar. Finished segments are buttons back.
 * `isDone`: for flows whose steps finish on the server (each step saves itself), say which are done
 * instead of "everything before the current one"; done steps after the current one stay reachable.
 */
export function StepperProgress({ steps, state, className, isDone }: { steps: StepDef[]; state: StepperState; className?: string; isDone?: (index: number) => boolean }) {
  return (
    <div className={cn("flex flex-col gap-3", className)}>
      <ol className="flex gap-1.5" aria-label="Bosqichlar">
        {steps.map((s, i) => {
          const done = isDone ? i !== state.index && isDone(i) : i < state.index;
          const current = i === state.index;
          const label = `${i + 1}. ${s.title}${done ? " (bajarildi)" : current ? " (hozirgi)" : ""}`;
          return (
            <li key={s.id} className="min-w-0 flex-1" aria-current={current ? "step" : undefined}>
              <button
                type="button"
                disabled={!done || state.busy}
                onClick={() => state.goTo(i)}
                aria-label={label}
                title={s.title}
                className="group/seg block w-full py-1.5 outline-none disabled:cursor-default"
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    "block h-1 rounded-full transition-colors duration-200 ease-out group-focus-visible/seg:ring-2 group-focus-visible/seg:ring-ring/40",
                    done ? "bg-primary group-hover/seg:bg-primary/80" : current ? "bg-primary/60" : "bg-fill-3"
                  )}
                />
                {/* Titles under the bar from sm up; phones get the single heading below instead. */}
                <span className={cn("mt-1.5 hidden truncate text-left text-xs sm:block", current ? "font-medium text-foreground" : done ? "text-foreground/80" : "text-muted-foreground")}>
                  {done && <CheckIcon aria-hidden="true" className="mr-1 -mt-0.5 inline size-3 text-primary" />}
                  {s.title}
                  {s.optional && <span className="text-muted-foreground"> · ixtiyoriy</span>}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/**
 * Multi-step form shell: progress, the active step's content, Back / Next. Next validates the
 * current step first; Finish on the last step calls `onFinish`. Renders a <form>, so Enter submits
 * the step. Content of inactive steps is unmounted: keep form state in the parent.
 */
export function Stepper({ steps, onFinish, finishLabel = "Saqlash", nextLabel = "Davom etish", backLabel = "Ortga", initial, className, aside }: { steps: StepDef[]; onFinish: () => void | Promise<void>; finishLabel?: string; nextLabel?: string; backLabel?: string; initial?: number; className?: string; /** Extra actions on the leading side of the footer (e.g. "Bekor qilish"). */ aside?: ReactNode }) {
  const state = useStepper({ steps, onFinish, initial });
  const headingId = useId();
  const errorId = useId();
  const { step } = state;
  const counter = useMemo(() => `${state.index + 1} / ${state.count}`, [state.index, state.count]);

  return (
    <form
      noValidate
      aria-labelledby={headingId}
      className={cn("flex flex-col gap-6", className)}
      onSubmit={e => {
        e.preventDefault();
        void state.next();
      }}
    >
      <StepperProgress steps={steps} state={state} />
      <div className="flex flex-col gap-1">
        <p className="text-xs text-muted-foreground tabular-nums">{counter}</p>
        <h2 id={headingId} className="font-heading text-base font-semibold text-balance">
          {step.title}
        </h2>
        {step.description && <p className="max-w-prose text-sm text-pretty text-muted-foreground">{step.description}</p>}
      </div>
      {/* key: remount per step so focus and transient field state start fresh. */}
      <div key={step.id} className="flex min-w-0 flex-col gap-4 motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-bottom-1 motion-safe:duration-200">
        {step.content}
      </div>
      {state.error && (
        <p id={errorId} role="alert" className="rounded-lg border border-danger-border bg-danger-soft px-3 py-2 text-sm text-danger-foreground">
          {state.error}
        </p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-4">
        <div className="flex items-center gap-2">
          {!state.isFirst && (
            <Button type="button" variant="ghost" onClick={state.back} disabled={state.busy}>
              <ArrowLeftIcon data-icon="inline-start" />
              {backLabel}
            </Button>
          )}
          {aside}
        </div>
        <Button type="submit" disabled={state.busy} aria-describedby={state.error ? errorId : undefined}>
          {state.busy && <Spinner data-icon="inline-start" />}
          {state.isLast ? finishLabel : nextLabel}
        </Button>
      </div>
    </form>
  );
}
