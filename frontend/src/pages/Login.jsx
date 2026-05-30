import React, { useState } from "react";
import { useAuth } from "../lib/AuthContext";
import { useNavigate } from "react-router-dom";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Label } from "../components/ui/label";
import { formatErr } from "../lib/api";
import { ShieldCheck, Languages } from "lucide-react";

export default function Login() {
  const { login, t, lang, setLang } = useAuth();
  const nav = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  const onSubmit = async (e) => {
    e.preventDefault();
    setErr(""); setBusy(true);
    try {
      await login(email, password);
      nav("/");
    } catch (ex) {
      setErr(formatErr(ex) || t("invalidCredentials"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen grid grid-cols-1 lg:grid-cols-[1fr_520px] bg-white">
      {/* Visual side */}
      <div className="hidden lg:block relative bg-[var(--ink)] text-white overflow-hidden">
        <div className="absolute inset-0 opacity-30"
          style={{
            backgroundImage: "linear-gradient(rgba(255,255,255,0.08) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.08) 1px, transparent 1px)",
            backgroundSize: "32px 32px",
          }} />
        <div className="relative h-full flex flex-col justify-between p-12">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-white text-[var(--ink)] grid place-items-center rounded-[4px]">
              <ShieldCheck size={20} />
            </div>
            <div className="font-display text-xl font-bold">{t("appName")}</div>
          </div>
          <div>
            <div className="text-[11px] uppercase tracking-[0.3em] text-zinc-400 font-bold mb-4">Quality • Assurance • Structure</div>
            <h1 className="font-display text-4xl lg:text-5xl font-black leading-tight">{t("appTagline")}</h1>
            <div className="mt-8 grid grid-cols-3 gap-4">
              {[
                { k: "agent", c: "bg-zinc-700" },
                { k: "qa", c: "bg-red-700" },
                { k: "supervisor", c: "bg-blue-700" },
                { k: "management", c: "bg-emerald-700" },
                { k: "it", c: "bg-amber-700" },
              ].map((r) => (
                <div key={r.k} className={`${r.c} px-3 py-2 text-xs font-bold rounded-[3px]`}>{t(r.k)}</div>
              ))}
            </div>
          </div>
          <div className="text-[11px] uppercase tracking-[0.2em] text-zinc-500">© QA Portal • Internal Use</div>
        </div>
      </div>

      {/* Form side */}
      <div className="flex items-center justify-center p-8">
        <div className="w-full max-w-sm">
          <div className="flex items-center justify-between mb-8">
            <div>
              <div className="text-[11px] uppercase tracking-[0.2em] text-[var(--ink-soft)] font-bold">{t("welcomeBack")}</div>
              <h2 className="font-display text-3xl font-bold mt-1">{t("login")}</h2>
              <div className="text-sm text-[var(--ink-soft)] mt-1">{t("loginToContinue")}</div>
            </div>
            <button
              onClick={() => setLang(lang === "ar" ? "en" : "ar")}
              data-testid="login-lang-toggle"
              className="p-2 border border-[var(--line)] rounded-[4px] hover:bg-[var(--bg)]"
              title={lang === "ar" ? "English" : "العربية"}
            >
              <Languages size={16} />
            </button>
          </div>

          <form onSubmit={onSubmit} className="space-y-4">
            <div>
              <Label htmlFor="email" className="text-xs uppercase tracking-wider font-bold">{t("email")}</Label>
              <Input
                id="email" type="email" value={email}
                onChange={(e) => setEmail(e.target.value)} required
                data-testid="login-email"
                className="mt-1 rounded-[4px] border-[var(--line-strong)] h-11"
                placeholder="name@company.com"
              />
            </div>
            <div>
              <Label htmlFor="password" className="text-xs uppercase tracking-wider font-bold">{t("password")}</Label>
              <Input
                id="password" type="password" value={password}
                onChange={(e) => setPassword(e.target.value)} required
                data-testid="login-password"
                className="mt-1 rounded-[4px] border-[var(--line-strong)] h-11"
                placeholder="••••••••"
              />
            </div>
            {err && (
              <div data-testid="login-error" className="text-sm text-[var(--accent-qa)] border-s-2 border-[var(--accent-qa)] ps-3 py-1">
                {err}
              </div>
            )}
            <Button
              type="submit" disabled={busy}
              data-testid="login-submit"
              className="w-full h-11 rounded-[4px] bg-[var(--ink)] text-white hover:bg-zinc-800"
            >
              {busy ? t("submitting") : t("signIn")}
            </Button>
          </form>

          <div className="mt-8 border-t border-[var(--line)] pt-6">
            <div className="text-[11px] uppercase tracking-[0.2em] text-[var(--ink-soft)] font-bold mb-3">Demo Accounts</div>
            <div className="grid grid-cols-2 gap-2 text-xs">
              {[
                ["agent1@company.com", "agent"],
                ["qa1@company.com", "qa"],
                ["supervisor1@company.com", "supervisor"],
                ["manager@company.com", "management"],
                ["it.admin@company.com", "it"],
              ].map(([e, r]) => (
                <button
                  key={e} type="button"
                  data-testid={`demo-${r}`}
                  onClick={() => { setEmail(e); setPassword(r === "it" ? "ITAdmin@123" : "Pass@1234"); }}
                  className="text-start border border-[var(--line)] rounded-[3px] px-2 py-1 hover:bg-[var(--bg)]"
                >
                  <div className="font-bold uppercase text-[10px]">{t(r)}</div>
                  <div className="text-[var(--ink-soft)] truncate">{e}</div>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
