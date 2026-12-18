"use client";
import { useState, useTransition } from "react";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { saveTemplate } from "@/app/(app)/ops-actions";
import { Button, Field, Notice, inputClass } from "./ui";

export type Step = { title: string; owner: string; offset_days: number; required: boolean; description?: string; kind?: string };

const OWNERS: Record<string, string> = {
  deal_owner: "Whoever closed the deal",
  success: "Customer success lead",
  offer_owner: "The offer's owner",
  finance: "Finance (a founder)",
  event_owner: "The event's owner",
  host: "The event's host",
  founder: "A founder",
  marketing: "Marketing",
  technology: "Technology",
  sales: "Sales",
  member_success: "Member success",
};

/** Edits one checklist: the steps PULSE creates as tasks when a purchase starts or an event is planned. */
export function TemplateEditor({ id, name: initialName, steps: initial, isEvent }: { id: string; name: string; steps: Step[]; isEvent: boolean }) {
  const [name, setName] = useState(initialName);
  // Missing values mean what the database assumes: required, on the start day.
  const [steps, setSteps] = useState<Step[]>(() => initial.map((s) => ({ ...s, required: s.required ?? true, offset_days: s.offset_days ?? 0 })));
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const set = (i: number, patch: Partial<Step>) => setSteps((s) => s.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const move = (i: number, d: number) =>
    setSteps((s) => {
      const j = i + d;
      if (j < 0 || j >= s.length) return s;
      const c = [...s];
      [c[i], c[j]] = [c[j], c[i]];
      return c;
    });
  const owners = Object.entries(OWNERS).filter(([k]) => isEvent || !["event_owner", "host"].includes(k));
  const dayLabel = isEvent ? "Days from event (− before)" : "Days after start";

  return (
    <div className="space-y-3">
      <Field label="Checklist name" htmlFor={`tpl-name-${id}`}>
        <input id={`tpl-name-${id}`} value={name} onChange={(e) => setName(e.target.value)} maxLength={120} className={inputClass} />
      </Field>
      <ol className="space-y-2">
        {steps.map((s, i) => (
          <li key={i} className="rounded-xl border border-line bg-canvas/40 p-3">
            <div className="flex items-start gap-2">
              <span className="tabular mt-2 w-5 shrink-0 text-xs text-faint">{i + 1}</span>
              <div className="grid flex-1 gap-2 sm:grid-cols-[minmax(0,2fr)_minmax(0,1.3fr)_110px]">
                <input aria-label={`Step ${i + 1} title`} value={s.title} onChange={(e) => set(i, { title: e.target.value })} maxLength={200} className={inputClass} placeholder="What needs doing" />
                <select aria-label={`Step ${i + 1} owner`} value={s.owner} onChange={(e) => set(i, { owner: e.target.value })} className={inputClass}>
                  {owners.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
                <input
                  aria-label={`Step ${i + 1}: ${dayLabel}`}
                  title={dayLabel}
                  type="number"
                  min={-365}
                  max={365}
                  value={s.offset_days}
                  onChange={(e) => set(i, { offset_days: Math.trunc(Number(e.target.value) || 0) })}
                  className={inputClass}
                />
              </div>
              <div className="flex shrink-0 flex-col gap-1">
                <button type="button" onClick={() => move(i, -1)} disabled={i === 0} aria-label="Move up" className="rounded p-1 text-muted hover:text-ink disabled:opacity-30"><ArrowUp size={14} /></button>
                <button type="button" onClick={() => move(i, 1)} disabled={i === steps.length - 1} aria-label="Move down" className="rounded p-1 text-muted hover:text-ink disabled:opacity-30"><ArrowDown size={14} /></button>
              </div>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-3 pl-7">
              <input aria-label={`Step ${i + 1} details`} value={s.description ?? ""} onChange={(e) => set(i, { description: e.target.value })} maxLength={1000} className={`${inputClass} min-w-[200px] flex-1`} placeholder="Details (optional)" />
              <label className="flex items-center gap-1.5 text-xs text-text">
                <input type="checkbox" checked={s.required} onChange={(e) => set(i, { required: e.target.checked })} /> Required
              </label>
              <button type="button" onClick={() => setSteps((x) => x.filter((_, j) => j !== i))} disabled={steps.length <= 1} className="inline-flex items-center gap-1 text-xs font-semibold text-muted hover:text-danger disabled:opacity-30">
                <Trash2 size={12} /> Remove
              </button>
            </div>
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          size="sm"
          disabled={steps.length >= 40}
          onClick={() => setSteps((s) => [...s, { title: "", owner: isEvent ? "event_owner" : "success", offset_days: 0, required: true }])}
        >
          <Plus size={13} /> Add step
        </Button>
        <Button
          type="button"
          size="sm"
          variant="primary"
          disabled={pending}
          onClick={() =>
            start(async () => {
              const r = await saveTemplate(id, name, steps);
              setMsg(r ? { ok: r.ok, text: r.message ?? (r.ok ? "Saved." : "Couldn't save.") } : null);
            })
          }
        >
          {pending ? "Saving…" : "Save checklist"}
        </Button>
        <span className="text-xs text-faint">{steps.filter((s) => s.required).length} required of {steps.length}</span>
      </div>
      {msg && <Notice tone={msg.ok ? "good" : "danger"}>{msg.text}</Notice>}
    </div>
  );
}
