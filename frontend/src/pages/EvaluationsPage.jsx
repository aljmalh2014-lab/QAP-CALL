import React, { useEffect, useState } from "react";
import api, { formatErr } from "../lib/api";
import { useAuth } from "../lib/AuthContext";
import { PerformanceBadge, perfBg } from "../components/Badges";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Textarea } from "../components/ui/textarea";
import { Label } from "../components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter } from "../components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../components/ui/select";
import { toast } from "sonner";
import { FileText, Plus, FileBarChart } from "lucide-react";

const CRITERIA = ["welcome", "tone", "accuracy", "procedures", "closing"];
const cScore = (c) => (typeof c === "number" ? c : c?.score ?? 0);
const cWeight = (c) => (typeof c === "number" ? 20 : c?.weight ?? 0);
const cNotes = (c) => (typeof c === "number" ? "" : c?.notes ?? "");

export default function EvaluationsPage() {
  const { t, user } = useAuth();
  const [evals, setEvals] = useState([]);
  const [users, setUsers] = useState([]);
  const [openEval, setOpenEval] = useState(false);
  const [openReport, setOpenReport] = useState(false);
  const [reportMonth, setReportMonth] = useState("");
  const [reports, setReports] = useState([]);

  const [eForm, setEForm] = useState({
    agent_id: "", month: "",
    welcome: { score: 85, weight: 15, notes: "" },
    tone: { score: 85, weight: 20, notes: "" },
    accuracy: { score: 85, weight: 30, notes: "" },
    procedures: { score: 85, weight: 20, notes: "" },
    closing: { score: 85, weight: 15, notes: "" },
    notes: "",
  });

  const totalWeight = CRITERIA.reduce((s, k) => s + Number(eForm[k]?.weight || 0), 0);
  const isQA = user?.role === "qa";

  const load = async () => {
    const [e, u, r] = await Promise.all([
      api.get("/evaluations").catch(() => ({ data: [] })),
      api.get("/users").catch(() => ({ data: [] })),
      api.get("/reports/monthly").catch(() => ({ data: [] })),
    ]);
    setEvals(e.data); setUsers(u.data); setReports(r.data);
  };
  useEffect(() => { load(); }, []);

  const agents = users.filter((u) => u.role === "agent");

  const submitEvaluation = async () => {
    if (totalWeight !== 100) { toast.error(t("weightsMustBe100")); return; }
    try {
      await api.post("/evaluations", eForm);
      toast.success(t("submit"));
      setOpenEval(false);
      load();
    } catch (e) { toast.error(formatErr(e)); }
  };

  const issueReport = async () => {
    if (!reportMonth) { toast.error(t("month")); return; }
    const fd = new FormData();
    fd.append("month", reportMonth);
    try {
      await api.post("/reports/monthly", fd);
      toast.success(t("reportIssued"));
      setOpenReport(false); setReportMonth("");
      load();
    } catch (e) { toast.error(formatErr(e)); }
  };

  const setCrit = (k, field, value) => setEForm({ ...eForm, [k]: { ...eForm[k], [field]: value } });

  return (
    <div className="space-y-6" data-testid="evaluations-page">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <h1 className="font-display text-3xl font-black flex items-center gap-2"><FileText size={28} />{t("evaluations")}</h1>
        {isQA && (
          <div className="flex gap-2 flex-wrap">
            <Dialog open={openEval} onOpenChange={setOpenEval}>
              <DialogTrigger asChild>
                <Button className="rounded-[4px] bg-[var(--ink)] text-white" data-testid="btn-add-evaluation"><Plus size={14} className="me-1" />{t("addEvaluation")}</Button>
              </DialogTrigger>
              <DialogContent className="max-w-2xl rounded-[4px]">
                <DialogHeader><DialogTitle className="font-display">{t("addEvaluation")}</DialogTitle></DialogHeader>
                <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <Label className="text-xs font-bold uppercase tracking-wider">{t("selectAgent")}</Label>
                      <Select value={eForm.agent_id} onValueChange={(v) => setEForm({ ...eForm, agent_id: v })}>
                        <SelectTrigger className="rounded-[4px]" data-testid="eval-agent"><SelectValue /></SelectTrigger>
                        <SelectContent>{agents.map((a) => <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>)}</SelectContent>
                      </Select>
                    </div>
                    <div>
                      <Label className="text-xs font-bold uppercase tracking-wider">{t("month")}</Label>
                      <Input type="month" value={eForm.month} onChange={(e) => setEForm({ ...eForm, month: e.target.value })} className="rounded-[4px]" data-testid="eval-month" />
                    </div>
                  </div>
                  <div className="border border-[var(--line)] rounded-[4px] overflow-hidden">
                    <div className="bg-[#FAFAFA] px-3 py-2 text-[11px] uppercase tracking-wider font-bold text-[var(--ink-soft)] flex justify-between">
                      <span>{t("evaluationCriteria")}</span>
                      <span className={`tabular-nums ${totalWeight === 100 ? "text-[var(--perf-green)]" : "text-[var(--accent-qa)]"}`}>{t("totalWeight")}: {totalWeight}%</span>
                    </div>
                    <table className="w-full text-sm">
                      <thead className="text-[10px] uppercase tracking-wider text-[var(--ink-soft)] bg-white">
                        <tr><th className="text-start p-2">{t("criterion")}</th><th className="text-start p-2 w-24">{t("score")}</th><th className="text-start p-2 w-24">{t("weight")} %</th><th className="text-start p-2">{t("notes")}</th></tr>
                      </thead>
                      <tbody>
                        {CRITERIA.map((k) => (
                          <tr key={k} className="border-t border-[var(--line)]">
                            <td className="p-2 font-semibold">{t(k === "welcome" ? "welcome_criterion" : k)}</td>
                            <td className="p-2"><Input type="number" min="0" max="100" value={eForm[k].score} onChange={(e) => setCrit(k, "score", Number(e.target.value))} className="rounded-[4px] h-9" data-testid={`eval-${k}-score`} /></td>
                            <td className="p-2"><Input type="number" min="0" max="100" value={eForm[k].weight} onChange={(e) => setCrit(k, "weight", Number(e.target.value))} className="rounded-[4px] h-9" data-testid={`eval-${k}-weight`} /></td>
                            <td className="p-2"><Input value={eForm[k].notes} onChange={(e) => setCrit(k, "notes", e.target.value)} className="rounded-[4px] h-9" data-testid={`eval-${k}-notes`} /></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <Label className="text-xs font-bold uppercase tracking-wider">{t("notes")}</Label>
                  <Textarea value={eForm.notes} onChange={(e) => setEForm({ ...eForm, notes: e.target.value })} className="rounded-[4px]" />
                </div>
                <DialogFooter><Button onClick={submitEvaluation} disabled={totalWeight !== 100} className="rounded-[4px] bg-[var(--ink)] text-white" data-testid="btn-submit-evaluation">{t("submit")}</Button></DialogFooter>
              </DialogContent>
            </Dialog>

            <Dialog open={openReport} onOpenChange={setOpenReport}>
              <DialogTrigger asChild>
                <Button variant="outline" className="rounded-[4px]" data-testid="btn-monthly-report"><FileBarChart size={14} className="me-1" />{t("issueMonthlyReport")}</Button>
              </DialogTrigger>
              <DialogContent className="rounded-[4px]">
                <DialogHeader><DialogTitle className="font-display">{t("issueMonthlyReport")}</DialogTitle></DialogHeader>
                <div className="space-y-3">
                  <Label className="text-xs font-bold uppercase tracking-wider">{t("month")}</Label>
                  <Input type="month" value={reportMonth} onChange={(e) => setReportMonth(e.target.value)} className="rounded-[4px]" data-testid="report-month" />
                  <div className="text-xs text-[var(--ink-soft)]">{t("reportInfo")}</div>
                </div>
                <DialogFooter><Button onClick={issueReport} className="rounded-[4px] bg-[var(--ink)] text-white" data-testid="btn-submit-report">{t("submit")}</Button></DialogFooter>
              </DialogContent>
            </Dialog>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {evals.length === 0 && <div className="text-[var(--ink-soft)]">{t("noData")}</div>}
        {evals.map((e) => (
          <div key={e.id} className="border border-[var(--line)] bg-white rounded-[4px] p-4" data-testid={`eval-${e.id}`}>
            <div className="flex items-center justify-between mb-3">
              <div>
                <div className="font-bold">{e.agent_name}</div>
                <div className="text-xs text-[var(--ink-soft)]">{e.month} • {t("qa")}: {e.qa_name}</div>
              </div>
              <PerformanceBadge score={e.total} />
            </div>
            <div className="space-y-2">
              {CRITERIA.map((k) => {
                const c = e.criteria?.[k] || 0;
                const s = cScore(c), w = cWeight(c), n = cNotes(c);
                return (
                  <div key={k} className="flex items-center gap-3 text-xs border-b border-[var(--line)] pb-2">
                    <div className="w-24 font-semibold">{t(k === "welcome" ? "welcome_criterion" : k)}</div>
                    <div className={`${perfBg(s)} px-2 py-1 font-bold rounded-[3px] min-w-12 text-center tabular-nums`}>{s}</div>
                    <div className="text-[10px] text-[var(--ink-soft)] tabular-nums">×{w}%</div>
                    {n && <div className="flex-1 text-[var(--ink-soft)] truncate">{n}</div>}
                  </div>
                );
              })}
            </div>
            {e.notes && <div className="text-xs text-[var(--ink-soft)] mt-3 pt-3 border-t border-[var(--line)]">{e.notes}</div>}
          </div>
        ))}
      </div>

      {reports.length > 0 && (
        <div className="grid-cell">
          <div className="cell-header">{t("issueMonthlyReport")}</div>
          <div className="cell-body space-y-3">
            {reports.map((r) => (
              <div key={r.id} className="border border-[var(--line)] rounded-[4px] p-3" data-testid={`report-${r.id}`}>
                <div className="flex justify-between items-center mb-2">
                  <div className="font-bold">{r.month}</div>
                  <div className="text-xs text-[var(--ink-soft)]">{t("by")} {r.issued_by_name}</div>
                </div>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-xs">
                  {r.items.map((it) => (
                    <div key={it.agent_id} className="border border-[var(--line)] p-2 rounded-[3px]">
                      <div className="font-semibold">{it.agent_name}</div>
                      <div className="flex items-center justify-between mt-1">
                        <span className="text-[var(--ink-soft)]">{t("avgScore")}</span>
                        <PerformanceBadge score={it.avg_score || 0} />
                      </div>
                      <div className="flex items-center justify-between mt-1">
                        <span className="text-[var(--ink-soft)]">{t("violations")}</span>
                        <span className={`${(it.violations || 0) > 0 ? "text-[var(--accent-qa)]" : "text-[var(--perf-green)]"} font-bold`}>{it.violations}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
