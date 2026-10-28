import { useRouter, type ErrorComponentProps } from "@tanstack/react-router";
import { CircleAlert, LoaderCircle } from "lucide-react";
import type { ReactNode } from "react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { errorText } from "@/lib/api";

export function Loading({ label = "Загрузка…" }: { label?: string }) {
  return (
    <div className="flex min-h-[50vh] items-center justify-center gap-2 text-muted-foreground" role="status">
      <LoaderCircle className="size-5 animate-spin" aria-hidden />
      {label}
    </div>
  );
}

export function ErrorMessage({ children }: { children: ReactNode }) {
  return (
    <Alert variant="destructive">
      <CircleAlert aria-hidden />
      <AlertDescription>{children}</AlertDescription>
    </Alert>
  );
}

/** Ошибка загрузки маршрута: сообщение и повтор. */
export function RouteError({ error }: ErrorComponentProps) {
  const router = useRouter();
  return (
    <div className="mx-auto grid max-w-md gap-4 py-12">
      <Alert variant="destructive">
        <CircleAlert aria-hidden />
        <AlertTitle>Не удалось загрузить данные</AlertTitle>
        <AlertDescription>{errorText(error, "Попробуйте обновить страницу")}</AlertDescription>
      </Alert>
      <Button variant="outline" onClick={() => void router.invalidate()}>
        Повторить
      </Button>
    </div>
  );
}
