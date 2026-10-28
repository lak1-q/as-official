export function pluralDays(n: number): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return "день";
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return "дня";
  return "дней";
}

const WEEKDAYS = ["Вс", "Пн", "Вт", "Ср", "Чт", "Пт", "Сб"];

/** День недели для даты вида 2026-10-28 (без сдвига часового пояса). */
export function weekday(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return WEEKDAYS[new Date(y, m - 1, d).getDay()];
}

/** Минуты с одним знаком после запятой. */
export const minutes = (value: number) => Math.round(value * 10) / 10;

/** Процент выполнения цели, не больше 100. */
export const goalPercent = (done: number, goal: number) => Math.min(100, Math.round((done / goal) * 100));

/** Варианты цели на день, минут. */
export const GOALS = [5, 10, 15];
