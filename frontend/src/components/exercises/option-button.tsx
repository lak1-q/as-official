import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "cn";
import type { ComponentProps } from "react";

export const optionVariants = cva(
  "flex w-full min-h-12 items-center gap-3 rounded-xl border-2 border-b-4 bg-card px-4 py-3 text-left text-base font-medium transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-default disabled:opacity-60 enabled:hover:bg-muted active:enabled:translate-y-px",
  {
    variants: {
      state: {
        idle: "border-border",
        selected: "border-primary bg-accent text-accent-foreground enabled:hover:bg-accent",
        ok: "border-success bg-success/10 disabled:opacity-100",
        bad: "border-destructive bg-destructive/10 disabled:opacity-100",
      },
    },
    defaultVariants: { state: "idle" },
  },
);

export type OptionState = NonNullable<VariantProps<typeof optionVariants>["state"]>;

/** Цвета пар в сопоставлении — по порядку, в котором пары созданы. */
export const PAIR_COLORS = [
  "border-sky-500 bg-sky-50 dark:bg-sky-950/40",
  "border-amber-700 bg-amber-50 dark:bg-amber-950/40",
  "border-orange-500 bg-orange-50 dark:bg-orange-950/40",
  "border-pink-500 bg-pink-50 dark:bg-pink-950/40",
  "border-teal-500 bg-teal-50 dark:bg-teal-950/40",
  "border-yellow-500 bg-yellow-50 dark:bg-yellow-950/40",
];

type Props = ComponentProps<"button"> & {
  state?: OptionState;
  /** Номер варианта слева от текста. */
  index?: number;
};

export function OptionButton({ state = "idle", index, className, children, ...props }: Props) {
  return (
    <button type="button" data-option className={cn(optionVariants({ state }), className)} {...props}>
      {index !== undefined && (
        <span
          aria-hidden
          className="flex size-7 shrink-0 items-center justify-center rounded-lg border-2 text-sm font-semibold text-muted-foreground"
        >
          {index}
        </span>
      )}
      <span data-option-text>{children}</span>
    </button>
  );
}

/** Состояние варианта: выбран ли он и что показала проверка. */
export function optionState(selected: boolean, result: { correct: boolean } | null): OptionState {
  if (!selected) return "idle";
  if (!result) return "selected";
  return result.correct ? "ok" : "bad";
}
