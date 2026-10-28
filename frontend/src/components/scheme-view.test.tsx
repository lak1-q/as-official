import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { SchemeSymbol } from "@/lib/types";
import { SchemeView, SymbolShape } from "./scheme-view";

const ALL: SchemeSymbol[] = [
  "no", "nc", "coil", "lamp", "resistor", "capacitor", "inductor", "fuse", "switch", "diode", "diode_rev", "led", "led_rev",
];

describe("SchemeView", () => {
  it("подписывает шины питания, если они заданы", () => {
    render(
      <SchemeView
        scheme={{ rung: ["a"], rails: ["+5 В", "0 В"], elements: [{ id: "r", symbol: "resistor", label: "Резистор" }] }}
        values={{ a: "r" }}
        label="Цепь"
      />,
    );
    const rails = screen.getByTestId("scheme-rails");
    expect(rails).toHaveTextContent("+5 В");
    expect(rails).toHaveTextContent("0 В");
    expect(screen.getByRole("img", { name: "Цепь" }).getAttribute("viewBox")).toMatch(/^0 -18 /);
  });

  it("без подписей шин не сдвигает схему", () => {
    render(<SchemeView scheme={{ rung: ["a"], elements: [{ id: "no", symbol: "no", label: "НО" }] }} values={{}} label="Ступень" />);
    expect(screen.queryByTestId("scheme-rails")).toBeNull();
    expect(screen.getByRole("img", { name: "Ступень" }).getAttribute("viewBox")).toMatch(/^0 0 /);
  });
});

describe("SymbolShape", () => {
  it.each(ALL)("рисует символ %s", (symbol) => {
    const { container } = render(
      <svg>
        <SymbolShape symbol={symbol} cx={50} cy={40} />
      </svg>,
    );
    expect(container.querySelector("svg > g")?.childElementCount).toBeGreaterThan(0);
  });

  it("развёрнутый диод — зеркальное отражение обычного", () => {
    const { container } = render(
      <svg>
        <SymbolShape symbol="diode" cx={50} cy={40} />
        <SymbolShape symbol="diode_rev" cx={50} cy={40} />
      </svg>,
    );
    const [forward, reversed] = container.querySelectorAll("svg > g");
    expect(forward.getAttribute("transform")).toBeNull();
    expect(reversed.getAttribute("transform")).toBe("translate(100 0) scale(-1 1)");
  });
});
