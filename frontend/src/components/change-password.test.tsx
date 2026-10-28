import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { tokenStore } from "@/lib/api";
import { ChangePassword } from "./change-password";

function setup() {
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <ChangePassword />
    </QueryClientProvider>,
  );
  const user = userEvent.setup();
  const fill = async (current: string, next: string, repeat = next) => {
    await user.type(screen.getByLabelText("Текущий пароль"), current);
    await user.type(screen.getByLabelText("Новый пароль"), next);
    await user.type(screen.getByLabelText("Повторите новый пароль"), repeat);
    await user.click(screen.getByRole("button", { name: "Сменить пароль" }));
  };
  return { fill };
}

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe("ChangePassword", () => {
  it("не отправляет запрос, если повтор не совпадает", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const { fill } = setup();
    await fill("oldpassword", "newpassword1", "newpassword2");
    expect(screen.getByRole("alert")).toHaveTextContent("не совпадают");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("не отправляет слишком короткий пароль", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const { fill } = setup();
    await fill("oldpassword", "short");
    expect(screen.getByRole("alert")).toHaveTextContent("не короче 8");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("после смены сохраняет новый токен и очищает поля", async () => {
    tokenStore.set("old-token");
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({ token: "new-token" }), { status: 200 }));
    vi.stubGlobal("fetch", fetch);
    const { fill } = setup();
    await fill("oldpassword", "newpassword1");

    expect(await screen.findByRole("status")).toHaveTextContent("Пароль изменён");
    expect(tokenStore.get()).toBe("new-token");
    expect(screen.getByLabelText("Новый пароль")).toHaveValue("");
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe("/api/me/password");
    expect(JSON.parse(init.body)).toEqual({ current_password: "oldpassword", new_password: "newpassword1" });
  });

  it("показывает ошибку сервера при неверном текущем пароле", async () => {
    tokenStore.set("token");
    const body = JSON.stringify({ detail: "Неверный текущий пароль" });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(body, { status: 400 })));
    const { fill } = setup();
    await fill("wrongpassword", "newpassword1");
    expect(await screen.findByRole("alert")).toHaveTextContent("Неверный текущий пароль");
    expect(tokenStore.get()).toBe("token"); // неверный пароль не разлогинивает
  });
});
