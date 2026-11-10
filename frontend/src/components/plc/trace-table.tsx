import { cn } from "cn";

type Cell = string | number | boolean;

/** Таблица симуляции: строки — циклы, столбцы — переменные. BOOL — цветом, изменения — жирным. */
export function TraceTable({ columns, rows, selectedRow, onSelectRow }: { columns: string[]; rows: Cell[][]; selectedRow?: number; onSelectRow?: (row: number) => void }) {
  if (!rows.length) return <p className="text-sm text-muted-foreground">Нет данных: программа не выполнила ни одного цикла.</p>;
  return (
    <div className="max-h-[28rem] overflow-auto rounded-xl border" data-testid="trace-table">
      <table className="w-full border-collapse text-sm">
        <thead className="sticky top-0 z-10 bg-muted">
          <tr>
            {columns.map((c) => (
              <th key={c} className="border-b px-2 py-1.5 text-left font-mono text-xs font-semibold whitespace-nowrap">
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, r) => (
            <tr key={r} className="odd:bg-background even:bg-muted/30" aria-selected={selectedRow === undefined ? undefined : selectedRow === r} tabIndex={onSelectRow ? 0 : undefined} onClick={() => onSelectRow?.(r)} onKeyDown={(event) => { if (onSelectRow && (event.key === "Enter" || event.key === " ")) { event.preventDefault(); onSelectRow(r); } }}>
              {row.map((cell, c) => {
                const changed = r > 0 && c > 1 && rows[r - 1][c] !== cell;
                return (
                  <td
                    key={c}
                    className={cn(
                      "border-b px-2 py-1 font-mono text-xs whitespace-nowrap tabular-nums",
                      c < 2 && "text-muted-foreground",
                      typeof cell === "boolean" && (cell ? "bg-success/20 text-success" : "text-muted-foreground"),
                      changed && "font-bold",
                    )}
                  >
                    {typeof cell === "boolean" ? (cell ? "TRUE" : "FALSE") : String(cell)}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
