import type { Metadata } from "next";
import Link from "next/link";
import { Bell, Building2, ClipboardList, History, KeyRound, Settings, ShieldCheck } from "lucide-react";
import { requireMember, ROLE_LABEL } from "@/lib/auth";
import { getBusinesses, getOffers, getPeople } from "@/lib/data";
import { supabaseServer } from "@/lib/supabase/server";
import { dateTime } from "@/lib/format";
import { Badge, ButtonLink, Card, CardHeader, Empty, Field, Notice, PageHeader, Segmented, inputClass } from "@/components/ui";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { TemplateEditor, type Step } from "@/components/template-editor";
import { createTemplate, saveNotificationPrefs } from "../ops-actions";

export const metadata: Metadata = { title: "Settings" };

const NOTIFY: { kind: string; label: string; who: string }[] = [
  { kind: "task_assigned", label: "A task is assigned to me", who: "Everyone" },
  { kind: "task_blocked", label: "A task I depend on is blocked", who: "Everyone" },
  { kind: "task_unblocked", label: "A task I was waiting on is unblocked", who: "Everyone" },
  { kind: "deal_assigned", label: "A deal is assigned to me", who: "Sales" },
  { kind: "deal_won", label: "A deal I own is won", who: "Sales" },
  { kind: "onboarding_started", label: "Onboarding starts for a customer", who: "Customer success" },
  { kind: "event_checklist", label: "Event checklist tasks are created for me", who: "Events" },
  { kind: "event_followups", label: "Event follow-up tasks are created", who: "Events" },
  { kind: "approval_requested", label: "Something needs a founder's approval", who: "Founders" },
  { kind: "approval_decided", label: "A request I made is approved or rejected", who: "Everyone" },
  { kind: "payment_to_confirm", label: "A payment needs confirming", who: "Founders" },
  { kind: "payment_confirmed", label: "A payment I entered is confirmed", who: "Sales" },
  { kind: "payment_rejected", label: "A payment I entered is rejected", who: "Sales" },
];

// What each role can see and do. Enforced in the database; this table only explains it.
const MATRIX: { area: string; cells: Record<string, string> }[] = [
  { area: "Tasks, projects, roadmap", cells: { founder: "Full", marketing: "View all; change own", technology: "View all; change own", sales: "View all; change own", member_success: "View all; change own", viewer: "View all; change own" } },
  { area: "Customers and deals", cells: { founder: "Full", marketing: "Ones they own or work on", technology: "Ones they have tasks for", sales: "Ones they own or work on", member_success: "Ones they own or look after", viewer: "Ones they have tasks for" } },
  { area: "Payments", cells: { founder: "Enter + confirm", marketing: "Enter on their customers", technology: "—", sales: "Enter on their customers", member_success: "Enter on their customers", viewer: "—" } },
  { area: "Finance and forecasts", cells: { founder: "Full (2FA)", marketing: "—", technology: "—", sales: "—", member_success: "—", viewer: "—" } },
  { area: "Offers and prices", cells: { founder: "Propose + approve", marketing: "View", technology: "View", sales: "View", member_success: "View", viewer: "View" } },
  { area: "Campaigns, content, workshops", cells: { founder: "Full", marketing: "Full", technology: "View", sales: "View + workshop counts", member_success: "View", viewer: "View" } },
  { area: "Ad spend and budgets", cells: { founder: "Full + approve", marketing: "Enter + request", technology: "—", sales: "—", member_success: "—", viewer: "—" } },
  { area: "Partners", cells: { founder: "Full", marketing: "View", technology: "Add + own", sales: "Add + own", member_success: "View", viewer: "View" } },
  { area: "Partner terms and commission", cells: { founder: "Full (2FA)", marketing: "—", technology: "—", sales: "—", member_success: "—", viewer: "—" } },
  { area: "Events", cells: { founder: "Full", marketing: "View; run if owner/host", technology: "View", sales: "View; run if owner/host", member_success: "View; run if owner/host", viewer: "View" } },
  { area: "Tools and costs", cells: { founder: "Full", marketing: "Tools only", technology: "Full", sales: "Tools only", member_success: "Tools only", viewer: "Tools only" } },
  { area: "Reports", cells: { founder: "All + sharing", marketing: "Shared", technology: "Shared", sales: "Shared", member_success: "Shared", viewer: "Shared" } },
  { area: "Approvals", cells: { founder: "Decide (2FA)", marketing: "See own requests", technology: "See own requests", sales: "See own requests", member_success: "See own requests", viewer: "See own requests" } },
];
const ROLES = ["founder", "marketing", "technology", "sales", "member_success", "viewer"] as const;

