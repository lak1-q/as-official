import { useState, type FormEvent } from "react";
import { ErrorMessage } from "@/components/page-state";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { errorText } from "@/lib/api";
import { useChangePassword } from "@/lib/auth";

const MIN_LENGTH = 8;

/** Карточка смены пароля в настройках. */
export function ChangePassword() {
  const change = useChangePassword();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [repeat, setRepeat] = useState("");
  // Ошибки, которые видно без запроса к серверу.
  const [localError, setLocalError] = useState("");

  const submit = (event: FormEvent) => {
    event.preventDefault();
    change.reset();
    if (next.length < MIN_LENGTH) return setLocalError(`Новый пароль: не короче ${MIN_LENGTH} символов`);
    if (next !== repeat) return setLocalError("Новый пароль и повтор не совпадают");
    if (next === current) return setLocalError("Новый пароль совпадает с текущим");
    setLocalError("");
    change.mutate(
      { current_password: current, new_password: next },
      {
        onSuccess: () => {
          setCurrent("");
          setNext("");
          setRepeat("");
        },
      },
    );
  };

  const error = localError || (change.isError ? errorText(change.error, "Не удалось сменить пароль") : "");

  return (
    <Card>
      <CardHeader>
        <CardTitle>Пароль</CardTitle>
        <CardDescription>После смены пароля на других устройствах нужно будет войти заново.</CardDescription>
      </CardHeader>
      <CardContent>
        <form className="grid gap-4" onSubmit={submit} data-testid="change-password">
          <div className="grid gap-2">
            <Label htmlFor="current-password">Текущий пароль</Label>
            <Input
              id="current-password"
              type="password"
              required
              autoComplete="current-password"
              value={current}
              onChange={(e) => setCurrent(e.target.value)}
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="new-password">Новый пароль</Label>
            <Input
              id="new-password"
              type="password"
              required
              autoComplete="new-password"
              placeholder={`Не короче ${MIN_LENGTH} символов`}
              value={next}
              onChange={(e) => setNext(e.target.value)}
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="repeat-password">Повторите новый пароль</Label>
            <Input
              id="repeat-password"
              type="password"
              required
              autoComplete="new-password"
              value={repeat}
              onChange={(e) => setRepeat(e.target.value)}
            />
          </div>
          {error && <ErrorMessage>{error}</ErrorMessage>}
          {change.isSuccess && (
            <p className="font-medium text-success" role="status">
              Пароль изменён
            </p>
          )}
          <Button className="justify-self-start" disabled={change.isPending}>
            Сменить пароль
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
