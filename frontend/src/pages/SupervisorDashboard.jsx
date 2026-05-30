import React, { useEffect, useState } from "react";
import api from "../lib/api";
import { useAuth } from "../lib/AuthContext";
import { KPI, StatusPill } from "../components/Badges";
import { useNavigate } from "react-router-dom";
import { AlertTriangle, FileText, Gavel, Users, ArrowRight, ShieldCheck } from "lucide-react";

export default function SupervisorDashboard() {
  const { t } = useAuth();
  const [stats, setStats] = useState({});
  const [needsReview, setNeedsReview] = useState([]);
  const nav = useNavigate();

  useEffect(() => {
    (async () => {
      const [s, v] = await Promise.all([api.get("/stats"), api.get("/violations")]);
      setStats(s.data);
      setNeedsReview(v.data.filter((x) => x.status === "under_review").slice(0, 5));
    })();
  }, []);

  const cards = [
    { key: "pageTeam", icon: Users, to: "/team", hint: t("teamPerformanceTrack") },
    { key: "pageViolations", icon: AlertTriangle, to: "/violations", hint: t("violations") },
    { key: "pageEvaluations", icon: FileText, to: "/evaluations", hint: t("evaluations") },
    { key: "pageAppeals", icon: Gavel, to: "/appeals", hint: t("appeals") },
  ];

  return (
    <div className="space-y-6" data-testid="supervisor-dashboard">
      <h1 className="font-display text-3xl font-black">{t("dashboard")}</h1>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <KPI label={t("teamSize")} value={stats.team_size || 0} />
        <KPI label={t("teamViolations")} value={stats.team_violations || 0} />
        <KPI label={t("escalatedAppeals")} value={stats.team_appeals || 0} accent="perf-yellow" />
        <KPI label={t("supervisorViolation")} value={stats.supervisor_violations || 0} />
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
            <div className="text-xs text-[var(--ink-soft)] mt-1">{c.hint}</div>
            <ArrowRight size={16} className="mt-3 opacity-50 group-hover:opacity-100 transition-opacity" data-flip-rtl />
          </button>
        ))}
      </div>

      <div className="grid-cell">
        <div className="cell-header flex items-center gap-2"><ShieldCheck size={14} />{t("awaitYourReview")}</div>
        <div className="cell-body space-y-2">
          {needsReview.length === 0 && <div className="text-sm text-[var(--ink-soft)]">{t("noData")}</div>}
          {needsReview.map((v) => (
            <button key={v.id} onClick={() => nav("/violations")} data-testid={`needs-review-${v.id}`} className="w-full flex items-center gap-3 border border-amber-300 bg-amber-50 rounded-[3px] p-2 hover:bg-amber-100 text-start">
              <span className="dot bg-amber-500"></span>
              <div className="flex-1">
                <div className="text-sm font-semibold">{v.agent_name}</div>
                <div className="text-xs text-[var(--ink-soft)] truncate">{v.description}</div>
              </div>
              <StatusPill status={v.status} t={t} />
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
