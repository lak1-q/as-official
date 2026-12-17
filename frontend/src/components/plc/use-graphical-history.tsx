import { useState, type KeyboardEvent } from "react";
import { Redo2, Undo2 } from "lucide-react";
import { MiniButton } from "./controls";

export function useGraphicalHistory<T>(value: T, onChange: (value: T) => void, normalize: (value: T) => T) {
  const [past, setPast] = useState<T[]>([]), [future, setFuture] = useState<T[]>([]);
  const commit = (next: T) => { setPast((items) => [...items.slice(-59), value]); setFuture([]); onChange(normalize(next)); };
  const undo = () => { if (past.length) { setFuture((items) => [value, ...items]); onChange(past[past.length - 1]); setPast(past.slice(0, -1)); } };
  const redo = () => { if (future.length) { setPast((items) => [...items, value]); onChange(future[0]); setFuture(future.slice(1)); } };
  return { commit, undo, redo, canUndo: !!past.length, canRedo: !!future.length };
}

export function GraphicalHistoryTools({ history }: { history: { undo: () => void; redo: () => void; canUndo: boolean; canRedo: boolean } }) {
  return <div className="flex gap-2" role="toolbar" aria-label="История схемы">
    <MiniButton aria-label="Отменить (Ctrl+Z)" onClick={history.undo} disabled={!history.canUndo}><Undo2 /> Отменить</MiniButton>
    <MiniButton aria-label="Повторить (Ctrl+Y)" onClick={history.redo} disabled={!history.canRedo}><Redo2 /> Повторить</MiniButton>
  </div>;
}

export function graphicalHistoryKey(event: KeyboardEvent, history: { undo: () => void; redo: () => void }) {
  if ((event.target as Element).closest('input, textarea, select, [contenteditable="true"]')) return;
  if (!(event.ctrlKey || event.metaKey)) return;
  const key = event.key.toLowerCase();
  if (key === "z" || key === "y") {
    event.preventDefault(); event.stopPropagation();
    if (key === "y" || event.shiftKey) history.redo(); else history.undo();
  }
}
