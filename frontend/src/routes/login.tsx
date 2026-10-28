import { createFileRoute, redirect, useNavigate } from "@tanstack/react-router";
import { Zap } from "lucide-react";
import { useState, type FormEvent } from "react";
import { ErrorMessage } from "@/components/page-state";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { errorText } from "@/lib/api";
import { useSignIn } from "@/lib/auth";
import { GOALS } from "@/lib/format";
import { meQuery } from "@/lib/queries";


/**
 * Куда вести после входа: на запрошенную страницу (только свою, чтобы ссылкой нельзя было увести
 * на чужой сайт), иначе — на выбор курса.
 */
const afterLogin = (value: unknown) =>
  typeof value === "string" && value.startsWith("/") && !value.startsWith("//") && value !== "/" ? value : "/courses";

export const Route = createFileRoute("/login")({
  validateSearch: (search: Record<string, unknown>): { redirect?: string } =>
    typeof search.redirect === "string" ? { redirect: search.redirect } : {},
  beforeLoad: async ({ context, search }) => {
    if (await context.queryClient.ensureQueryData(meQuery)) throw redirect({ href: afterLogin(search.redirect) });
  },
  component: LoginPage,
});

function LoginPage() {
  const { redirect: back } = Route.useSearch();
  const navigate = useNavigate();
  const signIn = useSignIn();
  const [mode, setMode] = useState<"login" | "register">("register");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [goal, setGoal] = useState(10);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    signIn.mutate({ mode, email, password, goal }, { onSuccess: () => void navigate({ href: afterLogin(back), replace: true }) });
  };

  return (
    <div className="flex min-h-full items-center justify-center bg-linear-to-b from-accent to-background to-40% px-4 py-10">
      <Card className="w-full max-w-sm">
        <CardContent className="grid gap-5">
          <div className="grid justify-items-center gap-3 text-center">
            <div className="flex size-16 items-center justify-center rounded-2xl border-b-4 border-primary-shadow bg-primary text-primary-foreground">
              <Zap className="size-8" aria-hidden />
            </div>
            <h1 className="text-2xl font-semibold">АСУТП за 5 минут в день</h1>
            <p className="text-muted-foreground">Короткие интерактивные уроки: от датчиков до ПЛК и SCADA.</p>
          </div>

          <Tabs
            value={mode}
            onValueChange={(value) => {
              setMode(value as typeof mode);
              signIn.reset();
            }}
          >
            <TabsList className="w-full">
              <TabsTrigger value="register">Регистрация</TabsTrigger>
              <TabsTrigger value="login">Вход</TabsTrigger>
            </TabsList>
          </Tabs>

          <form onSubmit={submit} className="grid gap-4">
            <div className="grid gap-2">
              <Label htmlFor="email">E-mail</Label>
              <Input
                id="email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="password">Пароль</Label>
              <Input
                id="password"
                type="password"
                required
                minLength={mode === "register" ? 8 : 1}
                autoComplete={mode === "login" ? "current-password" : "new-password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={mode === "register" ? "Не короче 8 символов" : ""}
              />
            </div>

            {mode === "register" && (
              <div className="grid gap-2">
                <Label id="goal-label">Цель на день</Label>
                <ToggleGroup
                  type="single"
                  variant="outline"
                  className="w-full"
                  aria-labelledby="goal-label"
                  value={String(goal)}
                  onValueChange={(value) => value && setGoal(Number(value))}
                >
                  {GOALS.map((g) => (
                    <ToggleGroupItem key={g} value={String(g)} className="flex-1">
                      {g} мин
                    </ToggleGroupItem>
                  ))}
                </ToggleGroup>
              </div>
            )}

            {signIn.isError && <ErrorMessage>{errorText(signIn.error, "Не удалось выполнить запрос")}</ErrorMessage>}
            <Button size="lg" className="h-11 text-base" disabled={signIn.isPending}>
              {mode === "login" ? "Войти" : "Начать обучение"}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
