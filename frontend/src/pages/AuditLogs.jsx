import React, { useEffect, useState } from "react";
import api from "../lib/api";
import { useAuth } from "../lib/AuthContext";
import { ScrollText } from "lucide-react";

export default function AuditLogs() {
  const { t } = useAuth();
  const [logs, setLogs] = useState([]);
  useEffect(() => { api.get("/audit-logs").then(({ data }) => setLogs(data)); }, []);

  const colorByAction = (a) => {
    if (a.includes("login") || a.includes("logout")) return "bg-zinc-100 text-zinc-700";
    if (a.includes("create")) return "bg-blue-50 text-blue-700";
    if (a.includes("update") || a.includes("acknowledge")) return "bg-amber-50 text-amber-700";
    if (a.includes("decide") || a.includes("reset")) return "bg-purple-50 text-purple-700";
    return "bg-zinc-50 text-zinc-700";
  };

  return (
    <div className="space-y-6" data-testid="audit-page">
      <h1 className="font-display text-3xl font-black flex items-center gap-2"><ScrollText size={28} />{t("auditLogs")}</h1>
      <div className="grid-cell overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-[#FAFAFA] text-[11px] uppercase tracking-wider text-[var(--ink-soft)]">
            <tr>
              <th className="text-start p-3">{t("date")}</th>
              <th className="text-start p-3">{t("user")}</th>
              <th className="text-start p-3">{t("action")}</th>
              <th className="text-start p-3">Entity</th>
              <th className="text-start p-3">{t("details")}</th>
            </tr>
          </thead>
          <tbody>
            {logs.map((l) => (
              <tr key={l.id} className="border-t border-[var(--line)]" data-testid={`log-${l.id}`}>
                <td className="p-3 text-xs text-[var(--ink-soft)] font-mono-tab">{(l.created_at || "").replace("T", " ").slice(0, 19)}</td>
                <td className="p-3">{l.user_name}</td>
                <td className="p-3"><span className={`px-2 py-0.5 text-[11px] font-semibold rounded-[3px] ${colorByAction(l.action)}`}>{l.action}</span></td>
                <td className="p-3 text-xs text-[var(--ink-soft)]">{l.entity_type}</td>
                <td className="p-3 text-xs text-[var(--ink-soft)] max-w-md truncate">{l.details ? JSON.stringify(l.details) : "—"}</td>
              </tr>
            ))}
            {logs.length === 0 && <tr><td colSpan="5" className="p-6 text-center text-[var(--ink-soft)]">{t("noData")}</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
