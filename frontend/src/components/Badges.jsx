import React from "react";

export const perfClass = (score) => {
  if (score >= 90) return "perf-green";
  if (score >= 75) return "perf-yellow";
  return "perf-red";
};
export const perfBg = (score) => {
  if (score >= 90) return "bg-perf-green";
  if (score >= 75) return "bg-perf-yellow";
  return "bg-perf-red";
};

export const PerformanceBadge = ({ score, label }) => {
  const cls = perfBg(score);
  return (
    <span data-testid="perf-badge" className={`${cls} px-2 py-1 text-xs font-bold rounded-[3px] inline-flex items-center gap-1 tabular-nums`}>
      {label != null ? label : `${score}%`}
    </span>
  );
};

export const SourceBadge = ({ source, labelQA, labelSup }) => {
  if (source === "qa") {
    return (
      <span data-testid="src-qa" className="inline-flex items-center gap-2 px-2 py-1 text-xs font-bold border border-[var(--accent-qa)] text-[var(--accent-qa)] rounded-[3px]">
        <span className="dot bg-[var(--accent-qa)]"></span>{labelQA}
      </span>
    );
  }
  return (
    <span data-testid="src-sup" className="inline-flex items-center gap-2 px-2 py-1 text-xs font-bold border border-[var(--accent-sup)] text-[var(--accent-sup)] rounded-[3px]">
      <span className="dot bg-[var(--accent-sup)]"></span>{labelSup}
    </span>
  );
};

export const StatusPill = ({ status, t }) => {
  const map = {
    open: "bg-zinc-100 text-zinc-700 border-zinc-300",
    under_review: "bg-amber-100 text-amber-800 border-amber-300",
    appealed: "bg-amber-100 text-amber-800 border-amber-300",
    acknowledged: "bg-blue-50 text-blue-700 border-blue-200",
    resolved: "bg-green-50 text-green-700 border-green-300",
    dismissed: "bg-zinc-200 text-zinc-600 border-zinc-400 line-through",
    pending: "bg-amber-100 text-amber-800 border-amber-300",
    accepted: "bg-green-50 text-green-700 border-green-300",
    rejected: "bg-red-50 text-red-700 border-red-300",
  };
  return (
    <span className={`inline-block px-2 py-0.5 text-[11px] font-semibold border rounded-[3px] ${map[status] || "bg-zinc-100 border-zinc-200"}`}>
      {t(status)}
    </span>
  );
};

export const KPI = ({ label, value, hint, accent }) => (
  <div className="grid-cell p-5">
    <div className="text-[11px] uppercase tracking-[0.2em] text-[var(--ink-soft)] font-bold">{label}</div>
    <div className={`kpi-num mt-2 ${accent || ""}`} data-testid={`kpi-${label}`}>{value}</div>
    {hint && <div className="text-xs text-[var(--ink-soft)] mt-2">{hint}</div>}
  </div>
);
