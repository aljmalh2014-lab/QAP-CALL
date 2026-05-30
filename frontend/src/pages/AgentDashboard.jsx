import React, { useEffect, useState, useMemo } from "react";
import api, { formatErr } from "../lib/api";
import { useAuth } from "../lib/AuthContext";
import { KPI, PerformanceBadge, SourceBadge, StatusPill, perfBg } from "../components/Badges";
import { Button } from "../components/ui/button";
import { Textarea } from "../components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "../components/ui/dialog";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "../components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../components/ui/select";
import { toast } from "sonner";
import { Check, Megaphone, Clock } from "lucide-react";

const hoursLeft = (iso) => {
  const ms = new Date(iso).getTime() - Date.now();
  return Math.max(0, Math.floor(ms / 3600000));
};

// Read criterion compatibly: criterion can be {score,weight,notes} OR a plain number
const cScore = (c) => (typeof c === "number" ? c : c?.score ?? 0);
const cWeight = (c) => (typeof c === "number" ? 20 : c?.weight ?? 0);
const cNotes = (c) => (typeof c === "number" ? "" : c?.notes ?? "");

export default function AgentDashboard() {
  const { t, fetchNotifs } = useAuth();
  const [stats, setStats] = useState({});
  const [vios, setVios] = useState([]);
  const [evals, setEvals] = useState([]);
  const [filter, setFilter] = useState("all");
  const [selected, setSelected] = useState(null);
  const [appealText, setAppealText] = useState("");
  const [commentText, setCommentText] = useState("");

  const load = async () => {
    const [s, v, e] = await Promise.all([api.get("/stats"), api.get("/violations"), api.get("/evaluations")]);
    setStats(s.data); setVios(v.data); setEvals(e.data);
  };
  useEffect(() => { load(); }, []);

  const filtered = useMemo(() => {
    if (filter === "all") return vios;
    if (filter === "supervised") return vios.filter((v) => v.source === "supervisor");
    return vios.filter((v) => v.call_status === filter);
  }, [vios, filter]);

  const acknowledge = async (v) => {
    try { await api.post(`/violations/${v.id}/acknowledge`); toast.success(t("acknowledged")); load(); }
    catch (e) { toast.error(formatErr(e)); }
  };
  const openDetails = async (v) => {
    const { data } = await api.get(`/violations/${v.id}`);
    setSelected(data); setAppealText(""); setCommentText("");
  };
  const fileAppeal = async () => {
    try {
      await api.post(`/violations/${selected.id}/appeals`, { reason: appealText });
      toast.success(t("submit"));
      setSelected(null); load(); fetchNotifs();
    } catch (e) { toast.error(formatErr(e)); }
  };
  const addComment = async () => {
    try {
      await api.post(`/violations/${selected.id}/comments`, { text: commentText });
      toast.success(t("addComment"));
      const { data } = await api.get(`/violations/${selected.id}`);
      setSelected(data); setCommentText("");
    } catch (e) { toast.error(formatErr(e)); }
  };

  return (
    <div className="space-y-6" data-testid="agent-dashboard">
      <h1 className="font-display text-3xl font-black">{t("dashboard")}</h1>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <KPI label={t("avgScore")} value={`${stats.avg_score || 0}%`} accent={stats.avg_score >= 90 ? "perf-green" : stats.avg_score >= 75 ? "perf-yellow" : "perf-red"} />
        <KPI label={t("totalViolations")} value={stats.violations_count || 0} />
        <KPI label={t("openViolations")} value={stats.open_violations || 0} />
        <KPI label={t("qaViolation") + " / " + t("supervisorViolation")} value={`${stats.qa_violations || 0} / ${stats.supervisor_violations || 0}`} />
      </div>

      <Tabs defaultValue="violations" className="grid-cell">
        <TabsList className="rounded-none border-b border-[var(--line)] bg-[#FAFAFA] w-full justify-start p-0 h-auto">
          <TabsTrigger value="violations" data-testid="tab-violations" className="rounded-none px-5 py-3 data-[state=active]:bg-white data-[state=active]:border-b-2 data-[state=active]:border-[var(--ink)]">{t("violations")}</TabsTrigger>
          <TabsTrigger value="evaluations" data-testid="tab-evaluations" className="rounded-none px-5 py-3 data-[state=active]:bg-white data-[state=active]:border-b-2 data-[state=active]:border-[var(--ink)]">{t("evaluations")}</TabsTrigger>
        </TabsList>

        <TabsContent value="violations" className="p-5">
          <div className="flex items-center justify-between mb-4">
            <div className="font-display text-lg font-bold">{t("violations")}</div>
            <Select value={filter} onValueChange={setFilter}>
              <SelectTrigger className="w-52 rounded-[4px]" data-testid="filter-calls"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t("overview")}</SelectItem>
                <SelectItem value="successful">{t("successful")}</SelectItem>
                <SelectItem value="failed">{t("failed")}</SelectItem>
                <SelectItem value="needs_improvement">{t("needs_improvement")}</SelectItem>
                <SelectItem value="supervised">{t("reviewedBySupervisor")}</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="border border-[var(--line)] rounded-[4px] overflow-hidden">
            <table className="w-full text-sm">
              <thead className="bg-[#FAFAFA] text-[11px] uppercase tracking-wider text-[var(--ink-soft)]">
                <tr>
                  <th className="text-start p-3">{t("source")}</th>
                  <th className="text-start p-3">{t("callStatus")}</th>
                  <th className="text-start p-3">{t("description")}</th>
                  <th className="text-start p-3">{t("appealWindow")}</th>
                  <th className="text-start p-3">{t("status")}</th>
                  <th className="text-end p-3">{t("actions")}</th>
                </tr>
              </thead>
              <tbody>
                {filtered.length === 0 && <tr><td colSpan="6" className="p-6 text-center text-[var(--ink-soft)]">{t("noData")}</td></tr>}
                {filtered.map((v) => (
                  <tr key={v.id} className="border-t border-[var(--line)] hover:bg-[var(--bg)]" data-testid={`vio-row-${v.id}`}>
                    <td className="p-3"><SourceBadge source={v.source} labelQA={t("qaViolation")} labelSup={t("supervisorViolation")} /></td>
                    <td className="p-3">{t(v.call_status)}</td>
                    <td className="p-3 max-w-md truncate">{v.description}</td>
                    <td className="p-3 text-xs">
                      <span className="inline-flex items-center gap-1 text-[var(--ink-soft)]"><Clock size={12} />{hoursLeft(v.appeal_deadline)} {t("hoursLeft")}</span>
                    </td>
                    <td className="p-3"><StatusPill status={v.status} t={t} /></td>
                    <td className="p-3 text-end">
                      <Button size="sm" variant="outline" className="rounded-[4px]" onClick={() => openDetails(v)} data-testid={`open-${v.id}`}>{t("details")}</Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </TabsContent>

        <TabsContent value="evaluations" className="p-5">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {evals.length === 0 && <div className="text-[var(--ink-soft)]">{t("noData")}</div>}
            {evals.map((e) => (
              <div key={e.id} className="border border-[var(--line)] rounded-[4px] p-4" data-testid={`eval-${e.id}`}>
                <div className="flex items-center justify-between mb-3">
                  <div className="font-bold">{e.month}</div>
                  <PerformanceBadge score={e.total} />
                </div>
                <div className="space-y-2">
                  {["welcome", "tone", "accuracy", "procedures", "closing"].map((k) => {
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
        </TabsContent>
      </Tabs>

      {/* Details Dialog */}
      <Dialog open={!!selected} onOpenChange={(o) => !o && setSelected(null)}>
        <DialogContent className="max-w-2xl rounded-[4px]">
          {selected && (
            <>
              <DialogHeader>
                <DialogTitle className="font-display text-2xl">{t("details")}</DialogTitle>
              </DialogHeader>
              <div className="space-y-4">
                <div className="flex flex-wrap items-center gap-2">
                  <SourceBadge source={selected.source} labelQA={t("qaViolation")} labelSup={t("supervisorViolation")} />
                  <StatusPill status={selected.status} t={t} />
                  <span className="text-xs text-[var(--ink-soft)]">{t("callDate")}: {selected.call_date}</span>
                </div>
                <div className="border border-[var(--line)] p-3 rounded-[4px]">
                  <div className="text-[11px] uppercase tracking-wider text-[var(--ink-soft)] font-bold mb-1">{t("description")}</div>
                  <div className="text-sm">{selected.description}</div>
                </div>
                {selected.recording_path && (
                  <button
                    onClick={() => {
                      api.get(`/files/recording/${selected.id}`, { responseType: "blob" }).then((res) => {
                        const url = URL.createObjectURL(res.data);
                        window.open(url, "_blank");
                      });
                    }}
                    className="inline-block text-sm border border-[var(--line)] px-3 py-2 rounded-[4px] hover:bg-[var(--bg)]"
                  >🎧 {t("listen")}</button>
                )}

                <div className="border border-[var(--line)] p-3 rounded-[4px]">
                  <div className="text-[11px] uppercase tracking-wider text-[var(--ink-soft)] font-bold mb-2">{t("comment")}</div>
                  <div className="space-y-2 max-h-40 overflow-auto">
                    {(selected.comments || []).map((c) => (
                      <div key={c.id} className="text-sm border-s-2 ps-3 py-1" style={{ borderColor: c.is_coaching ? "var(--accent-sup)" : "var(--line)" }}>
                        <div className="font-semibold text-xs">{c.user_name} • {t(c.user_role)}{c.is_coaching ? ` • ${t("coachingComment")}` : ""}</div>
                        <div>{c.text}</div>
                      </div>
                    ))}
                    {(!selected.comments || selected.comments.length === 0) && <div className="text-xs text-[var(--ink-soft)]">{t("noData")}</div>}
                  </div>
                  <div className="mt-3 flex gap-2">
                    <Textarea value={commentText} onChange={(e) => setCommentText(e.target.value)} placeholder={t("addComment")} data-testid="agent-comment-input" className="rounded-[4px]" />
                    <Button onClick={addComment} disabled={!commentText.trim()} className="rounded-[4px] bg-[var(--ink)] text-white" data-testid="btn-submit-comment">{t("submit")}</Button>
                  </div>
                </div>

                {selected.appeals?.length > 0 ? (
                  <div className="border border-amber-300 bg-amber-50 p-3 rounded-[4px] text-sm">
                    <div className="font-bold mb-1">{t("appeal")}</div>
                    <div>{selected.appeals[0].reason}</div>
                    <div className="text-xs mt-2">{t("status")}: <StatusPill status={selected.appeals[0].status} t={t} /></div>
                    {selected.appeals[0].qa_response && <div className="text-xs mt-2">{t("response")}: {selected.appeals[0].qa_response}</div>}
                  </div>
                ) : (
                  hoursLeft(selected.appeal_deadline) > 0 && selected.status !== "acknowledged" && (
                    <div className="border border-[var(--line)] p-3 rounded-[4px]">
                      <div className="text-[11px] uppercase tracking-wider text-[var(--ink-soft)] font-bold mb-2">{t("fileAppeal")}</div>
                      <Textarea value={appealText} onChange={(e) => setAppealText(e.target.value)} placeholder={t("reason")} data-testid="appeal-reason" className="rounded-[4px]" />
                      <div className="mt-2 flex justify-end">
                        <Button onClick={fileAppeal} disabled={!appealText.trim()} className="rounded-[4px] bg-[var(--accent-qa)] text-white" data-testid="btn-submit-appeal"><Megaphone size={14} className="me-1" />{t("submit")}</Button>
                      </div>
                    </div>
                  )
                )}
              </div>
              <DialogFooter>
                {selected.status !== "acknowledged" && (
                  <Button onClick={() => acknowledge(selected)} className="rounded-[4px] bg-[var(--ink)] text-white" data-testid="btn-acknowledge"><Check size={14} className="me-1" />{t("acknowledge")}</Button>
                )}
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
