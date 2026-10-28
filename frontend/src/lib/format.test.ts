import { describe, expect, it } from "vitest";
import { goalPercent, pluralDays, weekday } from "./format";

describe("format", () => {
  it("склоняет «день»", () => {
    expect([1, 2, 5, 11, 12, 21, 22, 25, 111].map(pluralDays)).toEqual(["день", "дня", "дней", "дней", "дней", "день", "дня", "дней", "дней"]);
  });

  it("день недели не зависит от часового пояса", () => {
    expect(weekday("2026-10-28")).toBe("Ср");
  });

  it("процент цели не больше 100", () => {
    expect(goalPercent(5, 10)).toBe(50);
    expect(goalPercent(30, 10)).toBe(100);
  });
});
