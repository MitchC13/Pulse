import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ChartColumn, Download } from "lucide-react";
import { requireMember } from "@/lib/auth";
import { defaultRange, fmtCell, reportByKey } from "@/lib/reports";
import { supabaseServer } from "@/lib/supabase/server";
import { shortDate, todayISO } from "@/lib/format";
import { ButtonLink, Card, CardHeader, Empty, Field, Notice, PageHeader, Segmented, inputClass } from "@/components/ui";

export const metadata: Metadata = { title: "Report" };

const isDate = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));

export default async function ReportPage({ params, searchParams }: PageProps<"/reports/[key]">) {
  const { key } = await params;
  const def = reportByKey(key);
  if (!def) notFound();
  await requireMember();
  const sp = await searchParams;
  const today = todayISO();
  const dflt = defaultRange(def.defaultDays, today);
  const from = isDate(sp.from) ? sp.from : dflt.from;
  const to = isDate(sp.to) ? sp.to : dflt.to;
  const supabase = await supabaseServer();
  const { data, error } = await supabase.rpc("pulse_report", { p_key: key, p_from: from, p_to: to });
  const result = (data ?? {}) as Record<string, unknown>;
  const presets = [
    { label: "30 days", ...defaultRange(30, today) },
    { label: "90 days", ...defaultRange(90, today) },
    { label: "Year to date", from: `${today.slice(0, 4)}-01-01`, to: today },
    { label: "12 months", ...defaultRange(365, today) },
  ];
  const q = (f: string, t: string) => `/reports/${key}?from=${f}&to=${t}`;

  return (
    <>
      <Link href="/reports" className="mb-3 inline-flex items-center gap-1.5 text-sm font-semibold text-muted hover:text-accent"><ArrowLeft size={14} /> Reports</Link>
      <PageHeader
        icon={<ChartColumn />}
        title={def.title}
        subtitle={def.summary}
        actions={!error ? <ButtonLink href={`/reports/${key}/export?from=${from}&to=${to}`} prefetch={false}><Download size={15} /> Download CSV</ButtonLink> : undefined}
      />
      <div className="mb-5 flex flex-wrap items-end gap-4">
        <Segmented label="Date range" items={presets.map((p) => ({ label: p.label, href: q(p.from, p.to), active: p.from === from && p.to === to }))} />
        <form className="flex flex-wrap items-end gap-2" action={`/reports/${key}`}>
          <Field label="From" htmlFor="r-from"><input id="r-from" name="from" type="date" defaultValue={from} className={inputClass} /></Field>
          <Field label="To" htmlFor="r-to"><input id="r-to" name="to" type="date" defaultValue={to} className={inputClass} /></Field>
          <button type="submit" className="h-10 rounded-xl border border-line bg-surface px-4 text-sm font-semibold text-ink hover:border-line-strong">Apply</button>
        </form>
      </div>
      <Notice tone="accent" title={`${shortDate(from)} – ${shortDate(to)}`}>
        <span className="block"><strong>Source:</strong> {def.source}</span>
        <span className="mt-1 block"><strong>How it&apos;s counted:</strong> {def.basis}</span>
      </Notice>

      {error ? (
        <div className="mt-6"><Notice tone="danger" title="Can't show this report">{error.message}</Notice></div>
      ) : (
        <div className="mt-6 space-y-6">
          {def.tables.map((t) => {
            const rows = (result[t.key] ?? []) as Record<string, unknown>[];
            const linkCol = t.cols.find((c) => c.key === "name")?.key ?? t.cols[0].key;
            return (
              <Card key={t.key}>
                <CardHeader title={t.title} subtitle={t.note ?? `${rows.length} row${rows.length === 1 ? "" : "s"}`} />
                {rows.length === 0 ? (
                  <Empty title="Nothing in this range" />
                ) : (
                  <div className="overflow-x-auto border-t border-line">
                    <table className="w-full min-w-[560px] text-sm">
                      <thead>
                        <tr className="text-left text-[11px] uppercase tracking-wide text-faint">
                          {t.cols.map((c, i) => (
                            <th key={c.key} className={`${i === 0 ? "pl-6" : ""} px-3 py-2 font-medium ${["int", "money", "rate"].includes(c.format) ? "text-right" : ""}`}>{c.label}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-line">
                        {rows.map((r, ri) => {
                          const href = t.link?.(r) ?? null;
                          return (
                            <tr key={ri}>
                              {t.cols.map((c, i) => (
                                <td key={c.key} className={`${i === 0 ? "pl-6" : ""} px-3 py-2 ${["int", "money", "rate"].includes(c.format) ? "tabular text-right" : ""}`}>
                                  {c.key === linkCol && href ? <Link href={href} className="font-medium hover:text-accent">{fmtCell(r, c)}</Link> : fmtCell(r, c)}
                                </td>
                              ))}
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </Card>
            );
          })}
          {key === "tech" && result.no_cost != null && (
            <p className="text-sm text-muted">{String(result.no_cost)} tool{result.no_cost === 1 ? " has" : "s have"} no cost entered yet. <Link href="/tech" className="text-accent hover:underline">Add them in Tech</Link></p>
          )}
        </div>
      )}
    </>
  );
}
