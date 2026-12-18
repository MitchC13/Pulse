import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { requireFounder } from "@/lib/auth";
import { getScenarios } from "@/lib/scenarios";
import { supabaseServer } from "@/lib/supabase/server";
import { dateTime } from "@/lib/format";
import { Card, CardHeader, Field, inputClass } from "@/components/ui";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { snapshotScenario } from "../../../actions";
import { ScenarioEditor } from "./scenario-editor";

export const metadata: Metadata = { title: "Scenario" };

export default async function ScenarioPage({ params, searchParams }: PageProps<"/finance/scenarios/[id]">) {
  await requireFounder();
  const { id } = await params;
  const sp = await searchParams;
  const scenarios = await getScenarios();
  const base = scenarios.find((s) => s.kind === "base");
  if (!base) notFound();

  const isNew = id === "new";
  const source = isNew ? scenarios.find((s) => s.id === sp.from) ?? base : scenarios.find((s) => s.id === id);
  if (!source) notFound();

  const supabase = await supabaseServer();
  const { data: snaps } = isNew
    ? { data: [] }
    : await supabase.from("pulse_scenario_snapshots").select("id,label,calc_version,created_at").eq("scenario_id", source.id).order("created_at", { ascending: false });

  return (
    <>
      <Link href="/finance" className="mb-4 inline-flex items-center gap-1 text-xs text-muted hover:text-text">
        <ChevronLeft size={14} /> Finance
      </Link>
      <ScenarioEditor
        key={isNew ? `new-${source.id}` : source.id}
        initial={{
          id: isNew ? null : source.id,
          based_on: isNew ? source.id : source.based_on,
          name: isNew ? `${source.name} (copy)` : source.name,
          kind: isNew ? "custom" : source.kind,
          notes: isNew ? "" : source.notes ?? "",
          assumptions: source.assumptions,
          months: source.months,
        }}
        readOnly={!isNew && (source.kind === "base" || source.status === "locked")}
        base={{ id: base.id, name: base.name, assumptions: base.assumptions, months: base.months }}
      />

      {!isNew && (
        <Card className="mt-6">
          <CardHeader title="Snapshots" subtitle="Freezes the saved inputs and the computed outputs. Saved changes in the editor first." />
          <div className="grid gap-6 p-5 md:grid-cols-[320px_1fr]">
            <ActionForm action={snapshotScenario} resetOnSuccess>
              <input type="hidden" name="scenario_id" value={source.id} />
              <Field label="Label" htmlFor="label">
                <input id="label" name="label" required maxLength={120} placeholder="e.g. Board pack, Jan 2027" className={inputClass} />
              </Field>
              <SubmitButton size="sm">Save snapshot</SubmitButton>
            </ActionForm>
            <ul className="divide-y divide-line border-t border-line text-[13px]">
              {(snaps ?? []).map((s) => (
                <li key={s.id} className="flex justify-between gap-3 py-2">
                  <span className="font-medium">{s.label}</span>
                  <span className="text-xs text-faint">{dateTime(s.created_at)} · {s.calc_version}</span>
                </li>
              ))}
              {!snaps?.length && <li className="py-2 text-sm text-muted">No snapshots yet.</li>}
            </ul>
          </div>
        </Card>
      )}
    </>
  );
}
