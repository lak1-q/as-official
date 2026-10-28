import { cn } from "cn";
import { Medal, Trophy } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { Leaderboard as LeaderboardData, LeaderboardRow } from "@/lib/types";

const MEDALS: Record<number, string> = { 1: "text-amber-500", 2: "text-slate-400", 3: "text-orange-700" };

function Row({ row }: { row: LeaderboardRow }) {
  return (
    <li
      data-testid={row.me ? "leaderboard-me" : undefined}
      className={cn(
        "grid grid-cols-[2.5rem_1fr_auto] items-center gap-2 rounded-lg px-2 py-2 text-sm",
        row.me && "bg-accent font-semibold text-accent-foreground ring-1 ring-primary/40",
      )}
    >
      <span className="flex items-center gap-1 tabular-nums">
        {row.place <= 3 && row.xp > 0 ? <Medal className={cn("size-4", MEDALS[row.place])} aria-hidden /> : null}
        {row.place}
      </span>
      <span className="truncate">{row.me ? "Вы" : row.name}</span>
      <span className="tabular-nums">{row.xp} XP</span>
    </li>
  );
}

/** Таблица лидеров: первые места по очкам и место текущего пользователя. */
export function Leaderboard({ data }: { data: LeaderboardData }) {
  const meInTop = data.top.some((row) => row.me);
  return (
    <Card data-testid="leaderboard">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-lg">
          <Trophy className="size-5 text-amber-500" aria-hidden />
          Таблица лидеров
        </CardTitle>
        <CardDescription>
          Ваше место: <strong className="text-foreground">{data.me.place}</strong> из {data.total} · очки за всё время
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-1">
        <div className="grid grid-cols-[2.5rem_1fr_auto] gap-2 px-2 text-xs text-muted-foreground">
          <span>Место</span>
          <span>Участник</span>
          <span>Очки</span>
        </div>
        {data.top.length === 0 && <p className="px-2 py-3 text-sm text-muted-foreground">Пока никто не набрал очков — станьте первым!</p>}
        <ol className="grid gap-0.5">
          {data.top.map((row, i) => (
            <Row key={i} row={row} />
          ))}
        </ol>
        {!meInTop && (
          <>
            <div className="px-2 text-center text-muted-foreground" aria-hidden>
              ⋯
            </div>
            <ol>
              <Row row={data.me} />
            </ol>
          </>
        )}
      </CardContent>
    </Card>
  );
}
