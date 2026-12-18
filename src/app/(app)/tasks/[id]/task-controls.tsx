"use client";
import { useState } from "react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Button, Field, inputClass, type TaskState } from "@/components/ui";
import { changeTaskState, updateTaskDetails } from "../../actions";

export function StateControls({ id, state, waiting, canEdit, evidence }: { id: string; state: TaskState; waiting: boolean; canEdit: boolean; evidence: string | null }) {
  const [mode, setMode] = useState<null | "done" | "blocked">(null);
  if (!canEdit) return <p className="text-sm text-muted">You can follow and comment on this task.</p>;
  const startTitle = waiting ? "Finish its dependencies first" : undefined;

  const quick = (to: TaskState, label: string, variant: "primary" | "secondary" | "ghost" = "secondary", disabled = false, title?: string) => (
    <ActionForm action={changeTaskState} className="space-y-0">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="state" value={to} />
      <SubmitButton variant={variant} size="sm" disabled={disabled} title={title} pendingLabel="…">
        {label}
      </SubmitButton>
    </ActionForm>
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start gap-2">
        {(state === "planned" || state === "blocked") && quick("in_progress", state === "blocked" ? "Unblock & resume" : "Start", "primary", waiting, startTitle)}
        {state !== "done" && state !== "cancelled" && (
          <Button size="sm" variant={state === "in_progress" ? "good" : "secondary"} onClick={() => setMode(mode === "done" ? null : "done")} disabled={waiting} title={waiting ? startTitle : undefined}>
            Mark done…
          </Button>
        )}
        {state !== "blocked" && state !== "done" && state !== "cancelled" && (
          <Button size="sm" onClick={() => setMode(mode === "blocked" ? null : "blocked")}>
            Flag blocker…
          </Button>
        )}
        {state === "in_progress" && quick("planned", "Move back to planned", "ghost")}
        {(state === "done" || state === "cancelled") && quick("planned", "Reopen")}
        {state !== "done" && state !== "cancelled" && quick("cancelled", "Cancel task", "ghost")}
      </div>
      {waiting && <p className="text-xs text-warn">Start and Done unlock automatically when its dependencies finish.</p>}
      {mode === "done" && (
        <ActionForm action={changeTaskState} onDone={() => setMode(null)} className="rounded-2xl border border-good/25 bg-good-soft/40 p-5">
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="state" value="done" />
          <Field label="Evidence" htmlFor="evidence" hint="A link, file name or short note that proves it's done. Required.">
            <textarea id="evidence" name="evidence" rows={3} required defaultValue={evidence ?? ""} className={inputClass} />
          </Field>
          <div className="flex justify-end gap-2">
            <Button type="button" size="sm" variant="ghost" onClick={() => setMode(null)}>Cancel</Button>
            <SubmitButton variant="good" size="sm">Mark done</SubmitButton>
          </div>
        </ActionForm>
      )}
      {mode === "blocked" && (
        <ActionForm action={changeTaskState} onDone={() => setMode(null)} className="rounded-2xl border border-danger/25 bg-danger-soft/40 p-5">
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="state" value="blocked" />
          <Field label="What's blocking it?" htmlFor="blocked_reason" hint="Founders are notified.">
            <textarea id="blocked_reason" name="blocked_reason" rows={2} required className={inputClass} />
          </Field>
          <div className="flex justify-end gap-2">
            <Button type="button" size="sm" variant="ghost" onClick={() => setMode(null)}>Cancel</Button>
            <SubmitButton variant="danger" size="sm">Flag blocker</SubmitButton>
          </div>
        </ActionForm>
      )}
    </div>
  );
}

export function TaskEditor({
  task, people, canReassign,
}: {
  task: { id: string; title: string; description: string | null; due_date: string | null; priority: string; estimate_hours: number | null; owner_person_id: string | null; evidence: string | null };
  people: { id: string; name: string }[];
  canReassign: boolean;
}) {
  return (
    <ActionForm action={updateTaskDetails} className="space-y-4">
      <input type="hidden" name="id" value={task.id} />
      <input type="hidden" name="evidence" value={task.evidence ?? ""} />
      <Field label="Title" htmlFor="t-title">
        <input id="t-title" name="title" defaultValue={task.title} required maxLength={300} className={inputClass} />
      </Field>
      <Field label="Description" htmlFor="t-desc">
        <textarea id="t-desc" name="description" defaultValue={task.description ?? ""} rows={4} className={inputClass} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Owner" htmlFor="t-owner" hint={canReassign ? "The new owner is notified." : "Only founders can reassign."}>
          {canReassign ? (
            <select id="t-owner" name="owner_person_id" defaultValue={task.owner_person_id ?? ""} className={inputClass}>
              {people.map((p) => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </select>
          ) : (
            <input id="t-owner" disabled value={people.find((p) => p.id === task.owner_person_id)?.name ?? "Unassigned"} className={inputClass} />
          )}
        </Field>
        <Field label="Due date" htmlFor="t-due">
          <input id="t-due" name="due_date" type="date" defaultValue={task.due_date ?? ""} className={inputClass} />
        </Field>
        <Field label="Priority" htmlFor="t-prio">
          <select id="t-prio" name="priority" defaultValue={task.priority} className={inputClass}>
            <option value="low">Low</option>
            <option value="normal">Normal</option>
            <option value="high">High</option>
            <option value="critical">Critical</option>
          </select>
        </Field>
        <Field label="Estimate (hours)" htmlFor="t-est">
          <input id="t-est" name="estimate_hours" type="number" min={0} max={999} step="0.5" defaultValue={task.estimate_hours ?? ""} className={inputClass} />
        </Field>
      </div>
      <div className="flex justify-end">
        <SubmitButton size="sm">Save changes</SubmitButton>
      </div>
    </ActionForm>
  );
}
