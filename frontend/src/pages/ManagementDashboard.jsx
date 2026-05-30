import React, { useEffect, useState } from "react";
import api from "../lib/api";
import { useAuth } from "../lib/AuthContext";
import { KPI, PerformanceBadge, perfBg } from "../components/Badges";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "../components/ui/tabs";
import { Trophy, Eye } from "lucide-react";

export default function ManagementDashboard() {
  const { t } = useAuth();
  const [stats, setStats] = useState({});
  const [vios, setVios] = useState([]);
  const [evals, setEvals] = useState([]);
  useEffect(() => {
    (async () => {
      const [s, v, e] = await Promise.all([api.get("/stats"), api.get("/violations"), api.get("/evaluations")]);
      setStats(s.data); setVios(v.data); setEvals(e.data);
    })();
  }, []);

  return (
    <div className="space-y-6" data-testid="mgmt-dashboard">
      <div className="flex items-center justify-between">
        <h1 className="font-display text-3xl font-black">{t("dashboard")}</h1>
        <span className="inline-flex items-center gap-2 text-xs uppercase tracking-wider font-bold text-[var(--ink-soft)] border border-[var(--line)] px-3 py-1 rounded-[3px]">
          <Eye size={14} /> {t("readonly")}
        </span>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <KPI label={t("usersTotal")} value={stats.agents_count || 0} />
        <KPI label={t("totalViolations")} value={stats.total_violations || 0} />
        <KPI label={t("evaluations")} value={stats.total_evaluations || 0} />
        <KPI label={t("rankByErrors")} value={(stats.ranking || []).length} />
      </div>

      <Tabs defaultValue="ranking" className="grid-cell">
        <TabsList className="rounded-none border-b border-[var(--line)] bg-[#FAFAFA] w-full justify-start p-0 h-auto">
          <TabsTrigger value="ranking" data-testid="tab-ranking" className="rounded-none px-5 py-3 data-[state=active]:bg-white data-[state=active]:border-b-2 data-[state=active]:border-[var(--ink)]">{t("rankByErrors")}</TabsTrigger>
          <TabsTrigger value="violations" className="rounded-none px-5 py-3 data-[state=active]:bg-white data-[state=active]:border-b-2 data-[state=active]:border-[var(--ink)]">{t("violations")}</TabsTrigger>
        </TabsList>
        <TabsContent value="ranking" className="p-5">
          <table className="w-full text-sm">
            <thead className="bg-[#FAFAFA] text-[11px] uppercase tracking-wider text-[var(--ink-soft)]">
              <tr><th className="text-start p-3">#</th><th className="text-start p-3">{t("employee")}</th><th className="text-start p-3">{t("errors")}</th><th className="text-start p-3">{t("avgScore")}</th><th className="text-start p-3">{t("evaluations")}</th></tr>
            </thead>
            <tbody>
              {(stats.ranking || []).map((r, i) => (
                <tr key={r.id} className="border-t border-[var(--line)]" data-testid={`rank-${r.id}`}>
                  <td className="p-3 font-mono-tab font-bold">{i === 0 && r.violations > 0 ? <Trophy size={16} className="inline text-amber-500" /> : i + 1}</td>
                  <td className="p-3 font-semibold">{r.name}</td>
                  <td className="p-3"><span className={`${r.violations > 0 ? "bg-perf-red" : "bg-perf-green"} px-2 py-1 rounded-[3px] font-bold text-xs`}>{r.violations}</span></td>
                  <td className="p-3"><PerformanceBadge score={r.avg_score || 0} /></td>
                  <td className="p-3">{r.evaluations}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TabsContent>
        <TabsContent value="violations" className="p-5">
          <table className="w-full text-sm">
            <thead className="bg-[#FAFAFA] text-[11px] uppercase tracking-wider text-[var(--ink-soft)]">
              <tr><th className="text-start p-3">{t("employee")}</th><th className="text-start p-3">{t("source")}</th><th className="text-start p-3">{t("description")}</th><th className="text-start p-3">{t("status")}</th></tr>
            </thead>
            <tbody>
              {vios.map((v) => (
                <tr key={v.id} className="border-t border-[var(--line)]">
                  <td className="p-3">{v.agent_name}</td>
                  <td className="p-3 text-xs font-bold" style={{ color: v.source === "qa" ? "var(--accent-qa)" : "var(--accent-sup)" }}>{v.source === "qa" ? t("qaViolation") : t("supervisorViolation")}</td>
                  <td className="p-3 max-w-sm truncate">{v.description}</td>
                  <td className="p-3 text-xs">{t(v.status)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TabsContent>
      </Tabs>
    </div>
  );
}
