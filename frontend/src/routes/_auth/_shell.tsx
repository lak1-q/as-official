import { createFileRoute, Link, Outlet, useRouterState } from "@tanstack/react-router";
import { Gamepad2, GraduationCap, LibraryBig, Newspaper, Settings, Sparkles, SquareTerminal, Wrench, type LucideIcon } from "lucide-react";
import { cn } from "cn";
import { useUser } from "@/lib/auth";

/** Оболочка с навигацией: снизу на телефоне, слева на широком экране. */
export const Route = createFileRoute("/_auth/_shell")({
  component: Shell,
});

type Item = { to: "/courses" | "/exams" | "/assistant" | "/games" | "/playground" | "/settings" | "/admin" | "/news"; label: string; icon: LucideIcon };

function Shell() {
  const user = useUser();
  const isPlayground = useRouterState({ select: (state) => state.location.pathname === "/playground" });
  const isNews = useRouterState({ select: (state) => ["/news", "/admin/news"].includes(state.location.pathname.replace(/\/$/, "")) });
  const items: Item[] = [
    { to: "/courses", label: "Курсы", icon: LibraryBig },
    { to: "/news", label: "Новости АСУ ТП", icon: Newspaper },
    { to: "/exams", label: "Экзамены", icon: GraduationCap },
    { to: "/assistant", label: "ИИ-помощник", icon: Sparkles },
    { to: "/games", label: "Игры", icon: Gamepad2 },
    { to: "/playground", label: "Песочница", icon: SquareTerminal },
    { to: "/settings", label: "Настройки", icon: Settings },
    ...(user.is_admin ? [{ to: "/admin", label: "Админка", icon: Wrench } as const] : []),
  ];

  return (
    <div className="min-h-full">
      <nav
        aria-label="Основная навигация"
        className={cn("fixed inset-x-0 bottom-0 z-20 flex h-16 border-t bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:inset-y-0 md:right-auto md:h-auto md:flex-col md:gap-1 md:border-t-0 md:border-r md:p-3", isPlayground ? "md:w-16 md:p-2" : "md:w-56")}
      >
        <Brand className={cn("mb-4 hidden px-3 pt-1 md:block", isPlayground && "md:hidden")} />
        {items.map(({ to, label, icon: Icon }) => (
          <Link
            key={to}
            to={to}
            title={label}
            className={cn("flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 px-0.5 text-[0.65rem] font-semibold text-muted-foreground transition-colors hover:text-foreground data-[status=active]:bg-accent data-[status=active]:text-accent-foreground md:flex-none md:flex-row md:gap-3 md:rounded-lg md:px-3 md:py-2.5 md:text-sm md:normal-case", isPlayground ? "md:justify-center md:px-2" : "md:justify-start")}
          >
            <Icon className="size-5" aria-hidden />
            <span className={cn("max-w-full truncate", isPlayground && "md:sr-only")}>{label}</span>
          </Link>
        ))}
      </nav>
      <main className={cn("px-4 pt-4 pb-24", isPlayground ? "md:pt-4 md:pr-4 md:pb-4 md:pl-20" : "md:pt-8 md:pr-8 md:pb-10 md:pl-64")} data-testid="content">
        <div className={cn("mx-auto", isPlayground || isNews ? "max-w-[1440px]" : "max-w-2xl")}>
          <Brand className="mb-4 block w-fit md:hidden" />
          <Outlet />
        </div>
      </main>
    </div>
  );
}

/** Название в левом верхнем углу; ведёт на главную. */
function Brand({ className }: { className?: string }) {
  return (
    <Link
      to="/"
      data-testid="brand"
      className={cn("text-xl font-bold text-primary transition-opacity hover:opacity-80", className)}
    >
      Приложение
    </Link>
  );
}
