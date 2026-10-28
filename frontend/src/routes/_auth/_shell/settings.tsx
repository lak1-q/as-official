import { useQueryClient } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { LogOut } from "lucide-react";
import { useEffect, useState } from "react";
import { ChangePassword } from "@/components/change-password";
import { ErrorMessage } from "@/components/page-state";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { errorText } from "@/lib/api";
import { signOut, useUpdateUser, useUser } from "@/lib/auth";
import { GOALS } from "@/lib/format";

export const Route = createFileRoute("/_auth/_shell/settings")({
  component: SettingsPage,
});

function SettingsPage() {
  const user = useUser();
  const update = useUpdateUser();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [savedAt, setSavedAt] = useState(0);

  // «Сохранено» показываем ненадолго после каждого успешного сохранения.
  useEffect(() => {
    if (!savedAt) return;
    const timer = window.setTimeout(() => setSavedAt(0), 1500);
    return () => window.clearTimeout(timer);
  }, [savedAt]);

  const save = (patch: Parameters<typeof update.mutate>[0]) => update.mutate(patch, { onSuccess: () => setSavedAt(Date.now()) });

  const logout = () => {
    signOut(queryClient);
    void navigate({ to: "/login" });
  };

  const browserZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

  return (
    <div className="mx-auto grid max-w-lg gap-6">
      <div>
        <h1 className="text-2xl font-semibold">Настройки</h1>
        <p className="text-muted-foreground">{user.email}</p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle id="goal-title">Цель на день</CardTitle>
        </CardHeader>
        <CardContent>
          <ToggleGroup
            type="single"
            variant="outline"
            className="w-full"
            aria-labelledby="goal-title"
            value={String(user.daily_goal_minutes)}
            onValueChange={(value) => value && save({ daily_goal_minutes: Number(value) })}
          >
            {GOALS.map((g) => (
              <ToggleGroupItem key={g} value={String(g)} className="flex-1">
                {g} мин
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Напоминания по e-mail</CardTitle>
          <CardDescription>Письмо придёт, если сегодня не было занятий.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4">
          <div className="flex items-center gap-3">
            <Switch
              id="reminder"
              checked={user.reminder_enabled}
              onCheckedChange={(checked) => save({ reminder_enabled: checked })}
            />
            <Label htmlFor="reminder">Напоминать</Label>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="reminder-time">Время напоминания</Label>
            <Input
              id="reminder-time"
              type="time"
              className="w-36"
              value={user.reminder_time}
              disabled={!user.reminder_enabled}
              onChange={(e) => e.target.value && save({ reminder_time: e.target.value })}
            />
          </div>
          <p className="text-sm text-muted-foreground">
            Часовой пояс: {user.timezone}
            {browserZone && browserZone !== user.timezone && (
              <>
                {" "}
                <Button variant="link" className="h-auto p-0" onClick={() => save({ timezone: browserZone })}>
                  Использовать {browserZone}
                </Button>
              </>
            )}
          </p>
        </CardContent>
      </Card>

      {savedAt > 0 && (
        <p className="font-medium text-success" role="status">
          Сохранено
        </p>
      )}
      {update.isError && <ErrorMessage>{errorText(update.error, "Не удалось сохранить")}</ErrorMessage>}

      <ChangePassword />

      <Button variant="outline" size="lg" onClick={logout}>
        <LogOut aria-hidden />
        Выйти из аккаунта
      </Button>
    </div>
  );
}
