import { cn } from "cn";
import { Progress } from "@/components/ui/progress";
import { goalPercent, minutes } from "@/lib/format";
import type { Today } from "@/lib/types";

/** Цель на день: подпись и полоса. */
export function GoalProgress({ today, label = "Цель на день", className }: { today: Today; label?: string; className?: string }) {
  return (
    <div className={cn("grid gap-1.5", className)}>
      <div className="flex justify-between gap-2 text-sm font-medium">
        <span>{label}</span>
        <span className={cn("tabular-nums", today.goal_reached && "text-success")}>
          {minutes(today.minutes)} / {today.goal_minutes} мин
        </span>
      </div>
      <Progress value={goalPercent(today.minutes, today.goal_minutes)} className="h-2.5" aria-label={label} />
    </div>
  );
}
