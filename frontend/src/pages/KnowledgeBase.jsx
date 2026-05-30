import React, { useEffect, useState } from "react";
import api, { formatErr } from "../lib/api";
import { useAuth } from "../lib/AuthContext";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Textarea } from "../components/ui/textarea";
import { Label } from "../components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter } from "../components/ui/dialog";
import { BookOpen, Plus } from "lucide-react";
import { toast } from "sonner";

export default function KnowledgeBase() {
  const { t, user } = useAuth();
  const [items, setItems] = useState([]);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ title: "", content: "", category: "" });
  const canAdd = ["qa", "supervisor", "it"].includes(user?.role);

  const load = async () => { const { data } = await api.get("/knowledge"); setItems(data); };
  useEffect(() => { load(); }, []);

  const add = async () => {
    try { await api.post("/knowledge", form); toast.success(t("submit")); setOpen(false); setForm({ title: "", content: "", category: "" }); load(); }
    catch (e) { toast.error(formatErr(e)); }
  };

  return (
    <div className="space-y-6" data-testid="kb-page">
      <div className="flex items-center justify-between">
        <h1 className="font-display text-3xl font-black flex items-center gap-2"><BookOpen size={28} /> {t("knowledgeBase")}</h1>
        {canAdd && (
          <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild><Button className="rounded-[4px] bg-[var(--ink)] text-white"><Plus size={14} className="me-1" />{t("add")}</Button></DialogTrigger>
            <DialogContent className="rounded-[4px]">
              <DialogHeader><DialogTitle className="font-display">{t("add")}</DialogTitle></DialogHeader>
              <div className="space-y-3">
                <div><Label className="text-xs font-bold uppercase tracking-wider">{t("title")}</Label><Input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} className="rounded-[4px]" /></div>
                <div><Label className="text-xs font-bold uppercase tracking-wider">{t("category")}</Label><Input value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} className="rounded-[4px]" /></div>
                <div><Label className="text-xs font-bold uppercase tracking-wider">{t("content")}</Label><Textarea value={form.content} onChange={(e) => setForm({ ...form, content: e.target.value })} className="rounded-[4px]" rows={6} /></div>
              </div>
              <DialogFooter><Button onClick={add} className="rounded-[4px] bg-[var(--ink)] text-white">{t("submit")}</Button></DialogFooter>
            </DialogContent>
          </Dialog>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {items.map((k) => (
          <article key={k.id} className="border border-[var(--line)] bg-white rounded-[4px] p-5 hover:border-[var(--ink)] transition-colors" data-testid={`kb-${k.id}`}>
            <div className="text-[11px] uppercase tracking-[0.2em] text-[var(--ink-soft)] font-bold">{k.category}</div>
            <h3 className="font-display text-lg font-bold mt-1">{k.title}</h3>
            <p className="text-sm text-[var(--ink-soft)] mt-2 leading-relaxed">{k.content}</p>
            <div className="text-[11px] text-[var(--ink-soft)] mt-4 pt-3 border-t border-[var(--line)]">— {k.author_name}</div>
          </article>
        ))}
        {items.length === 0 && <div className="text-[var(--ink-soft)]">{t("noData")}</div>}
      </div>
    </div>
  );
}
