import React, { useEffect, useState } from "react";
import api from "../lib/api";
import { useAuth } from "../lib/AuthContext";
import { PerformanceBadge } from "../components/Badges";
import { Users } from "lucide-react";

export default function TeamPage() {
  const { t, user } = useAuth();
  const [team, setTeam] = useState([]);
  const [vios, setVios] = useState([]);
  const [evals, setEvals] = useState([]);

  useEffect(() => {
    (async () => {
      const [u, v, e] = await Promise.all([api.get("/users"), api.get("/violations"), api.get("/evaluations")]);
      setTeam(u.data.filter((m) => m.supervisor_id === user.id));
      setVios(v.data); setEvals(e.data);
    })();
  }, [user]);

  return (
    <div className="space-y-6" data-testid="team-page">
      <h1 className="font-display text-3xl font-black flex items-center gap-2"><Users size={28} />{t("teamMembers")}</h1>
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {team.length === 0 && <div className="text-[var(--ink-soft)]">{t("noData")}</div>}
        {team.map((m) => {
          const mvios = vios.filter((v) => v.agent_id === m.id);
          const mevs = evals.filter((e) => e.agent_id === m.id);
          const avg = mevs.length ? Math.round((mevs.reduce((s, e) => s + (e.total || 0), 0) / mevs.length) * 10) / 10 : 0;
          return (
            <div key={m.id} className="border border-[var(--line)] bg-white rounded-[4px] p-5" data-testid={`team-${m.id}`}>
              <div className="flex items-center justify-between mb-3">
                <div>
                  <div className="font-display text-lg font-bold">{m.name}</div>
                  <div className="text-xs text-[var(--ink-soft)]">{m.email}</div>
                </div>
                <PerformanceBadge score={avg} />
              </div>
              <div className="grid grid-cols-3 gap-2 text-xs">
                <div className="border border-[var(--line)] rounded-[3px] p-2 text-center">
                  <div className="text-[10px] uppercase tracking-wider text-[var(--ink-soft)] font-bold">{t("violations")}</div>
                  <div className="font-display text-xl font-bold mt-1">{mvios.length}</div>
                </div>
                <div className="border border-[var(--line)] rounded-[3px] p-2 text-center">
                  <div className="text-[10px] uppercase tracking-wider text-[var(--ink-soft)] font-bold">{t("evaluations")}</div>
                  <div className="font-display text-xl font-bold mt-1">{mevs.length}</div>
                </div>
                <div className="border border-[var(--line)] rounded-[3px] p-2 text-center">
                  <div className="text-[10px] uppercase tracking-wider text-[var(--ink-soft)] font-bold">{t("under_review")}</div>
                  <div className="font-display text-xl font-bold mt-1 text-amber-700">{mvios.filter((v) => v.status === "under_review").length}</div>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
