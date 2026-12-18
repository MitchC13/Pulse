import { Users } from "lucide-react";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { requireMember, ROLE_LABEL, type Role } from "@/lib/auth";
import { getPeople, getWorkGraph } from "@/lib/data";
import { supabaseServer } from "@/lib/supabase/server";
import { dateTime } from "@/lib/format";
import { Avatar, Badge, Card, CardHeader, Field, Notice, PageHeader, inputClass } from "@/components/ui";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { invitePerson, revokeAccess } from "../actions";

export const metadata: Metadata = { title: "People" };

const STATUS: Record<string, { tone: "good" | "warn" | "muted" | "danger"; label: string }> = {
  active: { tone: "good", label: "Active" },
  invited: { tone: "warn", label: "Invited" },
  template: { tone: "muted", label: "Not invited" },
  revoked: { tone: "danger", label: "Revoked" },
};

export default async function PeoplePage() {
  const me = await requireMember();
  const [people, { tasks }] = await Promise.all([getPeople(), getWorkGraph()]);
  const supabase = await supabaseServer();
  const h = await headers();
  const setPasswordUrl = `${h.get("x-forwarded-proto") ?? "https"}://${h.get("host")}/reset-password`;
  const { data: invites } = me.is_founder
    ? await supabase.from("pulse_invites").select("id,email,person_id,role,status,created_at,claimed_at").order("created_at", { ascending: false })
    : { data: [] };
  const load = (pid: string) => {
    const mine = tasks.filter((t) => t.owner_person_id === pid && t.state !== "done" && t.state !== "cancelled");
    return { open: mine.length, overdue: mine.filter((t) => t.overdue).length, blocked: mine.filter((t) => t.state === "blocked").length };
  };

  return (
    <>
      <PageHeader icon={<Users />}
        title="People" subtitle="Who owns what. Access is invitation-only; a founder invites each person by email, and roles decide what they can see." />
      {me.is_founder && (
        <div className="mb-6">
          <Notice tone="accent" title="How to invite someone">
            <ol className="mt-1 list-decimal space-y-1 pl-4">
              <li>Here: open their card, choose <strong>Invite…</strong>, enter their work email and role, and record it.</li>
              <li>In Supabase: Authentication, Users, <strong>Add user</strong>, <strong>Create new user</strong>. Enter the same email and any long password (don&apos;t share it), and tick <strong>Auto Confirm User</strong>.</li>
              <li>Send them this link to choose their own password: <span className="font-mono text-[12px] text-text">{setPasswordUrl}</span></li>
            </ol>
            <p className="mt-2">When they first sign in, PULSE links them to their card and role. PULSE sends no email itself, and nobody is invited automatically.</p>
          </Notice>
        </div>
      )}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {people.map((p) => {
          const l = load(p.id);
          const st = STATUS[p.status] ?? STATUS.template;
          const pending = invites?.find((i) => i.person_id === p.id && i.status === "pending");
          return (
            <Card key={p.id} className="flex flex-col">
              <div className="flex items-start gap-3 p-5">
                <Avatar name={p.name} size={40} />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-text">{p.name}</span>
                    <Badge tone={st.tone}>{st.label}</Badge>
                  </div>
                  <div className="text-xs text-muted">{p.title ?? ROLE_LABEL[p.role as Role]}</div>
                  <div className="mt-0.5 text-[11px] text-faint">{ROLE_LABEL[p.role as Role]}{p.email && me.is_founder ? ` · ${p.email}` : ""}</div>
                </div>
              </div>
              {p.accountability && <p className="px-5 text-xs text-muted">{p.accountability}</p>}
              <div className="mt-4 grid grid-cols-3 border-t border-line text-center">
                <Mini label="Open" v={l.open} />
                <Mini label="Overdue" v={l.overdue} danger={l.overdue > 0} />
                <Mini label="Blocked" v={l.blocked} danger={l.blocked > 0} />
              </div>
              {me.is_founder && p.id !== me.person_id && (
                <div className="mt-auto border-t border-line px-6 py-4">
                  {p.status === "active" ? (
                    <details>
                      <summary className="cursor-pointer text-xs font-medium text-danger">Revoke access…</summary>
                      <ActionForm action={revokeAccess} className="mt-3">
                        <input type="hidden" name="person_id" value={p.id} />
                        <p className="text-xs text-muted">{p.name} loses access on their next request. Their tasks and history stay.</p>
                        <SubmitButton size="sm" variant="danger">Revoke {p.name}&apos;s access</SubmitButton>
                      </ActionForm>
                    </details>
                  ) : (
                    <details open={false}>
                      <summary className="cursor-pointer text-xs font-medium text-accent">
                        {pending ? `Invited as ${pending.email} · change` : p.status === "revoked" ? "Re-invite…" : "Invite…"}
                      </summary>
                      <ActionForm action={invitePerson} className="mt-3">
                        <input type="hidden" name="person_id" value={p.id} />
                        <Field label="Email" htmlFor={`e-${p.id}`}>
                          <input id={`e-${p.id}`} name="email" type="email" required defaultValue={pending?.email ?? p.email ?? ""} className={inputClass} />
                        </Field>
                        <Field label="Role" htmlFor={`r-${p.id}`} hint="Founders see finance and compensation and must use two-factor sign-in.">
                          <select id={`r-${p.id}`} name="role" defaultValue={p.role} className={inputClass}>
                            {Object.entries(ROLE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                          </select>
                        </Field>
                        <SubmitButton size="sm">Record invite</SubmitButton>
                      </ActionForm>
                    </details>
                  )}
                </div>
              )}
            </Card>
          );
        })}
      </div>

      {me.is_founder && (invites?.length ?? 0) > 0 && (
        <Card className="mt-6">
          <CardHeader title="Invite log" />
          <ul className="divide-y divide-line border-t border-line">
            {invites!.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center gap-3 px-6 py-2.5 text-[13px]">
                <span className="font-medium">{people.find((p) => p.id === i.person_id)?.name}</span>
                <span className="text-muted">{i.email}</span>
                <Badge tone={i.status === "claimed" ? "good" : i.status === "pending" ? "warn" : "muted"}>{i.status}</Badge>
                <span className="ml-auto text-xs text-faint">{ROLE_LABEL[i.role as Role]} · {dateTime(i.claimed_at ?? i.created_at)}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </>
  );
}

function Mini({ label, v, danger }: { label: string; v: number; danger?: boolean }) {
  return (
    <div className="border-r border-line px-2 py-3 last:border-0">
      <div className={`tabular text-lg font-semibold ${danger ? "text-danger" : "text-text"}`}>{v}</div>
      <div className="text-[11px] text-faint">{label}</div>
    </div>
  );
}
