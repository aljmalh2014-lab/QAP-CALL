import React, { useEffect, useState } from "react";
import api from "../lib/api";
import { useAuth } from "../lib/AuthContext";
import { KPI, StatusPill } from "../components/Badges";
import { useNavigate } from "react-router-dom";
import { AlertTriangle, FileText, Gavel, BookOpen, ArrowRight } from "lucide-react";

export default function QADashboard() {
  const { t } = useAuth();
  const [stats, setStats] = useState({});
  const [pending, setPending] = useState([]);
  const nav = useNavigate();

  useEffect(() => {
    (async () => {
      const [s, a] = await Promise.all([api.get("/stats"), api.get("/appeals")]);
      setStats(s.data);
      setPending(a.data.filter((x) => x.status === "pending").slice(0, 5));
    })();
  }, []);

  const cards = [
    { key: "pageEvaluations", icon: FileText, to: "/evaluations", hint: `${t("addEvaluation")} • ${t("issueMonthlyReport")} • ${t("logViolation")}` },
    { key: "pageViolations", icon: AlertTriangle, to: "/violations", hint: t("violations") },
    { key: "pageAppeals", icon: Gavel, to: "/appeals", hint: t("appeals") },
    { key: "knowledgeBase", icon: BookOpen, to: "/knowledge", hint: t("knowledgeBase") },
  ];

  return (
    <div className="space-y-6" data-testid="qa-dashboard">
      <h1 className="font-display text-3xl font-black">{t("dashboard")}</h1>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <KPI label={t("totalViolations")} value={stats.total_violations || 0} />
        <KPI label={t("evaluations")} value={stats.total_evaluations || 0} />
        <KPI label={t("appeals") + " " + t("pending")} value={stats.pending_appeals || 0} accent="perf-yellow" />
        <KPI label={t("agent")} value={stats.agents_count || 0} />
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        {cards.map((c) => (
          <button
            key={c.key}
            onClick={() => nav(c.to)}
            data-testid={`card-${c.key}`}
            className="text-start border border-[var(--line)] bg-white rounded-[4px] p-5 hover:border-[var(--ink)] transition-colors group"
          >
            <c.icon size={28} className="mb-3" />
            <div className="font-display text-lg font-bold">{t(c.key)}</div>
            <div className="text-xs text-[var(--ink-soft)] mt-1 line-clamp-2">{c.hint}</div>
            <ArrowRight size={16} className="mt-3 opacity-50 group-hover:opacity-100 transition-opacity" data-flip-rtl />
          </button>
        ))}
      </div>

      <div className="grid-cell">
        <div className="cell-header">{t("appeals")} • {t("pending")}</div>
        <div className="cell-body space-y-2">
          {pending.length === 0 && <div className="text-sm text-[var(--ink-soft)]">{t("noData")}</div>}
          {pending.map((a) => (
            <button key={a.id} onClick={() => nav("/appeals")} data-testid={`recent-${a.id}`} className="w-full flex items-center gap-3 border border-[var(--line)] rounded-[3px] p-2 hover:bg-[var(--bg)] text-start">
              <span className="dot bg-amber-500"></span>
              <div className="flex-1 text-sm truncate">{a.reason}</div>
              <StatusPill status={a.status} t={t} />
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
