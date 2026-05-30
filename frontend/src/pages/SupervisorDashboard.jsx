import React, { useEffect, useState } from "react";
import api, { formatErr } from "../lib/api";
import { useAuth } from "../lib/AuthContext";
import { KPI, SourceBadge, StatusPill } from "../components/Badges";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Textarea } from "../components/ui/textarea";
import { Label } from "../components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter } from "../components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../components/ui/select";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "../components/ui/tabs";
import { Plus, MessageSquare } from "lucide-react";
import { toast } from "sonner";

export default function SupervisorDashboard() {
  const { t, user } = useAuth();
  const [stats, setStats] = useState({});
  const [vios, setVios] = useState([]);
  const [appeals, setAppeals] = useState([]);
  const [team, setTeam] = useState([]);
  const [openVio, setOpenVio] = useState(false);
  const [vForm, setVForm] = useState({ agent_id: "", call_status: "needs_improvement", call_date: "", description: "", severity: "medium", file: null });
  const [commentOpen, setCommentOpen] = useState(null);
  const [commentText, setCommentText] = useState("");
  const [decideOpen, setDecideOpen] = useState(null);
  const [decision, setDecision] = useState("accepted");
  const [decResp, setDecResp] = useState("");

  const load = async () => {
    const [s, v, a, u] = await Promise.all([api.get("/stats"), api.get("/violations"), api.get("/appeals"), api.get("/users")]);
    setStats(s.data); setVios(v.data); setAppeals(a.data); setTeam(u.data.filter((x) => x.supervisor_id === user.id));
  };
  useEffect(() => { load(); }, [user]);

  const submitVio = async () => {
    if (!vForm.file) { toast.error(t("uploadRecording")); return; }
    const fd = new FormData();
    Object.entries(vForm).forEach(([k, v]) => k === "file" ? fd.append("recording", v) : fd.append(k, v));
    try { await api.post("/violations", fd, { headers: { "Content-Type": "multipart/form-data" } });
      toast.success(t("submit")); setOpenVio(false); setVForm({ agent_id: "", call_status: "needs_improvement", call_date: "", description: "", severity: "medium", file: null });
      load();
    } catch (e) { toast.error(formatErr(e)); }
  };
  const addCoachingComment = async () => {
    try {
      await api.post(`/violations/${commentOpen.id}/comments`, { text: commentText, is_coaching: true });
      toast.success(t("submit")); setCommentOpen(null); setCommentText("");
    } catch (e) { toast.error(formatErr(e)); }
  };
  const decideAppeal = async () => {
    try { await api.post(`/appeals/${decideOpen.id}/decide`, { decision, response: decResp });
      toast.success(t("submit")); setDecideOpen(null); load();
    } catch (e) { toast.error(formatErr(e)); }
  };

  return (
    <div className="space-y-6" data-testid="supervisor-dashboard">
      <div className="flex items-center justify-between">
        <h1 className="font-display text-3xl font-black">{t("dashboard")}</h1>
        <Dialog open={openVio} onOpenChange={setOpenVio}>
          <DialogTrigger asChild>
            <Button className="rounded-[4px] bg-[var(--accent-sup)] text-white" data-testid="btn-sup-log-violation"><Plus size={14} className="me-1" />{t("logViolation")}</Button>
          </DialogTrigger>
          <DialogContent className="max-w-xl rounded-[4px]">
            <DialogHeader><DialogTitle className="font-display">{t("logViolation")}</DialogTitle></DialogHeader>
            <div className="space-y-3">
              <Label className="text-xs font-bold uppercase tracking-wider">{t("selectAgent")}</Label>
              <Select value={vForm.agent_id} onValueChange={(v) => setVForm({ ...vForm, agent_id: v })}>
                <SelectTrigger className="rounded-[4px]" data-testid="sup-vio-agent"><SelectValue /></SelectTrigger>
                <SelectContent>{team.map((a) => <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>)}</SelectContent>
              </Select>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <Label className="text-xs font-bold uppercase tracking-wider">{t("callStatus")}</Label>
                  <Select value={vForm.call_status} onValueChange={(v) => setVForm({ ...vForm, call_status: v })}>
                    <SelectTrigger className="rounded-[4px]"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="successful">{t("successful")}</SelectItem>
                      <SelectItem value="needs_improvement">{t("needs_improvement")}</SelectItem>
                      <SelectItem value="failed">{t("failed")}</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label className="text-xs font-bold uppercase tracking-wider">{t("callDate")}</Label>
                  <Input type="date" value={vForm.call_date} onChange={(e) => setVForm({ ...vForm, call_date: e.target.value })} className="rounded-[4px]" />
                </div>
              </div>
              <Label className="text-xs font-bold uppercase tracking-wider">{t("description")}</Label>
              <Textarea value={vForm.description} onChange={(e) => setVForm({ ...vForm, description: e.target.value })} className="rounded-[4px]" data-testid="sup-vio-desc" />
              <Label className="text-xs font-bold uppercase tracking-wider">{t("uploadRecording")}</Label>
              <Input type="file" accept="audio/*" onChange={(e) => setVForm({ ...vForm, file: e.target.files?.[0] })} className="rounded-[4px]" data-testid="sup-vio-file" />
            </div>
            <DialogFooter>
              <Button onClick={submitVio} className="rounded-[4px] bg-[var(--ink)] text-white" data-testid="btn-sup-submit-violation">{t("submit")}</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <KPI label={t("teamSize")} value={stats.team_size || 0} />
        <KPI label={t("teamViolations")} value={stats.team_violations || 0} />
        <KPI label={t("escalatedAppeals")} value={stats.team_appeals || 0} accent="perf-yellow" />
        <KPI label={t("supervisorViolation")} value={stats.supervisor_violations || 0} />
      </div>

      <Tabs defaultValue="team" className="grid-cell">
        <TabsList className="rounded-none border-b border-[var(--line)] bg-[#FAFAFA] w-full justify-start p-0 h-auto">
          <TabsTrigger value="team" className="rounded-none px-5 py-3 data-[state=active]:bg-white data-[state=active]:border-b-2 data-[state=active]:border-[var(--ink)]">{t("teamMembers")}</TabsTrigger>
          <TabsTrigger value="violations" className="rounded-none px-5 py-3 data-[state=active]:bg-white data-[state=active]:border-b-2 data-[state=active]:border-[var(--ink)]">{t("violations")}</TabsTrigger>
          <TabsTrigger value="appeals" className="rounded-none px-5 py-3 data-[state=active]:bg-white data-[state=active]:border-b-2 data-[state=active]:border-[var(--ink)]">{t("escalatedAppeals")}</TabsTrigger>
        </TabsList>

        <TabsContent value="team" className="p-5">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {team.map((m) => (
              <div key={m.id} className="border border-[var(--line)] rounded-[4px] p-4" data-testid={`team-${m.id}`}>
                <div className="font-bold">{m.name}</div>
                <div className="text-xs text-[var(--ink-soft)]">{m.email}</div>
                <div className="mt-3 text-[10px] uppercase tracking-wider text-[var(--ink-soft)] font-bold">{t(m.role)}</div>
              </div>
            ))}
          </div>
        </TabsContent>

        <TabsContent value="violations" className="p-5">
          <table className="w-full text-sm">
            <thead className="bg-[#FAFAFA] text-[11px] uppercase tracking-wider text-[var(--ink-soft)]">
              <tr><th className="text-start p-3">{t("employee")}</th><th className="text-start p-3">{t("source")}</th><th className="text-start p-3">{t("description")}</th><th className="text-start p-3">{t("status")}</th><th className="text-end p-3">{t("actions")}</th></tr>
            </thead>
            <tbody>
              {vios.map((v) => (
                <tr key={v.id} className="border-t border-[var(--line)]">
                  <td className="p-3">{v.agent_name}</td>
                  <td className="p-3"><SourceBadge source={v.source} labelQA={t("qaViolation")} labelSup={t("supervisorViolation")} /></td>
                  <td className="p-3 max-w-sm truncate">{v.description}</td>
                  <td className="p-3"><StatusPill status={v.status} t={t} /></td>
                  <td className="p-3 text-end">
                    <Button size="sm" variant="outline" className="rounded-[4px]" onClick={() => { setCommentOpen(v); setCommentText(""); }} data-testid={`btn-coach-${v.id}`}><MessageSquare size={14} className="me-1" />{t("coachingComment")}</Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TabsContent>

        <TabsContent value="appeals" className="p-5">
          {appeals.length === 0 ? <div className="text-[var(--ink-soft)] text-sm">{t("noData")}</div> : (
            <table className="w-full text-sm">
              <thead className="bg-[#FAFAFA] text-[11px] uppercase tracking-wider text-[var(--ink-soft)]"><tr><th className="text-start p-3">{t("reason")}</th><th className="text-start p-3">{t("status")}</th><th className="text-end p-3">{t("actions")}</th></tr></thead>
              <tbody>{appeals.map((a) => (
                <tr key={a.id} className="border-t border-[var(--line)]">
                  <td className="p-3 max-w-md truncate">{a.reason}</td>
                  <td className="p-3"><StatusPill status={a.status} t={t} /></td>
                  <td className="p-3 text-end">{a.status === "pending" && <Button size="sm" className="rounded-[4px] bg-[var(--ink)] text-white" onClick={() => { setDecideOpen(a); setDecResp(""); }}>{t("decide")}</Button>}</td>
                </tr>
              ))}</tbody>
            </table>
          )}
        </TabsContent>
      </Tabs>

      <Dialog open={!!commentOpen} onOpenChange={(o) => !o && setCommentOpen(null)}>
        <DialogContent className="rounded-[4px]">
          <DialogHeader><DialogTitle className="font-display">{t("coachingComment")}</DialogTitle></DialogHeader>
          <Textarea value={commentText} onChange={(e) => setCommentText(e.target.value)} className="rounded-[4px]" data-testid="coaching-text" />
          <DialogFooter><Button onClick={addCoachingComment} disabled={!commentText.trim()} className="rounded-[4px] bg-[var(--ink)] text-white" data-testid="btn-submit-coaching">{t("submit")}</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!decideOpen} onOpenChange={(o) => !o && setDecideOpen(null)}>
        <DialogContent className="rounded-[4px]">
          <DialogHeader><DialogTitle className="font-display">{t("decide")}</DialogTitle></DialogHeader>
          {decideOpen && <div className="space-y-3">
            <div className="text-sm border-s-2 border-[var(--line)] ps-3">{decideOpen.reason}</div>
            <Select value={decision} onValueChange={setDecision}>
              <SelectTrigger className="rounded-[4px]"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="accepted">{t("accepted")}</SelectItem>
                <SelectItem value="rejected">{t("rejected")}</SelectItem>
              </SelectContent>
            </Select>
            <Textarea value={decResp} onChange={(e) => setDecResp(e.target.value)} className="rounded-[4px]" placeholder={t("response")} />
          </div>}
          <DialogFooter><Button onClick={decideAppeal} className="rounded-[4px] bg-[var(--ink)] text-white">{t("submit")}</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
