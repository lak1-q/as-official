import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Leaderboard } from "./leaderboard";

describe("Leaderboard", () => {
  it("выделяет мою строку в топе и не дублирует её", () => {
    const me = { place: 2, name: "me***", xp: 60, me: true };
    render(<Leaderboard data={{ top: [{ place: 1, name: "an***", xp: 100, me: false }, me], me, total: 5 }} />);
    expect(within(screen.getByTestId("leaderboard-me")).getByText("Вы")).toBeInTheDocument();
    expect(screen.getAllByTestId("leaderboard-me")).toHaveLength(1);
    expect(screen.getByText("an***")).toBeInTheDocument();
    expect(screen.getByText(/Ваше место:/)).toHaveTextContent("Ваше место: 2 из 5");
  });

  it("показывает моё место отдельно, если я не в топе", () => {
    const me = { place: 14, name: "me***", xp: 0, me: true };
    render(<Leaderboard data={{ top: [{ place: 1, name: "an***", xp: 100, me: false }], me, total: 20 }} />);
    const mine = screen.getByTestId("leaderboard-me");
    expect(mine).toHaveTextContent("14");
    expect(mine).toHaveTextContent("Вы");
    expect(screen.getByText("⋯")).toBeInTheDocument();
  });
});
