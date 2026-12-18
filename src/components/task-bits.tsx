import Link from "next/link";
import { Link2 } from "lucide-react";
import type { TaskView } from "@/lib/data";
import { relativeDue } from "@/lib/format";
import { Avatar, Badge, BusinessBadge, FounderOnlyBadge, StateBadge, cn } from "./ui";

/** "Waiting on Q1-004, and 1 founder-only step": never names a task the reader can't see. */
export function waitingLabel(t: TaskView) {
  const parts = t.openDeps.map((d) => d.key ?? d.title.slice(0, 24));
  const hidden = t.hiddenBlockers?.open ?? 0;
  if (hidden) parts.push(`${hidden} founder-only ${hidden === 1 ? "step" : "steps"}`);
  return parts.join(", ");
}

const PRIORITY: Record<TaskView["priority"], { label: string; tone: "danger" | "warn" | "muted" } | null> = {
  critical: { label: "Critical", tone: "danger" },
  high: { label: "High", tone: "warn" },
  normal: null,
  low: { label: "Low", tone: "muted" },
};

export function TaskRow({ t, showOwner = true, compact }: { t: TaskView; showOwner?: boolean; compact?: boolean }) {
  const due = relativeDue(t.due_date);
  const finished = t.state === "done" || t.state === "cancelled";
  const p = PRIORITY[t.priority];
  return (
    <li>
      <Link
        href={`/tasks/${t.id}`}
        className={cn("group flex items-start gap-3 transition-colors hover:bg-accent-soft/40", compact ? "px-5 py-3" : "px-6 py-3.5")}
      >
        <span className={cn("mt-0.5 shrink-0 font-mono", compact ? "w-[48px]" : "w-[58px]", "text-[11px] font-medium text-plan/80")}>{t.key}</span>
        <span className="min-w-0 flex-1">
          <span className={cn("block text-[14px] font-medium leading-snug text-ink group-hover:text-accent", finished && "text-muted line-through decoration-line-strong")}>
            {t.title}
          </span>
          {compact && (
            <span className="mt-1 flex flex-wrap items-center gap-1.5">
              <StateBadge state={t.state} waiting={t.waiting} />
              {!finished && <span className={cn("text-[11px]", due.tone === "danger" ? "font-medium text-danger" : due.tone === "warn" ? "text-warn" : "text-faint")}>{due.label}</span>}
            </span>
          )}
          {!compact && (
            <span className="mt-1.5 flex flex-wrap items-center gap-1.5">
              <StateBadge state={t.state} waiting={t.waiting} />
              {p && <Badge tone={p.tone}>{p.label}</Badge>}
              <BusinessBadge id={t.business_id ?? t.project?.business_id} />
              {t.milestone && <Badge tone="muted">{t.milestone.key}</Badge>}
              {t.restricted && <FounderOnlyBadge />}
              {t.waiting && (
                <span className="inline-flex items-center gap-1 text-[11px] text-warn">
                  <Link2 size={12} /> Waiting on {waitingLabel(t)}
                </span>
              )}
              {t.state === "blocked" && t.blocked_reason && <span className="truncate text-[11px] text-danger">{t.blocked_reason}</span>}
            </span>
          )}
        </span>
        {!compact && !finished && (
          <span
            className={cn(
              "shrink-0 whitespace-nowrap pt-0.5 text-xs",
              due.tone === "danger" ? "font-medium text-danger" : due.tone === "warn" ? "text-warn" : "text-faint",
            )}
          >
            {due.label}
          </span>
        )}
        {showOwner && (
          <span className="shrink-0" title={t.owner?.name ?? "Unassigned"}>
            <Avatar name={t.owner?.name ?? "?"} size={22} />
          </span>
        )}
      </Link>
    </li>
  );
}

export function TaskList({ tasks, empty, showOwner, compact }: { tasks: TaskView[]; empty?: React.ReactNode; showOwner?: boolean; compact?: boolean }) {
  if (!tasks.length) return <div className="px-5 py-8 text-center text-sm text-muted">{empty ?? "Nothing here."}</div>;
  return (
    <ul className="divide-y divide-line border-t border-line">
      {tasks.map((t) => (
        <TaskRow key={t.id} t={t} showOwner={showOwner} compact={compact} />
      ))}
    </ul>
  );
}

export function ProgressBar({ value, tone = "accent", className }: { value: number; tone?: "accent" | "good" | "warn" | "danger"; className?: string }) {
  const pctv = Math.max(0, Math.min(1, value)) * 100;
  const color = { accent: "bg-brand", good: "bg-good", warn: "bg-warn", danger: "bg-danger" }[tone];
  return (
    <div className={cn("h-2 w-full overflow-hidden rounded-full bg-[#efedf8]", className)} role="progressbar" aria-valuenow={Math.round(pctv)} aria-valuemin={0} aria-valuemax={100}>
      <div className={cn("h-full rounded-full", color)} style={{ width: `${pctv}%` }} />
    </div>
  );
}

/** Sort: overdue first, then due date, then key. */
export function byUrgency(a: TaskView, b: TaskView) {
  if (a.overdue !== b.overdue) return a.overdue ? -1 : 1;
  const ad = a.due_date ?? "9999", bd = b.due_date ?? "9999";
  if (ad !== bd) return ad < bd ? -1 : 1;
  return (a.key ?? "").localeCompare(b.key ?? "");
}
