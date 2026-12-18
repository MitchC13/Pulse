import clsx from "clsx";
import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";

export function cn(...c: Parameters<typeof clsx>) {
  return clsx(...c);
}

export function PageHeader({ title, subtitle, actions, eyebrow }: { title: string; subtitle?: ReactNode; actions?: ReactNode; eyebrow?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        {eyebrow && <div className="mb-1 text-xs font-medium uppercase tracking-wide text-faint">{eyebrow}</div>}
        <h1 className="text-[22px] font-semibold tracking-tight text-text">{title}</h1>
        {subtitle && <p className="mt-1 max-w-3xl text-sm text-muted">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Card({ className, children, ...rest }: ComponentProps<"section">) {
  return (
    <section className={cn("rounded-[var(--radius-card)] border border-line bg-surface shadow-[var(--shadow-card)]", className)} {...rest}>
      {children}
    </section>
  );
}

export function CardHeader({ title, subtitle, action, className }: { title: ReactNode; subtitle?: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={cn("flex items-start justify-between gap-3 border-b border-line px-5 py-3.5", className)}>
      <div className="min-w-0">
        <h2 className="text-sm font-semibold text-text">{title}</h2>
        {subtitle && <p className="mt-0.5 text-xs text-muted">{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}

type Tone = "neutral" | "good" | "warn" | "danger" | "accent" | "plan" | "tld" | "agency" | "conquer" | "shared" | "muted";
const toneClass: Record<Tone, string> = {
  neutral: "bg-shared-soft text-ink-3",
  muted: "bg-canvas text-muted",
  good: "bg-good-soft text-good",
  warn: "bg-warn-soft text-warn",
  danger: "bg-danger-soft text-danger",
  accent: "bg-accent-soft text-accent",
  plan: "bg-plan-soft text-plan",
  tld: "bg-tld-soft text-tld",
  agency: "bg-agency-soft text-agency",
  conquer: "bg-conquer-soft text-conquer",
  shared: "bg-shared-soft text-shared",
};

export function Badge({ tone = "neutral", children, className, title }: { tone?: Tone; children: ReactNode; className?: string; title?: string }) {
  return (
    <span title={title} className={cn("inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium leading-4", toneClass[tone], className)}>
      {children}
    </span>
  );
}

export function PlanBadge() {
  return (
    <Badge tone="plan" title="Forecast / target. Not an actual result.">
      PLAN
    </Badge>
  );
}

const businessTone: Record<string, Tone> = { TLD: "tld", AGENCY: "agency", CONQUER: "conquer", SHARED: "shared" };
const businessShort: Record<string, string> = { TLD: "TLD", AGENCY: "Agency", CONQUER: "Conquer", SHARED: "Shared" };
export function BusinessBadge({ id }: { id: string | null | undefined }) {
  if (!id) return null;
  return <Badge tone={businessTone[id] ?? "neutral"}>{businessShort[id] ?? id}</Badge>;
}

export const BUSINESS_COLOR: Record<string, string> = { TLD: "#603BA5", AGENCY: "#177753", CONQUER: "#236AA0", SHARED: "#5B6478" };

export type TaskState = "planned" | "in_progress" | "blocked" | "done" | "cancelled";
export const STATE_META: Record<TaskState, { label: string; tone: Tone }> = {
  planned: { label: "Planned", tone: "neutral" },
  in_progress: { label: "In progress", tone: "accent" },
  blocked: { label: "Blocked", tone: "danger" },
  done: { label: "Done", tone: "good" },
  cancelled: { label: "Cancelled", tone: "muted" },
};
export function StateBadge({ state, waiting }: { state: TaskState; waiting?: boolean }) {
  if (waiting && state === "planned") return <Badge tone="warn" title="Waiting on unfinished dependencies">Waiting</Badge>;
  const m = STATE_META[state];
  return <Badge tone={m.tone}>{m.label}</Badge>;
}

const btn = {
  primary: "bg-ink text-white hover:bg-ink-2 disabled:bg-ink/50",
  secondary: "border border-line-strong bg-surface text-text hover:bg-canvas disabled:text-faint",
  ghost: "text-muted hover:bg-canvas hover:text-text",
  danger: "bg-danger text-white hover:bg-danger/90 disabled:bg-danger/50",
  good: "bg-good text-white hover:bg-good/90 disabled:bg-good/50",
};
export function buttonClass(variant: keyof typeof btn = "secondary", size: "sm" | "md" = "md") {
  return cn(
    "inline-flex items-center justify-center gap-1.5 rounded-lg font-medium transition-colors disabled:cursor-not-allowed",
    size === "sm" ? "h-8 px-3 text-xs" : "h-9 px-3.5 text-sm",
    btn[variant],
  );
}
export function Button({ variant = "secondary", size = "md", className, ...rest }: ComponentProps<"button"> & { variant?: keyof typeof btn; size?: "sm" | "md" }) {
  return <button className={cn(buttonClass(variant, size), className)} {...rest} />;
}
export function ButtonLink({ variant = "secondary", size = "md", className, ...rest }: ComponentProps<typeof Link> & { variant?: keyof typeof btn; size?: "sm" | "md" }) {
  return <Link className={cn(buttonClass(variant, size), className)} {...rest} />;
}

export function Stat({ label, value, sub, badge, href, tone }: { label: string; value: ReactNode; sub?: ReactNode; badge?: ReactNode; href?: string; tone?: "danger" | "good" }) {
  const inner = (
    <div className="flex h-full flex-col justify-between gap-2 p-4">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-muted">{label}</span>
        {badge}
      </div>
      <div className={cn("tabular text-2xl font-semibold tracking-tight", tone === "danger" ? "text-danger" : tone === "good" ? "text-good" : "text-text")}>{value}</div>
      {sub && <div className="text-xs text-muted">{sub}</div>}
    </div>
  );
  return (
    <Card className={cn("min-h-[112px]", href && "transition-shadow hover:shadow-[var(--shadow-pop)]")}>
      {href ? (
        <Link href={href} className="block h-full rounded-[var(--radius-card)]">
          {inner}
        </Link>
      ) : (
        inner
      )}
    </Card>
  );
}

export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 px-6 py-10 text-center">
      <div className="text-sm font-medium text-text">{title}</div>
      {children && <div className="max-w-md text-sm text-muted">{children}</div>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

export function Avatar({ name, size = 24 }: { name: string | null | undefined; size?: number }) {
  const initial = (name ?? "?").slice(0, 1).toUpperCase();
  const palette = ["#603BA5", "#177753", "#236AA0", "#a15c07", "#b42318", "#4f46e5"];
  const color = palette[(name ?? "").split("").reduce((a, c) => a + c.charCodeAt(0), 0) % palette.length];
  return (
    <span
      aria-hidden
      className="inline-flex shrink-0 items-center justify-center rounded-full font-semibold text-white"
      style={{ width: size, height: size, fontSize: size * 0.45, background: color }}
    >
      {initial}
    </span>
  );
}

export function Notice({ tone = "warn", children, title }: { tone?: "warn" | "danger" | "plan" | "accent" | "good"; title?: string; children: ReactNode }) {
  const c = {
    warn: "border-warn/25 bg-warn-soft text-warn",
    danger: "border-danger/25 bg-danger-soft text-danger",
    plan: "border-plan/25 bg-plan-soft text-plan",
    accent: "border-accent/25 bg-accent-soft text-accent",
    good: "border-good/25 bg-good-soft text-good",
  }[tone];
  return (
    <div role="note" className={cn("rounded-lg border px-4 py-3 text-sm", c)}>
      {title && <div className="font-semibold">{title}</div>}
      <div className={cn(title && "mt-0.5", "opacity-90")}>{children}</div>
    </div>
  );
}

export function Field({ label, hint, children, htmlFor }: { label: string; hint?: ReactNode; children: ReactNode; htmlFor?: string }) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={htmlFor} className="block text-xs font-medium text-ink-3">
        {label}
      </label>
      {children}
      {hint && <p className="text-xs text-faint">{hint}</p>}
    </div>
  );
}

export const inputClass =
  "block w-full rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-text placeholder:text-faint focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20 disabled:bg-canvas";
