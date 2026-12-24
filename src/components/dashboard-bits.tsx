import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowRight } from "lucide-react";
import { cad, usd } from "@/lib/format";
import { shortMonth } from "@/lib/dashboard";
import { Card, PlanBadge, Tile, cn, type TileTone } from "./ui";

// Series colours: the first two validated default categorical slots (the same pair the finance chart uses).
export const SERIES_BLUE = "#257de0";
export const SERIES_ORANGE = "#f47230";

export const money = (v: number | null | undefined, currency: string) => (currency === "CAD" ? cad(v) : usd(v));

/** One dashboard box. The link in its header (and footer) goes to the page behind the numbers. */
export function Box({
  title, icon, tile = "violet", href, linkLabel, badge, children, className, footer,
}: {
  title: string; icon: ReactNode; tile?: TileTone; href: string; linkLabel: string; badge?: ReactNode;
  children: ReactNode; className?: string; footer?: ReactNode;
}) {
  return (
    <Card deco className={cn("flex min-w-0 flex-col", className)}>
      <div className="flex items-start justify-between gap-3 px-5 pt-5">
        <span className="flex min-w-0 items-center gap-2.5">
          <Tile tone={tile} size={34}>{icon}</Tile>
          <span className="truncate text-[15px] font-bold tracking-[-0.02em] text-ink">{title}</span>
        </span>
        <span className="flex shrink-0 flex-wrap items-center justify-end gap-x-2 gap-y-1">
          {badge && <span className="hidden sm:inline-flex">{badge}</span>}
          <Link href={href} aria-label={`${linkLabel} (${title})`} className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs font-semibold text-accent hover:bg-accent-soft/60">
            {linkLabel} <ArrowRight size={12} />
          </Link>
        </span>
      </div>
      <div className="flex flex-1 flex-col gap-3 px-5 pb-5 pt-4">{children}</div>
      {footer && <div className="border-t border-line px-5 py-3 text-[12px] text-muted">{footer}</div>}
    </Card>
  );
}

/** The headline number of a box. */
export function Big({ value, sub, tone }: { value: ReactNode; sub?: ReactNode; tone?: "danger" | "good" }) {
  return (
    <div>
      <div className={cn("tabular text-[32px] font-extrabold leading-none tracking-[-0.04em]", tone === "danger" ? "text-danger" : tone === "good" ? "text-good" : "text-ink")}>{value}</div>
      {sub && <div className="mt-1.5 text-[12.5px] text-muted">{sub}</div>}
    </div>
  );
}

/** A label and value on one line. `href` makes the value a link to the matching filtered page. */
export function Row({ label, value, href, tone }: { label: ReactNode; value: ReactNode; href?: string; tone?: "danger" | "good" | "muted" }) {
  const v = (
    <span className={cn("tabular text-[14px] font-bold", tone === "danger" ? "text-danger" : tone === "good" ? "text-good" : tone === "muted" ? "text-faint" : "text-ink")}>{value}</span>
  );
  return (
    <div className="flex items-baseline justify-between gap-3">
      <span className="text-[13px] text-muted">{label}</span>
      {href ? <Link href={href} className="hover:underline">{v}</Link> : v}
    </div>
  );
}

/**
 * Actual against plan for the period. With no actuals the plan shows on its own, clearly marked;
 * with no plan for the period it says so (unknown is never shown as zero).
 */
export function PlanLine({ plan, format, noPlanNote }: { plan: number | null; format: (v: number) => string; noPlanNote: string }) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-xl bg-plan-soft/50 px-3 py-2">
      <span className="flex items-center gap-2 text-[12px] text-muted">
        <PlanBadge /> {plan === null ? noPlanNote : "Target this period"}
      </span>
      {plan !== null && <span className="tabular text-[13px] font-bold text-plan">{format(plan)}</span>}
    </div>
  );
}

/** "No actuals yet" note for a box that is showing plan only. */
export function NoActuals({ children }: { children: ReactNode }) {
  return <p className="text-[12px] leading-relaxed text-faint">{children}</p>;
}

/**
 * Small bar chart: one series, one month per bar, zero-based, its own scale.
 * Hover a bar for its exact value; the same values are listed for screen readers.
 */
export function MiniBars({
  months, values, color, format, label, height = 96,
}: { months: string[]; values: (number | null)[]; color: string; format: (v: number) => string; label: string; height?: number }) {
  const max = Math.max(1, ...values.map((v) => v ?? 0));
  const W = 300;
  const top = 14;
  const bottom = 18;
  const plotH = height - top - bottom;
  const slot = W / months.length;
  const barW = Math.min(26, slot - 8);
  const lastIdx = values.length - 1;
  return (
    <figure className="m-0">
      <figcaption className="mb-1 flex items-center gap-1.5 text-[11.5px] font-medium text-muted">
        <span className="inline-block size-2.5 rounded-[3px]" style={{ background: color }} aria-hidden />
        {label}
      </figcaption>
      <svg viewBox={`0 0 ${W} ${height}`} className="block h-auto w-full" role="img" aria-label={`${label} by month`}>
        <line x1={0} x2={W} y1={top + plotH} y2={top + plotH} stroke="var(--color-line, #e7e5f0)" strokeWidth={1} />
        {months.map((m, i) => {
          const v = values[i];
          const h = v ? Math.max(2, (v / max) * plotH) : 0;
          const x = i * slot + (slot - barW) / 2;
          const y = top + plotH - h;
          return (
            <g key={m}>
              <rect x={i * slot} y={0} width={slot} height={height} fill="transparent">
                <title>{`${shortMonth(m)}: ${v === null ? "no data" : format(v)}`}</title>
              </rect>
              {h > 0 && <path d={`M${x},${y + h} V${y + Math.min(4, h)} Q${x},${y} ${x + Math.min(4, barW / 2)},${y} H${x + barW - Math.min(4, barW / 2)} Q${x + barW},${y} ${x + barW},${y + Math.min(4, h)} V${y + h} Z`} fill={color} pointerEvents="none" />}
              {i === lastIdx && v !== null && (
                <text x={x + barW / 2} y={y - 4} textAnchor="middle" fontSize={10} fontWeight={700} fill="var(--color-ink, #1c1838)">
                  {format(v)}
                </text>
              )}
              <text x={i * slot + slot / 2} y={height - 4} textAnchor="middle" fontSize={10} fill="var(--color-faint, #8b88a6)">
                {shortMonth(m)}
              </text>
            </g>
          );
        })}
      </svg>
      <ul className="sr-only">
        {months.map((m, i) => (
          <li key={m}>{`${shortMonth(m)}: ${values[i] === null ? "no data" : format(values[i] as number)}`}</li>
        ))}
      </ul>
    </figure>
  );
}
