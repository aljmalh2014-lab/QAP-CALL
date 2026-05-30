import React from "react";
import { useAuth } from "../lib/AuthContext";
import { Button } from "../components/ui/button";
import { UserIcon } from "lucide-react";

export default function Profile() {
  const { user, t, lang, setLang } = useAuth();
  if (!user) return null;
  return (
    <div className="space-y-6" data-testid="profile-page">
      <h1 className="font-display text-3xl font-black">{t("profile")}</h1>
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="grid-cell p-6 col-span-1">
          <div className="w-20 h-20 bg-[var(--ink)] text-white grid place-items-center rounded-[4px] font-display text-3xl font-bold">
            {(user.name || "?").charAt(0)}
          </div>
          <div className="mt-4 font-display text-xl font-bold">{user.name}</div>
          <div className="text-sm text-[var(--ink-soft)]">{user.email}</div>
          <div className="mt-3 text-[11px] uppercase tracking-[0.2em] font-bold border border-[var(--line)] inline-block px-2 py-1 rounded-[3px]">{t(user.role)}</div>
        </div>
        <div className="grid-cell p-6 col-span-1 lg:col-span-2">
          <div className="text-[11px] uppercase tracking-[0.2em] text-[var(--ink-soft)] font-bold mb-3">{t("language")}</div>
          <div className="flex gap-2">
            <Button
              variant={lang === "ar" ? "default" : "outline"}
              data-testid="profile-lang-ar"
              className="rounded-[4px]"
              onClick={() => setLang("ar")}
            >{t("arabic")}</Button>
            <Button
              variant={lang === "en" ? "default" : "outline"}
              data-testid="profile-lang-en"
              className="rounded-[4px]"
              onClick={() => setLang("en")}
            >{t("english")}</Button>
          </div>
        </div>
      </div>
    </div>
  );
}