const TABS = ["account", "notifications", "access", "checklists", "activity", "businesses"] as const;
type Tab = (typeof TABS)[number];

export default async function SettingsPage({ searchParams }: PageProps<"/settings">) {
  const me = await requireMember();
  const sp = await searchParams;
  const tab: Tab = TABS.find((t) => t === sp.tab) ?? "account";
  const founderTabs: Tab[] = ["checklists", "activity"];
  const visibleTabs = TABS.filter((t) => me.is_founder || !founderTabs.includes(t));
  const label: Record<Tab, string> = { account: "Account", notifications: "Notifications", access: "Who sees what", checklists: "Checklists", activity: "Audit log", businesses: "Businesses" };

  return (
    <>
      <PageHeader icon={<Settings />} title="Settings" subtitle="Your account, what you're notified about, and how PULSE is set up." />
      <div className="mb-5">
        <Segmented label="Settings sections" items={visibleTabs.map((t) => ({ label: label[t], href: t === "account" ? "/settings" : `/settings?tab=${t}`, active: tab === t }))} />
      </div>
      {tab === "account" && <Account me={me} />}
      {tab === "notifications" && <Notifications personId={me.person_id} />}
      {tab === "access" && <Access myRole={me.role} />}
      {tab === "checklists" && me.is_founder && <Checklists aal={me.aal} />}
      {tab === "activity" && me.is_founder && <Activity aal={me.aal} />}
      {tab === "businesses" && <Businesses />}
      {founderTabs.includes(tab) && !me.is_founder && <Notice tone="accent">This section is for founders.</Notice>}
    </>
  );
}

function Account({ me }: { me: Awaited<ReturnType<typeof requireMember>> }) {
  return (
    <div className="grid max-w-3xl gap-6">
      <Card>
        <CardHeader title="Account" icon={<KeyRound size={16} />} tile="violet" />
        <dl className="divide-y divide-line border-t border-line text-sm">
          <Row label="Name">{me.name}</Row>
          <Row label="Email">{me.email}</Row>
          <Row label="Role">{ROLE_LABEL[me.role]}</Row>
          <Row label="Title">{me.title ?? "—"}</Row>
        </dl>
      </Card>
      <Card>
        <CardHeader title="Security" icon={<ShieldCheck size={16} />} tile="green" />
        <div className="flex flex-wrap items-center gap-3 border-t border-line px-6 py-4 text-sm">
          <ShieldCheck size={18} className={me.has_mfa_factor ? "text-good" : "text-faint"} />
          <span className="flex-1">
            Two-factor sign-in {me.has_mfa_factor ? <Badge tone="good">On</Badge> : <Badge tone="muted">Off</Badge>}
            {me.has_mfa_factor && <Badge tone={me.aal === "aal2" ? "good" : "warn"} className="ml-1">{me.aal === "aal2" ? "Verified this session" : "Not verified this session"}</Badge>}
            <span className="mt-0.5 block text-xs text-muted">{me.mfa_required ? "Required for founders: finance, approvals, partner terms and reports need it." : "Recommended for everyone."}</span>
          </span>
          {!me.has_mfa_factor ? <ButtonLink href="/auth/mfa" size="sm">Set up</ButtonLink> : me.aal !== "aal2" ? <ButtonLink href="/auth/mfa" size="sm">Verify now</ButtonLink> : null}
        </div>
        <div className="flex flex-wrap items-center gap-3 border-t border-line px-6 py-4 text-sm">
          <span className="flex-1">Password<span className="mt-0.5 block text-xs text-muted">We&apos;ll email a reset link.</span></span>
          <ButtonLink href="/reset-password" size="sm">Change password</ButtonLink>
        </div>
      </Card>
      <form action="/auth/signout" method="post">
        <button className="h-10 rounded-full border border-line-strong bg-surface px-5 text-sm font-semibold hover:bg-canvas">Sign out</button>
      </form>
    </div>
  );
}

