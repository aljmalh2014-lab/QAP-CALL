import React, { useEffect, useState } from "react";
import api, { formatErr } from "../lib/api";
import { useAuth } from "../lib/AuthContext";
import { StatusPill } from "../components/Badges";
import { Button } from "../components/ui/button";
import { Textarea } from "../components/ui/textarea";
import { Label } from "../components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "../components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../components/ui/select";
import { Gavel, AlertCircle } from "lucide-react";
import { toast } from "sonner";

export default function AppealsPage() {
  const { t, user } = useAuth();
  const [appeals, setAppeals] = useState([]);
  const [violationsById, setViolationsById] = useState({});
  const [decideOpen, setDecideOpen] = useState(null);
  const [decision, setDecision] = useState("accepted");
  const [decResp, setDecResp] = useState("");

  const load = async () => {
    const [a, v] = await Promise.all([api.get("/appeals"), api.get("/violations").catch(() => ({ data: [] }))]);
    setAppeals(a.data);
    const map = {};
    (v.data || []).forEach((x) => { map[x.id] = x; });
    setViolationsById(map);
  };
  useEffect(() => { load(); }, []);

  const canDecide = (a) => {
    if (user.role === "qa") return a.status === "pending";
    if (user.role === "supervisor") return a.status === "pending" && a.escalated;
    return false;
  };

  const decide = async () => {
    try {
      await api.post(`/appeals/${decideOpen.id}/decide`, { decision, response: decResp });
      toast.success(t("submit"));
      setDecideOpen(null); setDecResp("");
      load();
    } catch (e) { toast.error(formatErr(e)); }
  };

  return (
    <div className="space-y-6" data-testid="appeals-page">
      <h1 className="font-display text-3xl font-black flex items-center gap-2"><Gavel size={28} />{t("appeals")}</h1>
      <div className="grid-cell overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-[#FAFAFA] text-[11px] uppercase tracking-wider text-[var(--ink-soft)]">
            <tr>
              <th className="text-start p-3">{t("employee")}</th>
              <th className="text-start p-3">{t("reason")}</th>
              <th className="text-start p-3">{t("source")}</th>
              <th className="text-start p-3">{t("status")}</th>
              <th className="text-start p-3">{t("createdAt")}</th>
              <th className="text-end p-3">{t("actions")}</th>
            </tr>
          </thead>
          <tbody>
            {appeals.length === 0 && <tr><td colSpan="6" className="p-6 text-center text-[var(--ink-soft)]">{t("noData")}</td></tr>}
            {appeals.map((a) => {
              const v = violationsById[a.violation_id];
              return (
                <tr key={a.id} className="border-t border-[var(--line)]" data-testid={`appeal-${a.id}`}>
                  <td className="p-3 font-semibold">{v?.agent_name || "—"}</td>
                  <td className="p-3 max-w-md">
                    <div className="truncate">{a.reason}</div>
                    {a.on_behalf && <div className="text-[11px] text-[var(--ink-soft)] mt-0.5">{t("onBehalfOf")}: {a.filed_by_name}</div>}
                  </td>
                  <td className="p-3 text-xs font-bold" style={{ color: v?.source === "qa" ? "var(--accent-qa)" : "var(--accent-sup)" }}>{v?.source === "qa" ? t("qaViolation") : t("supervisorViolation")}</td>
                  <td className="p-3">
                    <div className="flex items-center gap-2">
                      <StatusPill status={a.status} t={t} />
                      {a.escalated && <span className="inline-flex items-center gap-1 text-[10px] uppercase tracking-wider font-bold text-amber-700 border border-amber-300 rounded-[3px] px-1.5 py-0.5"><AlertCircle size={10} />Escalated</span>}
                    </div>
                  </td>
                  <td className="p-3 text-xs text-[var(--ink-soft)] font-mono-tab">{(a.created_at || "").slice(0, 10)}</td>
                  <td className="p-3 text-end">
                    {canDecide(a) && <Button size="sm" className="rounded-[4px] bg-[var(--ink)] text-white" onClick={() => { setDecideOpen(a); setDecision("accepted"); setDecResp(""); }} data-testid={`btn-decide-${a.id}`}>{t("decide")}</Button>}
                    {a.qa_response && <div className="text-[11px] text-[var(--ink-soft)]">{a.qa_response.slice(0, 40)}{a.qa_response.length > 40 ? "…" : ""}</div>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <Dialog open={!!decideOpen} onOpenChange={(o) => !o && setDecideOpen(null)}>
        <DialogContent className="rounded-[4px]">
          <DialogHeader><DialogTitle className="font-display">{t("decide")}</DialogTitle></DialogHeader>
          {decideOpen && (
            <div className="space-y-3">
              <div className="text-sm border-s-2 border-[var(--line)] ps-3">{decideOpen.reason}</div>
              <Label className="text-xs font-bold uppercase tracking-wider">{t("decide")}</Label>
              <Select value={decision} onValueChange={setDecision}>
                <SelectTrigger className="rounded-[4px]"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="accepted">{t("accepted")}</SelectItem>
                  <SelectItem value="rejected">{t("rejected")}</SelectItem>
                </SelectContent>
              </Select>
              <Label className="text-xs font-bold uppercase tracking-wider">{t("response")}</Label>
              <Textarea value={decResp} onChange={(e) => setDecResp(e.target.value)} className="rounded-[4px]" data-testid="appeal-decision-response" />
            </div>
          )}
          <DialogFooter><Button onClick={decide} className="rounded-[4px] bg-[var(--ink)] text-white" data-testid="btn-submit-decision">{t("submit")}</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
