import React, { useEffect, useState } from "react";
import api, { formatErr } from "../lib/api";
import { useAuth } from "../lib/AuthContext";
import { KPI, PerformanceBadge, SourceBadge, StatusPill, perfBg } from "../components/Badges";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Textarea } from "../components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter } from "../components/ui/dialog";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "../components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../components/ui/select";
import { Label } from "../components/ui/label";
import { Plus, FileAudio, FileBarChart } from "lucide-react";
import { toast } from "sonner";

const CRITERIA = ["welcome", "tone", "accuracy", "procedures", "closing"];
const defaultCrit = () => ({ score: 80, weight: 20, notes: "" });

const cScore = (c) => (typeof c === "number" ? c : c?.score ?? 0);

export default function QADashboard() {
  const { t } = useAuth();
  const [stats, setStats] = useState({});
  const [vios, setVios] = useState([]);
  const [evals, setEvals] = useState([]);
  const [appeals, setAppeals] = useState([]);
  const [users, setUsers] = useState([]);
  const [openViolation, setOpenViolation] = useState(false);
  const [openEval, setOpenEval] = useState(false);
  const [openReport, setOpenReport] = useState(false);
  const [reportMonth, setReportMonth] = useState("");
  const [decideOpen, setDecideOpen] = useState(null);
  const [decision, setDecision] = useState("accepted");
  const [decResp, setDecResp] = useState("");

  const [vForm, setVForm] = useState({ agent_id: "", call_status: "failed", call_date: "", description: "", severity: "medium", file: null });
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

  const load = async () => {
    const [s, v, e, a, u] = await Promise.all([
      api.get("/stats"), api.get("/violations"), api.get("/evaluations"),
      api.get("/appeals"), api.get("/users"),
    ]);
    setStats(s.data); setVios(v.data); setEvals(e.data); setAppeals(a.data); setUsers(u.data);
  };
  useEffect(() => { load(); }, []);

  const agents = users.filter((u) => u.role === "agent");

  const submitViolation = async () => {
    if (!vForm.file) { toast.error(t("uploadRecording")); return; }
    const fd = new FormData();
    fd.append("agent_id", vForm.agent_id);
    fd.append("call_status", vForm.call_status);
    fd.append("call_date", vForm.call_date);
    fd.append("description", vForm.description);
    fd.append("severity", vForm.severity);
    fd.append("recording", vForm.file);
    try {
      await api.post("/violations", fd, { headers: { "Content-Type": "multipart/form-data" } });
      toast.success(t("submit"));
      setOpenViolation(false);
      setVForm({ agent_id: "", call_status: "failed", call_date: "", description: "", severity: "medium", file: null });
      load();
    } catch (e) { toast.error(formatErr(e)); }
  };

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
      setOpenReport(false);
    } catch (e) { toast.error(formatErr(e)); }
  };

  const decideAppeal = async () => {
    try {
      await api.post(`/appeals/${decideOpen.id}/decide`, { decision, response: decResp });
      toast.success(t("submit"));
      setDecideOpen(null); setDecResp("");
      load();
    } catch (e) { toast.error(formatErr(e)); }
  };

  const setCrit = (k, field, value) => setEForm({ ...eForm, [k]: { ...eForm[k], [field]: value } });

  return (
    <div className="space-y-6" data-testid="qa-dashboard">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <h1 className="font-display text-3xl font-black">{t("dashboard")}</h1>
        <div className="flex gap-2 flex-wrap">
          <Dialog open={openViolation} onOpenChange={setOpenViolation}>
            <DialogTrigger asChild>
              <Button className="rounded-[4px] bg-[var(--accent-qa)] text-white" data-testid="btn-log-violation"><Plus size={14} className="me-1" />{t("logViolation")}</Button>
            </DialogTrigger>
            <DialogContent className="max-w-xl rounded-[4px]">
              <DialogHeader><DialogTitle className="font-display">{t("logViolation")}</DialogTitle></DialogHeader>
              <div className="space-y-3">
                <div>
                  <Label className="text-xs font-bold uppercase tracking-wider">{t("selectAgent")}</Label>
                  <Select value={vForm.agent_id} onValueChange={(v) => setVForm({ ...vForm, agent_id: v })}>
                    <SelectTrigger className="rounded-[4px]" data-testid="vio-agent"><SelectValue /></SelectTrigger>
                    <SelectContent>{agents.map((a) => <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <Label className="text-xs font-bold uppercase tracking-wider">{t("callStatus")}</Label>
                    <Select value={vForm.call_status} onValueChange={(v) => setVForm({ ...vForm, call_status: v })}>
                      <SelectTrigger className="rounded-[4px]" data-testid="vio-status"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="failed">{t("failed")}</SelectItem>
                        <SelectItem value="needs_improvement">{t("needs_improvement")}</SelectItem>
                        <SelectItem value="successful">{t("successful")}</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <Label className="text-xs font-bold uppercase tracking-wider">{t("callDate")}</Label>
                    <Input type="date" value={vForm.call_date} onChange={(e) => setVForm({ ...vForm, call_date: e.target.value })} className="rounded-[4px]" data-testid="vio-date" />
                  </div>
                </div>
                <div>
                  <Label className="text-xs font-bold uppercase tracking-wider">{t("description")}</Label>
                  <Textarea value={vForm.description} onChange={(e) => setVForm({ ...vForm, description: e.target.value })} className="rounded-[4px]" data-testid="vio-desc" />
                </div>
                <div>
                  <Label className="text-xs font-bold uppercase tracking-wider flex items-center gap-2"><FileAudio size={14} />{t("uploadRecording")}</Label>
                  <Input type="file" accept="audio/*" onChange={(e) => setVForm({ ...vForm, file: e.target.files?.[0] })} className="rounded-[4px]" data-testid="vio-file" />
                </div>
              </div>
              <DialogFooter>
                <Button onClick={submitViolation} className="rounded-[4px] bg-[var(--ink)] text-white" data-testid="btn-submit-violation">{t("submit")}</Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>

          <Dialog open={openEval} onOpenChange={setOpenEval}>
            <DialogTrigger asChild>
              <Button variant="outline" className="rounded-[4px]" data-testid="btn-add-evaluation"><Plus size={14} className="me-1" />{t("addEvaluation")}</Button>
            </DialogTrigger>
            <DialogContent className="max-w-2xl rounded-[4px]">
              <DialogHeader>
                <DialogTitle className="font-display">{t("addEvaluation")}</DialogTitle>
              </DialogHeader>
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
                      <tr>
                        <th className="text-start p-2">{t("criterion")}</th>
                        <th className="text-start p-2 w-24">{t("score")}</th>
                        <th className="text-start p-2 w-24">{t("weight")} %</th>
                        <th className="text-start p-2">{t("notes")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {CRITERIA.map((k) => (
                        <tr key={k} className="border-t border-[var(--line)]">
                          <td className="p-2 font-semibold">{t(k === "welcome" ? "welcome_criterion" : k)}</td>
                          <td className="p-2"><Input type="number" min="0" max="100" value={eForm[k].score} onChange={(e) => setCrit(k, "score", Number(e.target.value))} className="rounded-[4px] h-9" data-testid={`eval-${k}-score`} /></td>
                          <td className="p-2"><Input type="number" min="0" max="100" value={eForm[k].weight} onChange={(e) => setCrit(k, "weight", Number(e.target.value))} className="rounded-[4px] h-9" data-testid={`eval-${k}-weight`} /></td>
                          <td className="p-2"><Input value={eForm[k].notes} onChange={(e) => setCrit(k, "notes", e.target.value)} className="rounded-[4px] h-9" placeholder={t("notes")} data-testid={`eval-${k}-notes`} /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div>
                  <Label className="text-xs font-bold uppercase tracking-wider">{t("notes")}</Label>
                  <Textarea value={eForm.notes} onChange={(e) => setEForm({ ...eForm, notes: e.target.value })} className="rounded-[4px]" />
                </div>
              </div>
              <DialogFooter>
                <Button onClick={submitEvaluation} disabled={totalWeight !== 100} className="rounded-[4px] bg-[var(--ink)] text-white" data-testid="btn-submit-evaluation">{t("submit")}</Button>
              </DialogFooter>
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
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <KPI label={t("totalViolations")} value={stats.total_violations || 0} />
        <KPI label={t("evaluations")} value={stats.total_evaluations || 0} />
        <KPI label={t("appeals") + " " + t("pending")} value={stats.pending_appeals || 0} accent="perf-yellow" />
        <KPI label={t("agent")} value={stats.agents_count || 0} />
      </div>

      <Tabs defaultValue="violations" className="grid-cell">
        <TabsList className="rounded-none border-b border-[var(--line)] bg-[#FAFAFA] w-full justify-start p-0 h-auto">
          <TabsTrigger value="violations" className="rounded-none px-5 py-3 data-[state=active]:bg-white data-[state=active]:border-b-2 data-[state=active]:border-[var(--ink)]">{t("violations")}</TabsTrigger>
          <TabsTrigger value="evaluations" className="rounded-none px-5 py-3 data-[state=active]:bg-white data-[state=active]:border-b-2 data-[state=active]:border-[var(--ink)]">{t("evaluations")}</TabsTrigger>
          <TabsTrigger value="appeals" data-testid="tab-qa-appeals" className="rounded-none px-5 py-3 data-[state=active]:bg-white data-[state=active]:border-b-2 data-[state=active]:border-[var(--ink)]">{t("appeals")}</TabsTrigger>
        </TabsList>

        <TabsContent value="violations" className="p-5">
          <table className="w-full text-sm">
            <thead className="bg-[#FAFAFA] text-[11px] uppercase tracking-wider text-[var(--ink-soft)]">
              <tr>
                <th className="text-start p-3">{t("employee")}</th>
                <th className="text-start p-3">{t("source")}</th>
                <th className="text-start p-3">{t("callStatus")}</th>
                <th className="text-start p-3">{t("description")}</th>
                <th className="text-start p-3">{t("status")}</th>
                <th className="text-start p-3">{t("createdAt")}</th>
              </tr>
            </thead>
            <tbody>
              {vios.map((v) => (
                <tr key={v.id} className="border-t border-[var(--line)]">
                  <td className="p-3">{v.agent_name}</td>
                  <td className="p-3"><SourceBadge source={v.source} labelQA={t("qaViolation")} labelSup={t("supervisorViolation")} /></td>
                  <td className="p-3">{t(v.call_status)}</td>
                  <td className="p-3 max-w-sm truncate">{v.description}</td>
                  <td className="p-3"><StatusPill status={v.status} t={t} /></td>
                  <td className="p-3 text-xs text-[var(--ink-soft)]">{(v.created_at || "").slice(0, 10)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TabsContent>

        <TabsContent value="evaluations" className="p-5">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {evals.map((e) => (
              <div key={e.id} className="border border-[var(--line)] rounded-[4px] p-4">
                <div className="flex items-center justify-between mb-2">
                  <div>
                    <div className="font-bold">{e.agent_name}</div>
                    <div className="text-xs text-[var(--ink-soft)]">{e.month}</div>
                  </div>
                  <PerformanceBadge score={e.total} />
                </div>
                <div className="grid grid-cols-5 gap-1 text-xs">
                  {CRITERIA.map((k) => {
                    const s = cScore(e.criteria?.[k]);
                    return <div key={k} className={`${perfBg(s)} text-center font-bold py-1 rounded-[3px]`}>{s}</div>;
                  })}
                </div>
              </div>
            ))}
          </div>
        </TabsContent>

        <TabsContent value="appeals" className="p-5">
          <table className="w-full text-sm">
            <thead className="bg-[#FAFAFA] text-[11px] uppercase tracking-wider text-[var(--ink-soft)]">
              <tr>
                <th className="text-start p-3">{t("reason")}</th>
                <th className="text-start p-3">{t("status")}</th>
                <th className="text-start p-3">{t("createdAt")}</th>
                <th className="text-end p-3">{t("actions")}</th>
              </tr>
            </thead>
            <tbody>
              {appeals.map((a) => (
                <tr key={a.id} className="border-t border-[var(--line)]" data-testid={`appeal-${a.id}`}>
                  <td className="p-3 max-w-md truncate">{a.reason}</td>
                  <td className="p-3"><StatusPill status={a.status} t={t} /></td>
                  <td className="p-3 text-xs text-[var(--ink-soft)]">{(a.created_at || "").slice(0, 10)}</td>
                  <td className="p-3 text-end">
                    {a.status === "pending" && (
                      <Button size="sm" className="rounded-[4px] bg-[var(--ink)] text-white" onClick={() => { setDecideOpen(a); setDecision("accepted"); setDecResp(""); }} data-testid={`btn-decide-${a.id}`}>{t("decide")}</Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TabsContent>
      </Tabs>

      <Dialog open={!!decideOpen} onOpenChange={(o) => !o && setDecideOpen(null)}>
        <DialogContent className="rounded-[4px]">
          <DialogHeader><DialogTitle className="font-display">{t("decide")}</DialogTitle></DialogHeader>
          {decideOpen && (
            <div className="space-y-3">
              <div className="text-sm border-s-2 border-[var(--line)] ps-3">{decideOpen.reason}</div>
              <div>
                <Label className="text-xs font-bold uppercase tracking-wider">{t("decide")}</Label>
                <Select value={decision} onValueChange={setDecision}>
                  <SelectTrigger className="rounded-[4px]"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="accepted">{t("accepted")}</SelectItem>
                    <SelectItem value="rejected">{t("rejected")}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label className="text-xs font-bold uppercase tracking-wider">{t("response")}</Label>
                <Textarea value={decResp} onChange={(e) => setDecResp(e.target.value)} className="rounded-[4px]" data-testid="appeal-decision-response" />
              </div>
            </div>
          )}
          <DialogFooter>
            <Button onClick={decideAppeal} className="rounded-[4px] bg-[var(--ink)] text-white" data-testid="btn-submit-decision">{t("submit")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
