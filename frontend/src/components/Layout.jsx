import React from "react";
import { NavLink, useNavigate } from "react-router-dom";
import { useAuth } from "../lib/AuthContext";
import { Button } from "./ui/button";
import {
  LayoutDashboard, FileText, AlertTriangle, Gavel, BookOpen,
  ShieldCheck, Users, ScrollText, LogOut, User as UserIcon,
  Languages, Bell,
} from "lucide-react";
import NotificationBell from "./NotificationBell";

const navByRole = {
  agent: [
    { key: "dashboard", icon: LayoutDashboard, path: "/" },
    { key: "violations", icon: AlertTriangle, path: "/violations" },
    { key: "evaluations", icon: FileText, path: "/evaluations" },
    { key: "knowledgeBase", icon: BookOpen, path: "/knowledge" },
  ],
  qa: [
    { key: "dashboard", icon: LayoutDashboard, path: "/" },
    { key: "violations", icon: AlertTriangle, path: "/violations" },
    { key: "evaluations", icon: FileText, path: "/evaluations" },
    { key: "appeals", icon: Gavel, path: "/appeals" },
    { key: "knowledgeBase", icon: BookOpen, path: "/knowledge" },
  ],
  supervisor: [
    { key: "dashboard", icon: LayoutDashboard, path: "/" },
    { key: "teamMembers", icon: Users, path: "/team" },
    { key: "violations", icon: AlertTriangle, path: "/violations" },
    { key: "appeals", icon: Gavel, path: "/appeals" },
    { key: "knowledgeBase", icon: BookOpen, path: "/knowledge" },
  ],
  management: [
    { key: "dashboard", icon: LayoutDashboard, path: "/" },
    { key: "violations", icon: AlertTriangle, path: "/violations" },
    { key: "evaluations", icon: FileText, path: "/evaluations" },
    { key: "auditLogs", icon: ScrollText, path: "/audit" },
  ],
  it: [
    { key: "dashboard", icon: LayoutDashboard, path: "/" },
    { key: "users", icon: Users, path: "/users" },
    { key: "auditLogs", icon: ScrollText, path: "/audit" },
  ],
};

export default function Layout({ children }) {
  const { user, logout, t, lang, setLang } = useAuth();
  const nav = useNavigate();
  const items = navByRole[user?.role] || [];

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--ink)]">
      <div className="grid grid-cols-1 lg:grid-cols-[260px_1fr] min-h-screen">
        {/* Sidebar */}
        <aside className="bg-white border-e border-[var(--line)] flex flex-col" data-testid="sidebar">
          <div className="px-5 py-6 border-b border-[var(--line)]">
            <div className="flex items-center gap-2">
              <div className="w-9 h-9 bg-[var(--ink)] text-white grid place-items-center rounded-[4px]">
                <ShieldCheck size={20} />
              </div>
              <div>
                <div className="font-display text-lg font-bold leading-none">{t("appName")}</div>
                <div className="text-[11px] text-[var(--ink-soft)] mt-1 uppercase tracking-wider">{t(user?.role || "")}</div>
              </div>
            </div>
          </div>
          <nav className="flex-1 py-4">
            {items.map((it) => (
              <NavLink
                key={it.key}
                to={it.path}
                end={it.path === "/"}
                data-testid={`nav-${it.key}`}
                className={({ isActive }) =>
                  `flex items-center gap-3 px-5 py-3 text-sm border-s-2 transition-colors ${
                    isActive
                      ? "border-s-[var(--ink)] bg-[var(--bg)] font-semibold"
                      : "border-s-transparent text-[var(--ink-soft)] hover:bg-[var(--bg)] hover:text-[var(--ink)]"
                  }`
                }
              >
                <it.icon size={18} />
                <span>{t(it.key)}</span>
              </NavLink>
            ))}
          </nav>
          <div className="border-t border-[var(--line)] p-4 space-y-2">
            <button
              onClick={() => nav("/profile")}
              data-testid="nav-profile"
              className="w-full flex items-center gap-3 px-3 py-2 text-sm hover:bg-[var(--bg)] rounded-[4px]"
            >
              <UserIcon size={16} /> {t("profile")}
            </button>
            <button
              onClick={() => setLang(lang === "ar" ? "en" : "ar")}
              data-testid="btn-lang-toggle"
              className="w-full flex items-center gap-3 px-3 py-2 text-sm hover:bg-[var(--bg)] rounded-[4px]"
            >
              <Languages size={16} /> {lang === "ar" ? "English" : "العربية"}
            </button>
            <Button
              variant="outline"
              data-testid="btn-logout"
              className="w-full rounded-[4px]"
              onClick={async () => { await logout(); nav("/login"); }}
            >
              <LogOut size={16} className="me-2" /> {t("logout")}
            </Button>
          </div>
        </aside>

        {/* Main */}
        <main className="flex flex-col">
          <header className="bg-white border-b border-[var(--line)] px-6 py-4 flex items-center justify-between">
            <div>
              <div className="text-[11px] uppercase tracking-[0.2em] text-[var(--ink-soft)] font-bold">{t("welcome")}</div>
              <div className="font-display text-2xl font-bold" data-testid="header-user-name">{user?.name}</div>
            </div>
            <div className="flex items-center gap-3">
              <NotificationBell />
            </div>
          </header>
          <div className="p-6 lg:p-8 flex-1">{children}</div>
        </main>
      </div>
    </div>
  );
}
