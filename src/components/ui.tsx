import clsx from "clsx";
import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";

export function cn(...c: Parameters<typeof clsx>) {
  return clsx(...c);
}

/**
 * Big display heading. `accent` renders in the brand gradient; a gradient period closes the title.
 * e.g. title="Hello," accent="Mitch"  →  Hello, Mitch.
 */
export function PageHeader({
  title, accent, subtitle, actions, eyebrow, icon, period = true,
}: { title: string; accent?: string; subtitle?: ReactNode; actions?: ReactNode; eyebrow?: ReactNode; icon?: ReactNode; period?: boolean }) {
  return (
    <div className="mb-8 flex flex-wrap items-end justify-between gap-5">
      <div className="flex min-w-0 items-start gap-4">
        {icon && <span className="tile tile-violet mt-1 size-14 rounded-2xl [&>svg]:size-6">{icon}</span>}
        <div className="min-w-0">
          {eyebrow && <div className="eyebrow mb-2 text-plan">{eyebrow}</div>}
          <h1 className="text-[34px] font-extrabold leading-[1.05] tracking-[-0.035em] text-ink sm:text-[44px]">
            {title}
            {accent && <> <span className="text-brand">{accent}</span></>}
            {period && <span className="text-brand">.</span>}
          </h1>
          {subtitle && <p className="mt-2.5 max-w-3xl text-[15px] leading-relaxed text-muted">{subtitle}</p>}
        </div>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Card({ className, children, deco, ...rest }: ComponentProps<"section"> & { deco?: boolean }) {
  return (
    <section className={cn("rounded-[var(--radius-card)] border border-line bg-surface shadow-[var(--shadow-card)]", deco && "deco", className)} {...rest}>
      {children}
    </section>
  );
}

export function CardHeader({
  title, subtitle, action, className, icon, tile = "violet",
}: { title: ReactNode; subtitle?: ReactNode; action?: ReactNode; className?: string; icon?: ReactNode; tile?: TileTone }) {
  return (
    <div className={cn("flex items-start justify-between gap-3 px-6 pb-3 pt-5", className)}>
      <div className="flex min-w-0 items-center gap-3">
        {icon && <Tile tone={tile} size={36}>{icon}</Tile>}
        <div className="min-w-0">
          <h2 className="text-[17px] font-bold tracking-[-0.02em] text-ink">{title}</h2>
          {subtitle && <p className="mt-0.5 text-[13px] text-muted">{subtitle}</p>}
        </div>
      </div>
      {action}
    </div>
  );
}

export type TileTone = "blue" | "violet" | "pink" | "orange" | "green" | "soft";
export function Tile({ tone = "violet", size = 36, children, className }: { tone?: TileTone; size?: number; children: ReactNode; className?: string }) {
  return (
    <span className={cn("tile", `tile-${tone}`, className)} style={{ width: size, height: size, borderRadius: Math.round(size * 0.3) }}>
      {children}
    </span>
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
    <span title={title} className={cn("inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold leading-4", toneClass[tone], className)}>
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

const businessTone: Record<string, Tone> = { TLD: "tld", AGENCY: "agency", CONQUER: "conquer", SHARED: "shared", BRAND: "shared" };
const businessShort: Record<string, string> = { TLD: "TLD", AGENCY: "Agency", CONQUER: "Conquer", SHARED: "Shared", BRAND: "Brand" };
export function BusinessBadge({ id }: { id: string | null | undefined }) {
  if (!id) return null;
  return <Badge tone={businessTone[id] ?? "neutral"}>{businessShort[id] ?? id}</Badge>;
}

export const BUSINESS_COLOR: Record<string, string> = { TLD: "#7c4ddb", AGENCY: "#12916a", CONQUER: "#2f6fe4", SHARED: "#64627e", BRAND: "#b07a1e" };

/** Marks a record only founders can see. */
export function FounderOnlyBadge() {
  return (
    <Badge tone="plan" title="Only Mitch and Olivia (signed in with two-factor) can see this">
      Founder-only
    </Badge>
  );
}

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
  primary: "bg-brand text-white glow hover:brightness-110 disabled:opacity-50 disabled:shadow-none",
  secondary: "border border-line-strong bg-surface text-text shadow-[0_1px_2px_rgb(40_30_110/0.05)] hover:border-accent/40 hover:bg-accent-soft/40 disabled:text-faint",
  ghost: "text-muted hover:bg-accent-soft/60 hover:text-text",
  danger: "bg-danger text-white hover:bg-danger/90 disabled:bg-danger/50",
  good: "bg-good text-white hover:bg-good/90 disabled:bg-good/50",
};
export function buttonClass(variant: keyof typeof btn = "secondary", size: "sm" | "md" = "md") {
  return cn(
    "inline-flex items-center justify-center gap-1.5 rounded-full font-semibold transition-all disabled:cursor-not-allowed",
    size === "sm" ? "h-8 px-3.5 text-xs" : "h-10 px-5 text-sm",
    btn[variant],
  );
}
export function Button({ variant = "secondary", size = "md", className, ...rest }: ComponentProps<"button"> & { variant?: keyof typeof btn; size?: "sm" | "md" }) {
  return <button className={cn(buttonClass(variant, size), className)} {...rest} />;
}
export function ButtonLink({ variant = "secondary", size = "md", className, ...rest }: ComponentProps<typeof Link> & { variant?: keyof typeof btn; size?: "sm" | "md" }) {
  return <Link className={cn(buttonClass(variant, size), className)} {...rest} />;
}

export function Stat({
  label, value, sub, badge, href, tone, icon, tile = "violet",
}: { label: string; value: ReactNode; sub?: ReactNode; badge?: ReactNode; href?: string; tone?: "danger" | "good"; icon?: ReactNode; tile?: TileTone }) {
  const inner = (
    <div className="flex h-full flex-col gap-4 p-5">
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-2.5">
          {icon && <Tile tone={tile} size={34}>{icon}</Tile>}
          <span className="text-[14px] font-semibold text-ink">{label}</span>
        </span>
        {badge}
      </div>
      <div className={cn("tabular text-[34px] font-extrabold leading-none tracking-[-0.04em]", tone === "danger" ? "text-danger" : tone === "good" ? "text-good" : "text-ink")}>{value}</div>
      {sub && <div className="text-[12.5px] text-muted">{sub}</div>}
    </div>
  );
  return (
    <Card deco className={cn("min-h-[150px]", href && "transition-all hover:-translate-y-0.5 hover:shadow-[var(--shadow-pop)]")}>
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
  const palette = ["#7c4ddb", "#12916a", "#2f6fe4", "#e0459a", "#f2672e", "#4f5bf7"];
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
    <div role="note" className={cn("rounded-2xl border px-4 py-3 text-sm", c)}>
      {title && <div className="font-semibold">{title}</div>}
      <div className={cn(title && "mt-0.5", "opacity-90")}>{children}</div>
    </div>
  );
}

export function Field({ label, hint, children, htmlFor }: { label: string; hint?: ReactNode; children: ReactNode; htmlFor?: string }) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={htmlFor} className="block text-xs font-semibold text-ink-3">
        {label}
      </label>
      {children}
      {hint && <p className="text-xs text-faint">{hint}</p>}
    </div>
  );
}

export const inputClass =
  "block w-full rounded-xl border border-line-strong bg-surface px-3.5 py-2.5 text-sm text-text placeholder:text-faint focus:border-accent focus:outline-none focus:ring-4 focus:ring-accent/15 disabled:bg-canvas";

/** Pill-style switcher of links (filters, tabs). */
export function Segmented({ items, label }: { items: { label: string; href: string; active: boolean; count?: number }[]; label?: string }) {
  return (
    <nav aria-label={label} className="inline-flex max-w-full overflow-x-auto rounded-full border border-line bg-[#efedf8] p-1">
      {items.map((i) => (
        <Link
          key={i.label}
          href={i.href}
          aria-current={i.active ? "page" : undefined}
          className={cn("whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-semibold transition-all", i.active ? "bg-surface text-ink shadow-[var(--shadow-card)]" : "text-muted hover:text-ink")}
        >
          {i.label}
          {i.count !== undefined && <span className="ml-1.5 tabular text-faint">{i.count}</span>}
        </Link>
      ))}
    </nav>
  );
}
