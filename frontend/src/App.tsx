import type { ReactNode } from "react";
import { Navigate, NavLink, Outlet, Route, Routes, useLocation } from "react-router-dom";
import { useAuth } from "./auth";
import AdminLessonPage from "./pages/AdminLessonPage";
import AdminPage from "./pages/AdminPage";
import AuthPage from "./pages/AuthPage";
import LessonPage from "./pages/LessonPage";
import PathPage from "./pages/PathPage";
import ProgressPage from "./pages/ProgressPage";
import SettingsPage from "./pages/SettingsPage";

function RequireAuth({ admin = false, children }: { admin?: boolean; children: ReactNode }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <div className="center-screen">Загрузка…</div>;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  if (admin && !user.is_admin) return <Navigate to="/" replace />;
  return <>{children}</>;
}

function Shell() {
  const { user } = useAuth();
  const items = [
    { to: "/", label: "Путь", icon: "🏠", end: true },
    { to: "/progress", label: "Прогресс", icon: "📊" },
    { to: "/settings", label: "Настройки", icon: "⚙️" },
    ...(user?.is_admin ? [{ to: "/admin", label: "Админка", icon: "🛠️" }] : []),
  ];
  return (
    <div className="shell">
      <nav className="nav" aria-label="Основная навигация">
        <div className="nav-brand">АСУТП</div>
        {items.map((item) => (
          <NavLink key={item.to} to={item.to} end={item.end} className={({ isActive }) => `nav-link${isActive ? " active" : ""}`}>
            <span className="nav-icon" aria-hidden>
              {item.icon}
            </span>
            <span>{item.label}</span>
          </NavLink>
        ))}
      </nav>
      <main className="content">
        <Outlet />
      </main>
    </div>
  );
}

export default function App() {
  const { user, loading } = useAuth();
  return (
    <Routes>
      <Route path="/login" element={!loading && user ? <Navigate to="/" replace /> : <AuthPage />} />
      <Route
        path="/lesson/:id"
        element={
          <RequireAuth>
            <LessonPage />
          </RequireAuth>
        }
      />
      <Route
        element={
          <RequireAuth>
            <Shell />
          </RequireAuth>
        }
      >
        <Route index element={<PathPage />} />
        <Route path="progress" element={<ProgressPage />} />
        <Route path="settings" element={<SettingsPage />} />
        <Route
          path="admin"
          element={
            <RequireAuth admin>
              <AdminPage />
            </RequireAuth>
          }
        />
        <Route
          path="admin/lessons/:id"
          element={
            <RequireAuth admin>
              <AdminLessonPage />
            </RequireAuth>
          }
        />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
