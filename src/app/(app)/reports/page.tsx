import type { Metadata } from "next";
import Link from "next/link";
import { ChartColumn, ChevronRight, Lock } from "lucide-react";
import { requireMember } from "@/lib/auth";
import { REPORTS, SHARE_ROLE_LABEL } from "@/lib/reports";
import { supabaseServer } from "@/lib/supabase/server";
import { Badge, Card, CardHeader, Notice, PageHeader } from "@/components/ui";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { hidden } from "@/components/ops-bits";
import { updateReportAccess } from "../ops-actions";

export const metadata: Metadata = { title: "Reports" };

export default async function ReportsPage() {
  const me = await requireMember();
  const supabase = await supabaseServer();
  const { data } = await supabase.from("pulse_report_access").select("report_key,roles");
  const access = new Map(((data ?? []) as { report_key: string; roles: string[] }[]).map((r) => [r.report_key, r.roles]));
  const canSee = (key: string) => me.is_founder || (access.get(key) ?? []).includes(me.role);
  const visible = REPORTS.filter((r) => canSee(r.key));
  const hiddenCount = REPORTS.length - visible.length;

  return (
    <>
      <PageHeader
        icon={<ChartColumn />}
        title="Reports"
        subtitle="Standard reports built from what's in PULSE. Each one says where its numbers come from and how they're counted, and can be downloaded as CSV."
      />
      {me.is_founder && me.aal !== "aal2" && (
        <div className="mb-5"><Notice tone="warn" title="Two-factor sign-in needed">Founders verify with two-factor before opening reports or changing who sees them.</Notice></div>
      )}
      <div className="grid gap-4 md:grid-cols-2">
        {visible.map((r) => {
          const roles = access.get(r.key) ?? [];
          return (
            <Card key={r.key}>
              <Link href={`/reports/${r.key}`} className="group block px-6 pt-5 pb-4">
                <div className="eyebrow text-faint">{r.area}</div>
                <div className="mt-1 flex items-center justify-between gap-2">
                  <span className="text-[16px] font-bold text-ink group-hover:text-accent">{r.title}</span>
                  <ChevronRight size={16} className="text-faint group-hover:text-accent" />
                </div>
                <p className="mt-1 text-sm text-muted">{r.summary}</p>
                <p className="mt-2 text-xs text-faint">Source: {r.source}</p>
              </Link>
              {me.is_founder && (
                <details className="border-t border-line px-6 py-3">
                  <summary className="cursor-pointer text-xs font-semibold text-muted">
                    Shared with: {roles.length ? roles.map((x) => SHARE_ROLE_LABEL[x as keyof typeof SHARE_ROLE_LABEL] ?? x).join(", ") : "founders only"}
                  </summary>
                  <ActionForm action={updateReportAccess} className="mt-3 space-y-3">
                    {hidden("report_key", r.key)}
                    <fieldset className="flex flex-wrap gap-x-4 gap-y-2">
                      <legend className="sr-only">Roles that can see {r.title}</legend>
                      {Object.entries(SHARE_ROLE_LABEL).map(([k, label]) => (
                        <label key={k} className="flex items-center gap-1.5 text-sm text-text">
                          <input type="checkbox" name={`role_${k}`} defaultChecked={roles.includes(k)} /> {label}
                        </label>
                      ))}
                    </fieldset>
                    <p className="text-xs text-faint">Sharing shows the totals in this report to that role. It doesn&apos;t open up the records underneath.</p>
                    <SubmitButton size="sm">Save sharing</SubmitButton>
                  </ActionForm>
                </details>
              )}
              {!me.is_founder && <div className="border-t border-line px-6 py-2.5"><Badge tone="accent">Shared with your role</Badge></div>}
            </Card>
          );
        })}
      </div>
      {hiddenCount > 0 && (
        <p className="mt-5 flex items-center gap-1.5 text-sm text-muted"><Lock size={13} /> {hiddenCount} more report{hiddenCount === 1 ? " is" : "s are"} kept to founders. A founder can share them with your role.</p>
      )}
      {!me.is_founder && visible.length === 0 && (
        <Card className="mt-4"><CardHeader title="No reports shared with your role yet" subtitle="A founder chooses which reports each role sees." /></Card>
      )}
    </>
  );
}
