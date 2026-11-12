import { afterEach, describe, expect, it, vi } from "vitest";
import { generateMaterial } from "./assistant";

afterEach(() => vi.restoreAllMocks());

describe("Кодировка запроса ИИ-помощника", () => {
  it("сохраняет кириллицу, ё, кавычки, переводы строк и emoji при отправке и получении", async () => {
    const topic = 'Объясни ПИД-регулятор: ёмкость, "ошибка" и обратная связь. ⚙️\nПриведи пример.';
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, options) => {
      expect(options?.headers).toMatchObject({ "Content-Type": "application/json; charset=utf-8" });
      const body = options?.body as string;
      expect([...body].every((character) => character.charCodeAt(0) < 128)).toBe(true);
      expect(JSON.parse(body)).toEqual({ topic });
      // Имитируем нормальный UTF-8 ответ сервера с исходным вопросом.
      return new Response(JSON.stringify({ id: 1, topic, title: "ПИД-регулятор" }), {
        status: 201, headers: { "Content-Type": "application/json; charset=utf-8" },
      });
    });
    const result = await generateMaterial(topic);
    expect(result.topic).toBe(topic);
    expect(result.title).toBe("ПИД-регулятор");
    expect(fetchMock).toHaveBeenCalledOnce();
  });
});
