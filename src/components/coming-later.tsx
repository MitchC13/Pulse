import Link from "next/link";
import { Lock } from "lucide-react";
import { Badge, Card, PageHeader } from "./ui";

export interface Area {
  title: string;
  summary: string;
  stage: string;
  why: string;
  features: string[];
  needs: string[];
  today?: { label: string; href: string }[];
}

/** An honest placeholder: what this area will do, when, and what it's waiting on. No fake data. */
export function ComingLater({ area }: { area: Area }) {
  return (
    <>
      <PageHeader title={area.title} subtitle={area.summary} actions={<Badge tone="plan">{area.stage}</Badge>} />
      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="p-6 lg:col-span-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-text">
            <Lock size={15} className="text-faint" /> Not switched on yet
          </div>
          <p className="mt-2 text-sm text-muted">{area.why}</p>
          <div className="mt-6 text-[11px] font-medium uppercase tracking-wide text-faint">What it will do</div>
          <ul className="mt-2 space-y-2">
            {area.features.map((f) => (
              <li key={f} className="flex gap-2.5 text-sm text-text">
                <span className="mt-2 size-1.5 shrink-0 rounded-full bg-plan" /> {f}
              </li>
            ))}
          </ul>
        </Card>
        <div className="space-y-6">
          <Card className="p-6">
            <div className="text-[11px] font-medium uppercase tracking-wide text-faint">Waiting on</div>
            <ul className="mt-2 space-y-2">
              {area.needs.map((n) => (
                <li key={n} className="flex gap-2.5 text-[13px] text-text">
                  <span className="mt-1.5 size-2 shrink-0 rounded-full border border-line-strong" /> {n}
                </li>
              ))}
            </ul>
          </Card>
          {area.today && (
            <Card className="p-6">
              <div className="text-[11px] font-medium uppercase tracking-wide text-faint">Use today</div>
              <ul className="mt-2 space-y-1.5">
                {area.today.map((t) => (
                  <li key={t.href}>
                    <Link href={t.href} className="text-[13px] font-medium text-accent hover:underline">{t.label}</Link>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
