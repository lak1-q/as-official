import { cn } from "cn";
import type { ComponentProps, ReactNode } from "react";

/** Компактные поля для редакторов схем: в схеме их много, поэтому они меньше обычных. */
export function MiniSelect({ className, ...props }: ComponentProps<"select">) {
  return (
    <select
      className={cn("h-8 rounded-md border border-input bg-background px-1.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/50", className)}
      {...props}
    />
  );
}

export function MiniInput({ className, ...props }: ComponentProps<"input">) {
  return (
    <input
      spellCheck={false}
      autoComplete="off"
      className={cn(
        "h-8 min-w-0 rounded-md border border-input bg-background px-2 font-mono text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
        className,
      )}
      {...props}
    />
  );
}

/** Commit names on blur/Enter, avoiding declarations for every typed prefix. */
export function NameInput({ value, onCommit, ...props }: Omit<ComponentProps<"input">, "value" | "onChange" | "defaultValue"> & { value: string; onCommit: (value: string) => void }) {
  return <MiniInput key={value} {...props} defaultValue={value}
    onBlur={(event) => { const next = event.target.value.trim(); if (next !== value) onCommit(next); }}
    onKeyDown={(event) => {
      if (event.key === "Escape") { event.currentTarget.value = value; event.currentTarget.blur(); }
      if (event.key === "Enter") event.currentTarget.blur();
    }} />;
}

export function MiniButton({ className, children, ...props }: ComponentProps<"button"> & { children: ReactNode }) {
  return (
    <button
      type="button"
      className={cn(
        "inline-flex h-8 items-center gap-1 rounded-md border border-dashed border-primary/40 px-2 text-xs font-medium text-primary transition-colors hover:bg-accent [&_svg]:size-3.5",
        className,
      )}
      {...props}
    >
      {children}
    </button>
  );
}

export function RemoveButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className="inline-flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
    >
      ×
    </button>
  );
}

/** Список имён для подсказок в полях (datalist). */
export function Suggestions({ id, names }: { id: string; names: string[] }) {
  return (
    <datalist id={id}>
      {[...new Set(names)].map((name) => (
        <option key={name} value={name} />
      ))}
    </datalist>
  );
}
