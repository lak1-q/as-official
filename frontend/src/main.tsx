import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createRouter, RouterProvider } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { registerSW } from "virtual:pwa-register";
import { Loading, RouteError } from "@/components/page-state";
import { ApiError, LOGOUT_EVENT } from "@/lib/api";
import { signOut } from "@/lib/auth";
import { routeTree } from "./routeTree.gen";
import "./index.css";

registerSW({ immediate: true });

// Тёмная тема — по системной настройке.
const dark = window.matchMedia("(prefers-color-scheme: dark)");
const applyTheme = () => document.documentElement.classList.toggle("dark", dark.matches);
applyTheme();
dark.addEventListener("change", applyTheme);

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Ошибки 4xx повторять бессмысленно: нет доступа или нет такого объекта.
      retry: (count, error) => !(error instanceof ApiError && error.status >= 400 && error.status < 500) && count < 2,
      refetchOnWindowFocus: false,
    },
  },
});

const router = createRouter({
  routeTree,
  context: { queryClient },
  defaultPreload: "intent",
  // Свежесть данных решает TanStack Query, а не кэш роутера.
  defaultPreloadStaleTime: 0,
  defaultPendingComponent: () => <Loading />,
  defaultErrorComponent: RouteError,
  scrollRestoration: true,
});

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}

// Сервер отозвал токен — выходим и отправляем на вход.
window.addEventListener(LOGOUT_EVENT, () => {
  signOut(queryClient);
  void router.navigate({ to: "/login" });
});

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
);
