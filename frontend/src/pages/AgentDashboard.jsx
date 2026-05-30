import React, { useEffect, useState } from "react";
import api from "../lib/api";
import { useAuth } from "../lib/AuthContext";
import { KPI } from "../components/Badges";
import { useNavigate } from "react-router-dom";
import { AlertTriangle, Gavel, BookOpen, ArrowRight } from "lucide-react";

export default function AgentDashboard() {
  const { t } = useAuth();
  const [stats, setStats] = useState({});
  const [recentVios, setRecentVios] = useState([]);
  const nav = useNavigate();

  useEffect(() => {
    (async () => {
      const [s, v] = await Promise.all([api.get("/stats"), api.get("/violations")]);
      setStats(s.data);
      setRecentVios(v.data.slice(0, 5));
    })();
  }, []);

  const cards = [
    { key: "pageViolations", icon: AlertTriangle, to: "/violations", hint: t("violations") },
    { key: "pageAppeals", icon: Gavel, to: "/appeals", hint: t("appeals") },
    { key: "knowledgeBase", icon: BookOpen, to: "/knowledge", hint: t("knowledgeBase") },
  ];

  return (
    <div className="space-y-6" data-testid="agent-dashboard">
      <h1 className="font-display text-3xl font-black">{t("dashboard")}</h1>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <KPI label={t("totalViolations")} value={stats.violations_count || 0} />
        <KPI label={t("under_review")} value={stats.under_review || 0} accent="perf-yellow" />
        <KPI label={t("openViolations")} value={stats.open_violations || 0} />
        <KPI label={t("acknowledged") + " / " + t("resolved")} value={`${stats.acknowledged || 0} / ${stats.resolved || 0}`} />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {cards.map((c) => (
          <button
            key={c.key}
            onClick={() => nav(c.to)}
            data-testid={`card-${c.key}`}
            className="text-start border border-[var(--line)] bg-white rounded-[4px] p-5 hover:border-[var(--ink)] transition-colors group"
          >
            <c.icon size={28} className="mb-3" />
            <div className="font-display text-lg font-bold">{t(c.key)}</div>
            <div className="text-xs text-[var(--ink-soft)] mt-1">{t("goToPage")} • {c.hint}</div>
            <ArrowRight size={16} className="mt-3 opacity-50 group-hover:opacity-100 transition-opacity" data-flip-rtl />
          </button>
        ))}
      </div>

      <div className="grid-cell">
        <div className="cell-header">{t("recentActivity")}</div>
        <div className="cell-body space-y-2">
          {recentVios.length === 0 && <div className="text-sm text-[var(--ink-soft)]">{t("noData")}</div>}
          {recentVios.map((v) => (
            <button
              key={v.id}
              onClick={() => nav("/violations")}
              data-testid={`recent-${v.id}`}
              className="w-full flex items-center gap-3 border border-[var(--line)] rounded-[3px] p-2 hover:bg-[var(--bg)] text-start"
            >
              <span className={`dot ${v.source === "qa" ? "bg-[var(--accent-qa)]" : "bg-[var(--accent-sup)]"}`}></span>
              <div className="flex-1 text-sm truncate">{v.description}</div>
              <span className="text-[10px] uppercase tracking-wider font-bold text-[var(--ink-soft)]">{t(v.status)}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
