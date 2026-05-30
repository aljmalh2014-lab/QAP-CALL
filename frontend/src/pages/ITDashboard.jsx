import React, { useEffect, useState } from "react";
import api, { formatErr } from "../lib/api";
import { useAuth } from "../lib/AuthContext";
import { KPI } from "../components/Badges";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Label } from "../components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter } from "../components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../components/ui/select";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "../components/ui/tabs";
import { toast } from "sonner";
import { UserPlus, Snowflake, Sun, KeyRound, Database, Trash2 } from "lucide-react";

export default function ITDashboard() {
  const { t } = useAuth();
  const [stats, setStats] = useState({});
  const [users, setUsers] = useState([]);
  const [openAdd, setOpenAdd] = useState(false);
  const [openReset, setOpenReset] = useState(null);
  const [newPwd, setNewPwd] = useState("");
  const [form, setForm] = useState({ email: "", name: "", role: "agent", password: "", supervisor_id: "" });

  const load = async () => {
    const [s, u] = await Promise.all([api.get("/stats"), api.get("/users")]);
    setStats(s.data); setUsers(u.data);
  };
  useEffect(() => { load(); }, []);

  const supervisors = users.filter((u) => u.role === "supervisor");

  const addUser = async () => {
    try {
      const payload = { ...form, supervisor_id: form.supervisor_id || null };
      await api.post("/users", payload);
      toast.success(t("submit"));
      setOpenAdd(false); setForm({ email: "", name: "", role: "agent", password: "", supervisor_id: "" });
      load();
    } catch (e) { toast.error(formatErr(e)); }
  };
  const toggleFreeze = async (u) => {
    try { await api.patch(`/users/${u.id}`, { frozen: !u.frozen }); toast.success(t("submit")); load(); }
    catch (e) { toast.error(formatErr(e)); }
  };
  const deleteUser = async (u) => {
    if (!window.confirm(`${t("confirmDelete")}\n${u.name} (${u.email})`)) return;
    try { await api.delete(`/users/${u.id}`); toast.success(t("submit")); load(); }
    catch (e) { toast.error(formatErr(e)); }
  };
  const resetPwd = async () => {
    try { await api.post("/users/reset-password", { user_id: openReset.id, new_password: newPwd });
      toast.success(t("submit")); setOpenReset(null); setNewPwd("");
    } catch (e) { toast.error(formatErr(e)); }
  };

  return (
    <div className="space-y-6" data-testid="it-dashboard">
      <div className="flex items-center justify-between">
        <h1 className="font-display text-3xl font-black">{t("dashboard")}</h1>
        <Dialog open={openAdd} onOpenChange={setOpenAdd}>
          <DialogTrigger asChild>
            <Button className="rounded-[4px] bg-[var(--ink)] text-white" data-testid="btn-add-user"><UserPlus size={14} className="me-1" />{t("addUser")}</Button>
          </DialogTrigger>
          <DialogContent className="rounded-[4px] max-w-md">
            <DialogHeader><DialogTitle className="font-display">{t("addUser")}</DialogTitle></DialogHeader>
            <div className="space-y-3">
              <div><Label className="text-xs font-bold uppercase tracking-wider">{t("name")}</Label><Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="rounded-[4px]" data-testid="new-name" /></div>
              <div><Label className="text-xs font-bold uppercase tracking-wider">{t("email")}</Label><Input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className="rounded-[4px]" data-testid="new-email" /></div>
              <div><Label className="text-xs font-bold uppercase tracking-wider">{t("password")}</Label><Input type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} className="rounded-[4px]" data-testid="new-password" /></div>
              <div>
                <Label className="text-xs font-bold uppercase tracking-wider">{t("role")}</Label>
                <Select value={form.role} onValueChange={(v) => setForm({ ...form, role: v })}>
                  <SelectTrigger className="rounded-[4px]" data-testid="new-role"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {["agent", "qa", "supervisor", "management", "it"].map((r) => <SelectItem key={r} value={r}>{t(r)}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              {form.role === "agent" && (
                <div>
                  <Label className="text-xs font-bold uppercase tracking-wider">{t("supervisor")}</Label>
                  <Select value={form.supervisor_id} onValueChange={(v) => setForm({ ...form, supervisor_id: v })}>
                    <SelectTrigger className="rounded-[4px]"><SelectValue /></SelectTrigger>
                    <SelectContent>{supervisors.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
              )}
            </div>
            <DialogFooter><Button onClick={addUser} className="rounded-[4px] bg-[var(--ink)] text-white" data-testid="btn-submit-user">{t("submit")}</Button></DialogFooter>
          </DialogContent>
        </Dialog>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <KPI label={t("usersTotal")} value={stats.users_total || 0} />
        <KPI label={t("frozen")} value={stats.users_frozen || 0} accent="perf-red" />
        <KPI label={t("agent")} value={stats.users_by_role?.agent || 0} />
        <KPI label={t("supervisor") + " / " + t("qa")} value={`${stats.users_by_role?.supervisor || 0} / ${stats.users_by_role?.qa || 0}`} />
      </div>

      <Tabs defaultValue="users" className="grid-cell">
        <TabsList className="rounded-none border-b border-[var(--line)] bg-[#FAFAFA] w-full justify-start p-0 h-auto">
          <TabsTrigger value="users" className="rounded-none px-5 py-3 data-[state=active]:bg-white data-[state=active]:border-b-2 data-[state=active]:border-[var(--ink)]">{t("users")}</TabsTrigger>
          <TabsTrigger value="backups" className="rounded-none px-5 py-3 data-[state=active]:bg-white data-[state=active]:border-b-2 data-[state=active]:border-[var(--ink)]">{t("backups")}</TabsTrigger>
        </TabsList>

        <TabsContent value="users" className="p-5">
          <table className="w-full text-sm">
            <thead className="bg-[#FAFAFA] text-[11px] uppercase tracking-wider text-[var(--ink-soft)]">
              <tr><th className="text-start p-3">{t("name")}</th><th className="text-start p-3">{t("email")}</th><th className="text-start p-3">{t("role")}</th><th className="text-start p-3">{t("status")}</th><th className="text-end p-3">{t("actions")}</th></tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id} className="border-t border-[var(--line)]" data-testid={`user-${u.id}`}>
                  <td className="p-3 font-semibold">{u.name}</td>
                  <td className="p-3 text-[var(--ink-soft)]">{u.email}</td>
                  <td className="p-3"><span className="inline-block px-2 py-0.5 text-[11px] font-bold border border-[var(--line)] rounded-[3px] uppercase">{t(u.role)}</span></td>
                  <td className="p-3">{u.frozen ? <span className="text-[var(--accent-qa)] font-bold text-xs">{t("frozen")}</span> : <span className="text-[var(--perf-green)] font-bold text-xs">{t("active")}</span>}</td>
                  <td className="p-3 text-end space-x-1 rtl:space-x-reverse">
                    <Button size="sm" variant="outline" className="rounded-[4px]" onClick={() => toggleFreeze(u)} data-testid={`btn-freeze-${u.id}`}>
                      {u.frozen ? <><Sun size={14} className="me-1" />{t("unfreeze")}</> : <><Snowflake size={14} className="me-1" />{t("freeze")}</>}
                    </Button>
                    <Button size="sm" variant="outline" className="rounded-[4px]" onClick={() => { setOpenReset(u); setNewPwd(""); }} data-testid={`btn-reset-${u.id}`}><KeyRound size={14} className="me-1" />{t("resetPassword")}</Button>
                    <Button size="sm" variant="outline" className="rounded-[4px] border-[var(--accent-qa)] text-[var(--accent-qa)] hover:bg-red-50" onClick={() => deleteUser(u)} data-testid={`btn-delete-${u.id}`}><Trash2 size={14} className="me-1" />{t("delete")}</Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TabsContent>

        <TabsContent value="backups" className="p-5">
          <div className="border border-[var(--line)] rounded-[4px] p-6">
            <div className="flex items-center gap-3">
              <Database size={24} />
              <div className="flex-1">
                <div className="font-display text-lg font-bold">{t("backups")}</div>
                <div className="text-xs text-[var(--ink-soft)]">MongoDB collections: users, evaluations, violations, appeals, audit_logs.</div>
              </div>
              <Button className="rounded-[4px] bg-[var(--ink)] text-white" data-testid="btn-backup" onClick={() => toast.success(t("backupSimulated"))}>{t("backupNow")}</Button>
            </div>
          </div>
        </TabsContent>
      </Tabs>

      <Dialog open={!!openReset} onOpenChange={(o) => !o && setOpenReset(null)}>
        <DialogContent className="rounded-[4px]">
          <DialogHeader><DialogTitle className="font-display">{t("resetPassword")}</DialogTitle></DialogHeader>
          {openReset && <div className="space-y-3">
            <div className="text-sm">{openReset.name} — <span className="text-[var(--ink-soft)]">{openReset.email}</span></div>
            <div><Label className="text-xs font-bold uppercase tracking-wider">{t("password")}</Label><Input type="password" value={newPwd} onChange={(e) => setNewPwd(e.target.value)} className="rounded-[4px]" data-testid="reset-new-password" /></div>
          </div>}
          <DialogFooter><Button onClick={resetPwd} disabled={!newPwd} className="rounded-[4px] bg-[var(--ink)] text-white" data-testid="btn-submit-reset">{t("submit")}</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
