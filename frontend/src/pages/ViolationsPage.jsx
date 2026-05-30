import React, { useEffect, useState, useMemo } from "react";
import api, { formatErr } from "../lib/api";
import { useAuth } from "../lib/AuthContext";
import { SourceBadge, StatusPill } from "../components/Badges";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Textarea } from "../components/ui/textarea";
import { Label } from "../components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter } from "../components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../components/ui/select";
import { toast } from "sonner";
import { AlertTriangle, Clock, Check, Megaphone, ShieldCheck, FileAudio, Plus, MessageSquare, X } from "lucide-react";

const hoursLeft = (iso) => {
  const ms = new Date(iso).getTime() - Date.now();
  return Math.max(0, Math.floor(ms / 3600000));
};

export default function ViolationsPage() {
  const { t, user, fetchNotifs } = useAuth();
  const [vios, setVios] = useState([]);
  const [users, setUsers] = useState([]);
  const [selected, setSelected] = useState(null);
  const [filter, setFilter] = useState("all");

  // QA/Supervisor: log new violation
  const [openVio, setOpenVio] = useState(false);
  const [vForm, setVForm] = useState({ agent_id: "", call_status: "failed", call_date: "", description: "", severity: "medium", file: null });

  // Supervisor: review + coaching comment dialog (approve)
  const [reviewOpen, setReviewOpen] = useState(null);
  const [reviewText, setReviewText] = useState("");

  // Supervisor: object dialog (dismiss the QA violation)
  const [objectOpen, setObjectOpen] = useState(null);
  const [objectText, setObjectText] = useState("");

  // Agent appeal / Supervisor on-behalf appeal
  const [appealText, setAppealText] = useState("");
  const [commentText, setCommentText] = useState("");

  const load = async () => {
    const [v, u] = await Promise.all([api.get("/violations"), api.get("/users").catch(() => ({ data: [] }))]);
    setVios(v.data); setUsers(u.data);
  };
  useEffect(() => { load(); }, []);

  const agents = users.filter((u) => u.role === "agent");
  const teamAgents = user?.role === "supervisor" ? agents.filter((a) => a.supervisor_id === user.id) : agents;

  const filtered = useMemo(() => {
    if (filter === "all") return vios;
    if (filter === "supervised") return vios.filter((v) => v.source === "supervisor");
    if (filter === "under_review") return vios.filter((v) => v.status === "under_review");
    if (filter === "open") return vios.filter((v) => v.status === "open");
    return vios.filter((v) => v.call_status === filter);
  }, [vios, filter]);

  const submitVio = async () => {
    if (!vForm.file) { toast.error(t("uploadRecording")); return; }
    if (!vForm.agent_id) { toast.error(t("selectAgent")); return; }
    const fd = new FormData();
    Object.entries(vForm).forEach(([k, v]) => k === "file" ? fd.append("recording", v) : fd.append(k, v));
    try {
      await api.post("/violations", fd, { headers: { "Content-Type": "multipart/form-data" } });
      toast.success(t("submit"));
      setOpenVio(false);
      setVForm({ agent_id: "", call_status: "failed", call_date: "", description: "", severity: "medium", file: null });
      load();
    } catch (e) { toast.error(formatErr(e)); }
  };

  const submitReview = async () => {
    if (!reviewText.trim()) { toast.error(t("coachingComment")); return; }
    try {
      await api.post(`/violations/${reviewOpen.id}/supervisor-review`, { text: reviewText, is_coaching: true });
      toast.success(t("supervisorApproved"));
      setReviewOpen(null); setReviewText("");
      load();
    } catch (e) { toast.error(formatErr(e)); }
  };

  const submitObject = async () => {
    if (!objectText.trim()) { toast.error(t("objectionReason")); return; }
    try {
      await api.post(`/violations/${objectOpen.id}/supervisor-object`, { text: objectText });
      toast.success(t("violationDismissed"));
      setObjectOpen(null); setObjectText("");
      load();
    } catch (e) { toast.error(formatErr(e)); }
  };

  const openDetails = async (v) => {
    const { data } = await api.get(`/violations/${v.id}`);
    setSelected(data); setAppealText(""); setCommentText("");
  };

  const acknowledge = async () => {
    try { await api.post(`/violations/${selected.id}/acknowledge`); toast.success(t("acknowledged")); setSelected(null); load(); }
    catch (e) { toast.error(formatErr(e)); }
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
      await api.post(`/violations/${selected.id}/comments`, { text: commentText, is_coaching: user.role === "supervisor" });
      toast.success(t("submit"));
      const { data } = await api.get(`/violations/${selected.id}`);
      setSelected(data); setCommentText("");
    } catch (e) { toast.error(formatErr(e)); }
  };

  const canLog = ["qa", "supervisor"].includes(user?.role);
  const isAgent = user?.role === "agent";
  const isSupervisor = user?.role === "supervisor";

  return (
    <div className="space-y-6" data-testid="violations-page">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <h1 className="font-display text-3xl font-black flex items-center gap-2"><AlertTriangle size={28} />{t("violations")}</h1>
        <div className="flex gap-2 items-center">
          <Select value={filter} onValueChange={setFilter}>
            <SelectTrigger className="w-52 rounded-[4px]" data-testid="filter-violations"><SelectValue placeholder={t("overview")} /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("overview")}</SelectItem>
              <SelectItem value="under_review">{t("under_review")}</SelectItem>
              <SelectItem value="open">{t("open")}</SelectItem>
              <SelectItem value="successful">{t("successful")}</SelectItem>
              <SelectItem value="failed">{t("failed")}</SelectItem>
              <SelectItem value="needs_improvement">{t("needs_improvement")}</SelectItem>
              {isAgent && <SelectItem value="supervised">{t("reviewedBySupervisor")}</SelectItem>}
            </SelectContent>
          </Select>
          {canLog && (
            <Dialog open={openVio} onOpenChange={setOpenVio}>
              <DialogTrigger asChild>
                <Button className={`rounded-[4px] text-white ${isSupervisor ? "bg-[var(--accent-sup)]" : "bg-[var(--accent-qa)]"}`} data-testid="btn-log-violation"><Plus size={14} className="me-1" />{t("logViolation")}</Button>
              </DialogTrigger>
              <DialogContent className="max-w-xl rounded-[4px]">
                <DialogHeader><DialogTitle className="font-display">{t("logViolation")}</DialogTitle></DialogHeader>
                <div className="space-y-3">
                  <Label className="text-xs font-bold uppercase tracking-wider">{t("selectAgent")}</Label>
                  <Select value={vForm.agent_id} onValueChange={(v) => setVForm({ ...vForm, agent_id: v })}>
                    <SelectTrigger className="rounded-[4px]" data-testid="vio-agent"><SelectValue /></SelectTrigger>
                    <SelectContent>{teamAgents.map((a) => <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>)}</SelectContent>
                  </Select>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <Label className="text-xs font-bold uppercase tracking-wider">{t("callStatus")}</Label>
                      <Select value={vForm.call_status} onValueChange={(v) => setVForm({ ...vForm, call_status: v })}>
                        <SelectTrigger className="rounded-[4px]"><SelectValue /></SelectTrigger>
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
                  <Label className="text-xs font-bold uppercase tracking-wider">{t("description")}</Label>
                  <Textarea value={vForm.description} onChange={(e) => setVForm({ ...vForm, description: e.target.value })} className="rounded-[4px]" data-testid="vio-desc" />
                  <Label className="text-xs font-bold uppercase tracking-wider flex items-center gap-2"><FileAudio size={14} />{t("uploadRecording")}</Label>
                  <Input type="file" accept="audio/*" onChange={(e) => setVForm({ ...vForm, file: e.target.files?.[0] })} className="rounded-[4px]" data-testid="vio-file" />
                </div>
                <DialogFooter><Button onClick={submitVio} className="rounded-[4px] bg-[var(--ink)] text-white" data-testid="btn-submit-violation">{t("submit")}</Button></DialogFooter>
              </DialogContent>
            </Dialog>
          )}
        </div>
      </div>

      <div className="grid-cell overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-[#FAFAFA] text-[11px] uppercase tracking-wider text-[var(--ink-soft)]">
            <tr>
              {!isAgent && <th className="text-start p-3">{t("employee")}</th>}
              <th className="text-start p-3">{t("source")}</th>
              <th className="text-start p-3">{t("callStatus")}</th>
              <th className="text-start p-3">{t("description")}</th>
              <th className="text-start p-3">{t("status")}</th>
              {!isAgent ? null : <th className="text-start p-3">{t("appealWindow")}</th>}
              <th className="text-end p-3">{t("actions")}</th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 && <tr><td colSpan="7" className="p-6 text-center text-[var(--ink-soft)]">{t("noData")}</td></tr>}
            {filtered.map((v) => (
              <tr key={v.id} className="border-t border-[var(--line)] hover:bg-[var(--bg)]" data-testid={`vio-row-${v.id}`}>
                {!isAgent && <td className="p-3 font-semibold">{v.agent_name}</td>}
                <td className="p-3"><SourceBadge source={v.source} labelQA={t("qaViolation")} labelSup={t("supervisorViolation")} /></td>
                <td className="p-3">{t(v.call_status)}</td>
                <td className="p-3 max-w-md truncate">{v.description}</td>
                <td className="p-3"><StatusPill status={v.status} t={t} /></td>
                {isAgent && <td className="p-3 text-xs">
                  {v.supervisor_reviewed ? (
                    <span className="inline-flex items-center gap-1 text-[var(--ink-soft)]"><Clock size={12} />{hoursLeft(v.appeal_deadline)} {t("hoursLeft")}</span>
                  ) : (
                    <span className="text-amber-700 inline-flex items-center gap-1 text-[11px] font-semibold"><ShieldCheck size={12} />{t("awaitingReview")}</span>
                  )}
                </td>}
                <td className="p-3 text-end">
                  <div className="flex gap-1 justify-end flex-wrap">
                    {isSupervisor && v.status === "under_review" && v.source === "qa" && (
                      <>
                        <Button size="sm" className="rounded-[4px] bg-[var(--perf-green)] text-white" onClick={() => { setReviewOpen(v); setReviewText(""); }} data-testid={`btn-approve-${v.id}`}><Check size={14} className="me-1" />{t("approve")}</Button>
                        <Button size="sm" variant="outline" className="rounded-[4px] border-[var(--accent-qa)] text-[var(--accent-qa)] hover:bg-red-50" onClick={() => { setObjectOpen(v); setObjectText(""); }} data-testid={`btn-object-${v.id}`}><X size={14} className="me-1" />{t("objectViolation")}</Button>
                      </>
                    )}
                    <Button size="sm" variant="outline" className="rounded-[4px]" onClick={() => openDetails(v)} data-testid={`open-${v.id}`}>{t("details")}</Button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Supervisor Approve Dialog */}
      <Dialog open={!!reviewOpen} onOpenChange={(o) => !o && setReviewOpen(null)}>
        <DialogContent className="rounded-[4px]">
          <DialogHeader><DialogTitle className="font-display flex items-center gap-2"><Check size={20} className="text-[var(--perf-green)]" />{t("approveViolation")}</DialogTitle></DialogHeader>
          {reviewOpen && (
            <div className="space-y-3">
              <div className="border-s-2 border-[var(--accent-qa)] ps-3 text-sm">
                <div className="font-bold">{reviewOpen.agent_name}</div>
                <div className="text-[var(--ink-soft)]">{reviewOpen.description}</div>
              </div>
              <Label className="text-xs font-bold uppercase tracking-wider">{t("coachingComment")}</Label>
              <Textarea value={reviewText} onChange={(e) => setReviewText(e.target.value)} className="rounded-[4px]" rows={5} data-testid="review-text" placeholder={t("coachingComment")} />
              <div className="text-xs text-[var(--ink-soft)]">{t("supervisorApproved")} • {t("appealWindow")}: 48h</div>
            </div>
          )}
          <DialogFooter><Button onClick={submitReview} disabled={!reviewText.trim()} className="rounded-[4px] bg-[var(--perf-green)] text-white" data-testid="btn-submit-review"><Check size={14} className="me-1" />{t("approve")}</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Supervisor Object Dialog */}
      <Dialog open={!!objectOpen} onOpenChange={(o) => !o && setObjectOpen(null)}>
        <DialogContent className="rounded-[4px]">
          <DialogHeader><DialogTitle className="font-display flex items-center gap-2"><X size={20} className="text-[var(--accent-qa)]" />{t("objectViolation")}</DialogTitle></DialogHeader>
          {objectOpen && (
            <div className="space-y-3">
              <div className="border-s-2 border-[var(--accent-qa)] ps-3 text-sm">
                <div className="font-bold">{objectOpen.agent_name}</div>
                <div className="text-[var(--ink-soft)]">{objectOpen.description}</div>
              </div>
              <Label className="text-xs font-bold uppercase tracking-wider">{t("objectionReason")}</Label>
              <Textarea value={objectText} onChange={(e) => setObjectText(e.target.value)} className="rounded-[4px]" rows={5} data-testid="object-text" placeholder={t("objectionReason")} />
              <div className="text-xs text-[var(--ink-soft)]">{t("violationDismissed")}</div>
            </div>
          )}
          <DialogFooter><Button onClick={submitObject} disabled={!objectText.trim()} className="rounded-[4px] bg-[var(--accent-qa)] text-white" data-testid="btn-submit-object"><X size={14} className="me-1" />{t("objectViolation")}</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Details Dialog */}
      <Dialog open={!!selected} onOpenChange={(o) => !o && setSelected(null)}>
        <DialogContent className="max-w-2xl rounded-[4px]">
          {selected && (
            <>
              <DialogHeader><DialogTitle className="font-display text-2xl">{t("details")}</DialogTitle></DialogHeader>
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
                    onClick={() => { api.get(`/files/recording/${selected.id}`, { responseType: "blob" }).then((res) => { const u = URL.createObjectURL(res.data); window.open(u, "_blank"); }); }}
                    className="inline-block text-sm border border-[var(--line)] px-3 py-2 rounded-[4px] hover:bg-[var(--bg)]"
                  >🎧 {t("listen")}</button>
                )}

                {!selected.supervisor_reviewed && (
                  <div className="border border-amber-300 bg-amber-50 p-3 rounded-[4px] text-sm flex items-center gap-2">
                    <ShieldCheck size={16} className="text-amber-700" />
                    <span className="text-amber-900 font-semibold">{t("awaitingApproval")}</span>
                  </div>
                )}
                {selected.status === "dismissed" && (
                  <div className="border border-zinc-300 bg-zinc-100 p-3 rounded-[4px] text-sm flex items-center gap-2">
                    <X size={16} className="text-zinc-700" />
                    <span className="text-zinc-900 font-semibold">{t("violationDismissed")}</span>
                  </div>
                )}

                <div className="border border-[var(--line)] p-3 rounded-[4px]">
                  <div className="text-[11px] uppercase tracking-wider text-[var(--ink-soft)] font-bold mb-2">{t("comment")}</div>
                  <div className="space-y-2 max-h-40 overflow-auto">
                    {(selected.comments || []).map((c) => (
                      <div key={c.id} className="text-sm border-s-2 ps-3 py-1" style={{ borderColor: c.is_objection ? "var(--accent-qa)" : (c.is_review || c.is_coaching) ? "var(--accent-sup)" : "var(--line)" }}>
                        <div className="font-semibold text-xs">{c.user_name} • {t(c.user_role)}{c.is_objection ? ` • ${t("objectionReason")}` : c.is_review ? ` • ${t("approve")}` : c.is_coaching ? ` • ${t("coachingComment")}` : ""}</div>
                        <div>{c.text}</div>
                      </div>
                    ))}
                    {(!selected.comments || selected.comments.length === 0) && <div className="text-xs text-[var(--ink-soft)]">{t("noData")}</div>}
                  </div>
                  {(isAgent || isSupervisor) && (
                    <div className="mt-3 flex gap-2">
                      <Textarea value={commentText} onChange={(e) => setCommentText(e.target.value)} placeholder={t("addComment")} className="rounded-[4px]" data-testid="comment-input" />
                      <Button onClick={addComment} disabled={!commentText.trim()} className="rounded-[4px] bg-[var(--ink)] text-white" data-testid="btn-submit-comment">{t("submit")}</Button>
                    </div>
                  )}
                </div>

                {selected.appeals?.length > 0 ? (
                  <div className="border border-amber-300 bg-amber-50 p-3 rounded-[4px] text-sm">
                    <div className="font-bold mb-1">{t("appeal")}{selected.appeals[0].on_behalf ? ` (${t("onBehalfOf")} ${selected.appeals[0].filed_by_name})` : ""}</div>
                    <div>{selected.appeals[0].reason}</div>
                    <div className="text-xs mt-2">{t("status")}: <StatusPill status={selected.appeals[0].status} t={t} /></div>
                    {selected.appeals[0].qa_response && <div className="text-xs mt-2">{t("response")}: {selected.appeals[0].qa_response}</div>}
                  </div>
                ) : (
                  selected.supervisor_reviewed && selected.status !== "dismissed" && hoursLeft(selected.appeal_deadline) > 0 && selected.status !== "acknowledged" && (isAgent || isSupervisor) && (
                    <div className="border border-[var(--line)] p-3 rounded-[4px]">
                      <div className="text-[11px] uppercase tracking-wider text-[var(--ink-soft)] font-bold mb-2 flex items-center gap-2">
                        <Megaphone size={14} />{isSupervisor ? t("fileOnBehalf") : t("fileAppeal")}
                      </div>
                      <Textarea value={appealText} onChange={(e) => setAppealText(e.target.value)} placeholder={t("reason")} className="rounded-[4px]" data-testid="appeal-reason" />
                      <div className="mt-2 flex justify-end">
                        <Button onClick={fileAppeal} disabled={!appealText.trim()} className="rounded-[4px] bg-[var(--accent-qa)] text-white" data-testid="btn-submit-appeal">{t("submit")}</Button>
                      </div>
                    </div>
                  )
                )}
              </div>
              <DialogFooter>
                {isAgent && selected.supervisor_reviewed && selected.status !== "dismissed" && selected.status !== "acknowledged" && !selected.appeals?.length && (
                  <Button onClick={acknowledge} className="rounded-[4px] bg-[var(--ink)] text-white" data-testid="btn-acknowledge"><Check size={14} className="me-1" />{t("acknowledge")}</Button>
                )}
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
