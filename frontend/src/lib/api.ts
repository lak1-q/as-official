const TOKEN_KEY = "asutp.token";

export const tokenStore = {
  get: () => localStorage.getItem(TOKEN_KEY),
  set: (token: string) => localStorage.setItem(TOKEN_KEY, token),
  clear: () => localStorage.removeItem(TOKEN_KEY),
};

/** Событие, по которому приложение сбрасывает сессию (сервер ответил 401 на запрос с токеном). */
export const LOGOUT_EVENT = "asutp:logout";

export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** Текст ошибки для пользователя: сообщение сервера или запасной вариант. */
export function errorText(error: unknown, fallback: string): string {
  return error instanceof ApiError ? error.message : fallback;
}

/** FastAPI отдаёт detail строкой или списком ошибок валидации — приводим к читаемому тексту. */
function messageFrom(detail: unknown, status: number): string {
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail) && detail.length) {
    const first = detail[0] as { loc?: string[]; msg?: string };
    const field = first.loc?.at(-1);
    if (field === "email") return "Введите корректный e-mail";
    if (field === "password") return "Пароль: не короче 8 символов";
    return first.msg ?? "Проверьте введённые данные";
  }
  return status >= 500 ? "Ошибка сервера. Попробуйте позже" : "Что-то пошло не так";
}

type Options = { method?: string; body?: unknown };

export async function api<T>(path: string, { method = "GET", body }: Options = {}): Promise<T> {
  const headers: Record<string, string> = {};
  const token = tokenStore.get();
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers["Content-Type"] = "application/json; charset=utf-8";

  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      headers,
      // Unicode-последовательности JSON сохраняют кириллицу даже при перекодировке
      // тела промежуточным сервером. На сервере JSON восстанавливает исходный текст.
      body: body === undefined ? undefined : JSON.stringify(body).replace(/[\u0080-\uffff]/g,
        (character) => `\\u${character.charCodeAt(0).toString(16).padStart(4, "0")}`),
    });
  } catch {
    throw new ApiError(0, "Нет связи с сервером. Проверьте интернет");
  }

  if (response.status === 204) return undefined as T;
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    if (response.status === 401 && token) {
      tokenStore.clear();
      window.dispatchEvent(new Event(LOGOUT_EVENT));
    }
    throw new ApiError(response.status, messageFrom(data?.detail, response.status));
  }
  return data as T;
}
