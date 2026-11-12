import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { AssistantMaterial } from "./assistant-material";
import { assistantMaterialQuery, type Material } from "@/lib/assistant";

const base: Material = {
  id: 1, topic: "ПИД-регулятор", title: "ПИД: конспект", created_at: "2026-11-12T10:00:00Z", completed: false,
  summary: [{ heading: "Определение", body: "Регулятор управляет процессом.", source_ids: ["web:1"] }],
  sources: [{ id: "web:1", kind: "web", title: "Учебник", url: "https://example.edu/pid" }],
  questions: Array.from({ length: 5 }, (_, i) => ({ prompt: `Учебный вопрос ${i + 1}`, options: ["Первый", "Второй", "Третий", "Четвёртый"], source_ids: ["web:1"] })),
  review: null,
};

function setup(material: Material) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity }, mutations: { retry: false } } });
  client.setQueryData(assistantMaterialQuery(1).queryKey, material);
  function Harness() {
    const { data } = useQuery(assistantMaterialQuery(1));
    return data ? <AssistantMaterial material={data} /> : null;
  }
  render(<QueryClientProvider client={client}><Harness /></QueryClientProvider>);
}

describe("ИИ-помощник: самостоятельный тест", () => {
  it("ждёт все ответы, проверяет на сервере и позволяет повторить", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({
      ...base, completed: true,
      questions: base.questions.map((question) => ({ ...question, correct_index: 0, explanation: "Правильное объяснение" })),
      review: { answers: [0, 0, 0, 0, 0], correct: 5, total: 5 },
    }), { status: 200 }));
    try {
      setup(base);
      expect(screen.getByRole("button", { name: "Проверить ответы" })).toBeDisabled();
      for (const group of screen.getAllByRole("group")) {
        await userEvent.click(within(group).getByRole("radio", { name: "Первый" }));
      }
      await userEvent.click(screen.getByRole("button", { name: "Проверить ответы" }));
      expect(await screen.findByText("Верно 5 из 5")).toBeInTheDocument();
      expect(fetchMock).toHaveBeenCalledWith("/api/assistant/materials/1/quiz", expect.objectContaining({
        method: "POST", body: JSON.stringify({ answers: [0, 0, 0, 0, 0] }),
      }));
      expect(screen.getAllByText("Правильное объяснение")).toHaveLength(5);
      await userEvent.click(screen.getByRole("button", { name: "Пройти ещё раз" }));
      expect(screen.getByRole("button", { name: "Проверить ответы" })).toBeDisabled();
      expect(screen.queryByText("Правильное объяснение")).toBeNull();
      expect(screen.getAllByRole("radio").every((radio) => !(radio as HTMLInputElement).checked)).toBe(true);
    } finally {
      fetchMock.mockRestore();
    }
  });

  it("восстанавливает разбор из истории и выводит внешний текст без HTML", () => {
    setup({ ...base, title: "<img src=x onerror=alert(1)>", completed: true,
      questions: base.questions.map((question) => ({ ...question, correct_index: 1, explanation: "Объяснение" })),
      review: { answers: [0, 1, 1, 1, 1], correct: 4, total: 5 },
      sources: [{ ...base.sources[0], url: "javascript:alert(1)" }],
    });
    expect(screen.getByText("Верно 4 из 5")).toBeInTheDocument();
    expect(screen.getByText("<img src=x onerror=alert(1)>")).toBeInTheDocument();
    expect(screen.queryByRole("img")).toBeNull();
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.getByText("Ваш ответ — неверно")).toBeInTheDocument();
  });
});
