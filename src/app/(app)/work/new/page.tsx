import { Plus } from "lucide-react";
import type { Metadata } from "next";
import { requireMember } from "@/lib/auth";
import { getBusinesses, getOffers, getWorkGraph } from "@/lib/data";
import { Card, Field, PageHeader, inputClass } from "@/components/ui";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { createTask } from "../../actions";

export const metadata: Metadata = { title: "New task" };

export default async function NewTaskPage({ searchParams }: PageProps<"/work/new">) {
  const me = await requireMember();
  const sp = await searchParams;
  const [{ projects, milestones, people }, businesses, { offers }] = await Promise.all([getWorkGraph(), getBusinesses(), getOffers()]);
  const pre = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : "");
  return (
    <>
      <PageHeader icon={<Plus />}
        title="New task" subtitle="Link it to a project and milestone so it shows up in the roadmap and the right dashboards." />
      <Card className="max-w-3xl p-6">
        <ActionForm action={createTask} className="space-y-5">
          <Field label="Title" htmlFor="title">
            <input id="title" name="title" required maxLength={300} className={inputClass} placeholder="What needs to happen?" />
          </Field>
          <Field label="Description" htmlFor="description" hint="Definition of done: what evidence will prove it's finished?">
            <textarea id="description" name="description" rows={4} className={inputClass} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Owner" htmlFor="owner_person_id" hint={me.is_founder ? undefined : "Only founders can assign tasks to someone else."}>
              <select id="owner_person_id" name="owner_person_id" defaultValue={me.person_id} disabled={!me.is_founder} className={inputClass}>
                {people
                  .filter((p) => p.status !== "revoked")
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
              </select>
            </Field>
            <Field label="Due date" htmlFor="due_date">
              <input id="due_date" name="due_date" type="date" className={inputClass} />
            </Field>
            <Field label="Project" htmlFor="project_id">
              <select id="project_id" name="project_id" defaultValue={pre("project")} className={inputClass}>
                <option value="">None</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Milestone" htmlFor="milestone_id">
              <select id="milestone_id" name="milestone_id" defaultValue={pre("milestone")} className={inputClass}>
                <option value="">None</option>
                {milestones.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.key} · {m.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Business" htmlFor="business_id">
              <select id="business_id" name="business_id" className={inputClass}>
                <option value="">From project</option>
                {businesses.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Offer" htmlFor="offer_id">
              <select id="offer_id" name="offer_id" defaultValue={pre("offer")} className={inputClass}>
                <option value="">None</option>
                {offers.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Priority" htmlFor="priority">
              <select id="priority" name="priority" defaultValue="normal" className={inputClass}>
                <option value="low">Low</option>
                <option value="normal">Normal</option>
                <option value="high">High</option>
                <option value="critical">Critical</option>
              </select>
            </Field>
            <label className="flex items-center gap-2 self-end pb-2 text-sm text-text">
              <input type="checkbox" name="required" defaultChecked className="size-4 rounded border-line-strong" />
              Required for its milestone
            </label>
          </div>
          <div className="flex justify-end gap-2 border-t border-line pt-5">
            <SubmitButton pendingLabel="Creating…">Create task</SubmitButton>
          </div>
        </ActionForm>
      </Card>
    </>
  );
}