async function Notifications({ personId }: { personId: string }) {
  const supabase = await supabaseServer();
  const { data } = await supabase.from("pulse_notification_prefs").select("kind,muted").eq("person_id", personId);
  const muted = new Set(((data ?? []) as { kind: string; muted: boolean }[]).filter((p) => p.muted).map((p) => p.kind));
  return (
    <Card className="max-w-3xl">
      <CardHeader title="In-app notifications" icon={<Bell size={16} />} tile="blue" subtitle="Turn off what you don't need. Approvals for founders can't be missed in the Approvals page either way. PULSE doesn't send email or texts yet." />
      <ActionForm action={saveNotificationPrefs} className="space-y-0 border-t border-line">
        <ul className="divide-y divide-line">
          {NOTIFY.map((x) => (
            <li key={x.kind} className="flex items-center justify-between gap-3 px-6 py-2.5 text-sm">
              <input type="hidden" name="kind" value={x.kind} />
              <label htmlFor={`n-${x.kind}`} className="flex-1 cursor-pointer">
                {x.label}
                <span className="block text-xs text-muted">Mostly for: {x.who}</span>
              </label>
              <input id={`n-${x.kind}`} type="checkbox" name={`on_${x.kind}`} defaultChecked={!muted.has(x.kind)} className="size-4" />
            </li>
          ))}
        </ul>
        <div className="px-6 py-3"><SubmitButton size="sm">Save</SubmitButton></div>
      </ActionForm>
    </Card>
  );
}

