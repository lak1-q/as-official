import { createFileRoute, Link, Outlet } from "@tanstack/react-router";
import { LibraryBig, Settings, SquareTerminal, Wrench, type LucideIcon } from "lucide-react";
import { useUser } from "@/lib/auth";

/** Оболочка с навигацией: снизу на телефоне, слева на широком экране. */
export const Route = createFileRoute("/_auth/_shell")({
  component: Shell,
});

type Item = { to: "/courses" | "/playground" | "/settings" | "/admin"; label: string; icon: LucideIcon };

function Shell() {
  const user = useUser();
  const items: Item[] = [
    { to: "/courses", label: "Курсы", icon: LibraryBig },
    { to: "/playground", label: "Песочница", icon: SquareTerminal },
    { to: "/settings", label: "Настройки", icon: Settings },
    ...(user.is_admin ? [{ to: "/admin", label: "Админка", icon: Wrench } as const] : []),
  ];

  return (
    <div className="min-h-full">
      <nav
        aria-label="Основная навигация"
        className="fixed inset-x-0 bottom-0 z-20 flex h-16 border-t bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:inset-y-0 md:right-auto md:h-auto md:w-56 md:flex-col md:gap-1 md:border-t-0 md:border-r md:p-3"
      >
        {items.map(({ to, label, icon: Icon }) => (
          <Link
            key={to}
            to={to}
            className="flex flex-1 flex-col items-center justify-center gap-0.5 text-[0.7rem] font-semibold text-muted-foreground uppercase transition-colors hover:text-foreground data-[status=active]:bg-accent data-[status=active]:text-accent-foreground md:flex-none md:flex-row md:justify-start md:gap-3 md:rounded-lg md:px-3 md:py-2.5 md:text-sm md:normal-case"
          >
            <Icon className="size-5" aria-hidden />
            <span>{label}</span>
          </Link>
        ))}
      </nav>
      <main className="px-4 pt-4 pb-24 md:pt-8 md:pr-8 md:pb-10 md:pl-64" data-testid="content">
        <div className="mx-auto max-w-2xl">
          <Outlet />
        </div>
      </main>
    </div>
  );
}