function Access({ myRole }: { myRole: string }) {
  return (
    <Card>
      <CardHeader title="Who sees what" icon={<ShieldCheck size={16} />} tile="violet" subtitle="Enforced in the database for every request, not just hidden in the screens. Founders change roles in People." />
      <div className="overflow-x-auto border-t border-line">
        <table className="w-full min-w-[820px] text-sm">
          <thead>
            <tr className="text-left text-[11px] uppercase tracking-wide text-faint">
              <th className="px-6 py-2 font-medium">Area</th>
              {ROLES.map((r) => <th key={r} className={`px-3 py-2 font-medium ${r === myRole ? "text-accent" : ""}`}>{ROLE_LABEL[r]}{r === myRole ? " (you)" : ""}</th>)}
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {MATRIX.map((m) => (
              <tr key={m.area}>
                <td className="px-6 py-2.5 font-medium text-text">{m.area}</td>
                {ROLES.map((r) => <td key={r} className={`px-3 py-2.5 text-xs ${m.cells[r] === "—" ? "text-faint" : "text-ink-3"} ${r === myRole ? "bg-accent/5" : ""}`}>{m.cells[r]}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="border-t border-line px-6 py-3 text-xs text-faint">Reports marked Shared are only visible when a founder shares that report with the role, in <Link href="/reports" className="underline">Reports</Link>.</p>
    </Card>
  );
}

async function Checklists({ aal }: { aal: string }) {
  const supabase = await supabaseServer();
  const [{ data }, { offers }] = await Promise.all([supabase.from("pulse_delivery_templates").select("offer_id,name,steps,updated_at").order("offer_id"), getOffers()]);
  const templates = (data ?? []) as { offer_id: string; name: string; steps: Step[]; updated_at: string }[];
  const without = offers.filter((o) => !templates.some((t) => t.offer_id === o.id));
  const title = (id: string, name: string) => (id === "_generic" ? `${name} (used by any offer without its own)` : id === "_event" ? `${name} (events)` : name);
  return (
    <div className="space-y-6">
      {aal !== "aal2" && <Notice tone="warn" title="Two-factor sign-in needed">Saving a checklist needs two-factor verification this session.</Notice>}
      <Notice tone="plan" title="How checklists work">
        When a deal is won or a purchase is imported, PULSE creates its offer&apos;s checklist as tasks, dated from the start. Events use the event checklist, dated from the event. Changes apply to new checklists only; tasks already created stay as they are.
      </Notice>
      {templates.map((t) => (
        <Card key={t.offer_id}>
          <CardHeader title={title(t.offer_id, t.name)} icon={<ClipboardList size={16} />} tile="green" subtitle={`${t.steps.length} steps · updated ${dateTime(t.updated_at)}`} />
          <details className="border-t border-line px-6 py-4">
            <summary className="cursor-pointer text-sm font-semibold text-accent">Edit steps</summary>
            <div className="mt-3"><TemplateEditor id={t.offer_id} name={t.name} steps={t.steps} isEvent={t.offer_id === "_event"} /></div>
          </details>
        </Card>
      ))}
      {without.length > 0 && (
        <Card>
          <CardHeader title="Give an offer its own checklist" subtitle="Starts as a copy of the standard one." />
          <ActionForm action={createTemplate} className="flex flex-wrap items-end gap-3 border-t border-line px-6 py-4">
            <Field label="Offer" htmlFor="tpl-offer">
              <select id="tpl-offer" name="offer_id" className={inputClass}>{without.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select>
            </Field>
            <SubmitButton size="sm">Create</SubmitButton>
          </ActionForm>
        </Card>
      )}
    </div>
  );
}

async function Activity({ aal }: { aal: string }) {
  if (aal !== "aal2") return <Notice tone="warn" title="Two-factor sign-in needed">The full audit log needs two-factor verification this session.</Notice>;
  const supabase = await supabaseServer();
  const [{ data }, people] = await Promise.all([
    supabase.from("pulse_activity").select("id,actor_person_id,entity_type,entity_id,action,sensitive,created_at").order("created_at", { ascending: false }).limit(100),
    getPeople(),
  ]);
  const rows = (data ?? []) as { id: number; actor_person_id: string | null; entity_type: string; entity_id: string; action: string; sensitive: boolean; created_at: string }[];
  return (
    <Card>
      <CardHeader title="Audit log" icon={<History size={16} />} tile="soft" subtitle="The last 100 changes. Entries can't be edited or deleted. Sensitive ones (money, terms, consent) are marked." />
      {rows.length === 0 ? (
        <Empty title="Nothing recorded yet" />
      ) : (
        <div className="overflow-x-auto border-t border-line">
          <table className="w-full min-w-[620px] text-sm">
            <thead>
              <tr className="text-left text-[11px] uppercase tracking-wide text-faint">
                <th className="px-6 py-2 font-medium">When</th>
                <th className="px-3 py-2 font-medium">Who</th>
                <th className="px-3 py-2 font-medium">What</th>
                <th className="px-6 py-2 font-medium">Record</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="tabular px-6 py-2 text-xs text-muted">{dateTime(r.created_at)}</td>
                  <td className="px-3 py-2 text-xs">{people.find((p) => p.id === r.actor_person_id)?.name ?? "System"}</td>
                  <td className="px-3 py-2 text-xs">{r.entity_type.replaceAll("_", " ")} · {r.action}{r.sensitive && <Badge tone="warn" className="ml-1.5">Sensitive</Badge>}</td>
                  <td className="px-6 py-2 font-mono text-[11px] text-faint">{r.entity_id.length > 12 ? `${r.entity_id.slice(0, 8)}…` : r.entity_id}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

async function Businesses() {
  const list = await getBusinesses();
  return (
    <Card className="max-w-3xl">
      <CardHeader title="Businesses" icon={<Building2 size={16} />} tile="orange" subtitle="The companies PULSE runs. Every task, offer and number belongs to one of them, or is shared." />
      <ul className="divide-y divide-line border-t border-line">
        {list.map((b) => (
          <li key={b.id} className="flex items-center gap-3 px-6 py-3 text-sm">
            <span className="size-3 shrink-0 rounded-full" style={{ background: b.color }} aria-hidden />
            <span className="flex-1"><span className="font-semibold text-ink">{b.name}</span><span className="block text-xs text-muted">{b.role_summary}</span></span>
            <span className="font-mono text-xs text-faint">{b.id}</span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-4 px-6 py-2.5">
      <dt className="text-muted">{label}</dt>
      <dd className="text-text">{children}</dd>
    </div>
  );
}
