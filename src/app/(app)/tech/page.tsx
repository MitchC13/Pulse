import type { Metadata } from "next";
import Link from "next/link";
import { CalendarClock, CheckCircle2, Circle, Cpu, Lock, Plug, Plus, Wallet, Wrench } from "lucide-react";
import { requireMember } from "@/lib/auth";
import { getPeople } from "@/lib/data";
import { costOn, getTools } from "@/lib/ops";
import { ACCESS_STATUS, KIT_TOOLS, TOOL_BILLING, TOOL_CATEGORIES, TOOL_STATUS, addDays } from "@/lib/ops-labels";
import { dateTime, shortDate, todayISO } from "@/lib/format";
import { Badge, Button, Card, CardHeader, Empty, Field, Notice, PageHeader, Segmented, Stat, inputClass } from "@/components/ui";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { PersonOptions, money } from "@/components/crm-bits";
import { LabelBadge, Options, hidden } from "@/components/ops-bits";
import { addIntegrationCheck, addKitTools, createTool, removeIntegrationCheck } from "../ops-actions";

export const metadata: Metadata = { title: "Tech & Integrations" };

export default async function TechPage({ searchParams }: PageProps<"/tech">) {
  const me = await requireMember();
  const sp = await searchParams;
  const tab = sp.tab === "integrations" ? "integrations" : "tools";
  const [{ tools, costs, integrations, checks }, people] = await Promise.all([getTools(), getPeople()]);
  const runsTech = me.is_founder || me.role === "technology";
  const today = todayISO();
  const who = (id: string | null) => people.find((p) => p.id === id)?.name ?? "—";
  const live = tools.filter((t) => t.status !== "cancelled");
  const runRate = (c: string) =>
    live.reduce((a, t) => {
      const k = costOn(costs, t.id, today);
      if (!k || k.currency !== c || k.amount == null) return a;
      return a + (k.billing === "monthly" ? k.amount : k.billing === "annual" ? k.amount / 12 : 0);
    }, 0);
  const unknownCost = live.filter((t) => {
    const k = costOn(costs, t.id, today);
    return !k || (k.amount == null && k.billing !== "free");
  }).length;
  const soon = live.filter((t) => t.renewal_date && t.renewal_date >= today && t.renewal_date <= addDays(today, 60)).sort((a, b) => a.renewal_date!.localeCompare(b.renewal_date!));
  const missingKit = KIT_TOOLS.filter((k) => !tools.some((t) => t.name.toLowerCase() === k.name.toLowerCase())).length;
  const phases = [...new Set(integrations.map((i) => i.phase))].sort();
  const checksFor = (p: string) => checks.filter((c) => c.provider === p);

  return (
    <>
      <PageHeader
        icon={<Cpu />}
        title="Tech & Integrations"
        subtitle="Every tool we pay for, who owns it and when it renews, and what has to be true before PULSE connects to an outside system. Nothing is connected yet, and nothing is simulated."
      />
      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Tools in use" value={live.length} icon={<Wrench size={17} />} tile="violet" sub={`${tools.filter((t) => t.status === "trial").length} on trial · ${tools.filter((t) => t.access_status === "unknown").length} with access unchecked`} />
        {runsTech ? (
          <Stat
            label="Monthly run rate"
            value={money(runRate("USD"))}
            icon={<Wallet size={17} />}
            tile="green"
            sub={`${runRate("CAD") > 0 ? `+ ${money(runRate("CAD"), "CAD")} · ` : ""}${unknownCost} tool${unknownCost === 1 ? "" : "s"} with no cost entered`}
          />
        ) : (
          <Stat label="Monthly run rate" value={<Lock size={22} className="text-faint" />} icon={<Wallet size={17} />} tile="soft" sub="Founders and technology only" />
        )}
        <Stat label="Renewing in 60 days" value={soon.length} icon={<CalendarClock size={17} />} tile="orange" sub={soon[0] ? `${soon[0].name} on ${shortDate(soon[0].renewal_date)}` : "None coming up"} />
        <Stat label="Integrations connected" value={0} icon={<Plug size={17} />} tile="blue" sub={`${integrations.length} planned · ${checks.length} prerequisites ticked`} href="/tech?tab=integrations" />
      </div>

      <div className="mb-5">
        <Segmented
          label="Tech sections"
          items={[
            { label: "Tools", href: "/tech", active: tab === "tools", count: tools.length },
            { label: "Integrations", href: "/tech?tab=integrations", active: tab === "integrations", count: integrations.length },
          ]}
        />
      </div>

      {tab === "tools" ? (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
          <Card>
            <CardHeader title="Tool inventory" subtitle={runsTech ? "Costs are the price in effect today. A dash means no cost entered yet, not free." : "Costs are visible to founders and technology."} />
            {tools.length === 0 ? (
              <Empty title="No tools listed">{runsTech ? "Start with the tools named in the kit, then add the rest." : "Technology keeps this list."}</Empty>
            ) : (
              <div className="overflow-x-auto border-t border-line">
                <table className="w-full min-w-[680px] text-sm">
                  <thead>
                    <tr className="text-left text-[11px] uppercase tracking-wide text-faint">
                      <th className="px-6 py-2 font-medium">Tool</th>
                      <th className="px-3 py-2 font-medium">Owner</th>
                      <th className="px-3 py-2 font-medium">Renews</th>
                      {runsTech && <th className="px-3 py-2 text-right font-medium">Cost</th>}
                      <th className="px-6 py-2 font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {tools.map((t) => {
                      const k = costOn(costs, t.id, today);
                      const renewSoon = t.renewal_date && t.renewal_date >= today && t.renewal_date <= addDays(today, 30);
                      return (
                        <tr key={t.id}>
                          <td className="px-6 py-3">
                            <Link href={`/tech/${t.id}`} className="font-semibold text-text hover:text-accent">{t.name}</Link>
                            <div className="text-xs text-muted">{TOOL_CATEGORIES[t.category as keyof typeof TOOL_CATEGORIES] ?? t.category}{t.purpose ? ` · ${t.purpose}` : ""}</div>
                          </td>
                          <td className="px-3 py-3 text-xs">{who(t.owner_person_id)}</td>
                          <td className={`tabular px-3 py-3 text-xs ${renewSoon ? "font-semibold text-warn" : ""}`}>{t.renewal_date ? shortDate(t.renewal_date) : <span className="text-faint">Unknown</span>}</td>
                          {runsTech && (
                            <td className="tabular px-3 py-3 text-right text-xs">
                              {!k ? <span className="text-faint">—</span> : k.billing === "free" ? "Free" : k.amount == null ? <span className="text-faint">Unknown</span> : <>{money(k.amount, k.currency)}<span className="text-faint"> {TOOL_BILLING[k.billing as keyof typeof TOOL_BILLING]?.toLowerCase()}</span></>}
                            </td>
                          )}
                          <td className="px-6 py-3"><span className="flex flex-wrap gap-1"><LabelBadge map={TOOL_STATUS} value={t.status} />{t.access_status !== "active" && <LabelBadge map={ACCESS_STATUS} value={t.access_status} />}</span></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
          <div className="space-y-6">
            {runsTech ? (
              <>
                {missingKit > 0 && (
                  <Card>
                    <CardHeader title="Tools named in the kit" subtitle={`${missingKit} of ${KIT_TOOLS.length} aren't on the list yet. They're added with owner, cost and renewal left blank for you to confirm.`} />
                    <ActionForm action={addKitTools} className="border-t border-line px-6 py-4">
                      <SubmitButton size="sm" variant="secondary">Add the kit&apos;s tools</SubmitButton>
                    </ActionForm>
                  </Card>
                )}
                <Card>
                  <CardHeader title="Add a tool" icon={<Plus size={16} />} tile="violet" />
                  <ActionForm action={createTool} className="space-y-3 border-t border-line px-6 py-4">
                    <Field label="Name" htmlFor="t-name"><input id="t-name" name="name" required maxLength={120} className={inputClass} placeholder="e.g. Canva" /></Field>
                    <div className="grid grid-cols-2 gap-3">
                      <Field label="Category" htmlFor="t-cat"><select id="t-cat" name="category" className={inputClass}><Options map={TOOL_CATEGORIES} /></select></Field>
                      <Field label="Status" htmlFor="t-st"><select id="t-st" name="status" className={inputClass}><Options map={TOOL_STATUS} /></select></Field>
                    </div>
                    <Field label="What we use it for" htmlFor="t-pur"><input id="t-pur" name="purpose" maxLength={1000} className={inputClass} /></Field>
                    <div className="grid grid-cols-2 gap-3">
                      <Field label="Owner" htmlFor="t-owner"><select id="t-owner" name="owner_person_id" defaultValue={me.person_id} className={inputClass}><PersonOptions people={people} /></select></Field>
                      <Field label="Renews" htmlFor="t-ren"><input id="t-ren" name="renewal_date" type="date" className={inputClass} /></Field>
                    </div>
                    <SubmitButton>Add tool</SubmitButton>
                  </ActionForm>
                </Card>
              </>
            ) : (
              <Notice tone="accent" title="View only">Founders and technology keep the tool list and its costs.</Notice>
            )}
          </div>
        </div>
      ) : (
        <>
          <div className="mb-6">
            <Notice tone="plan" title="Read-only first, nothing connected">
              Integrations start read-only, in a sandbox, with credentials stored on the server. Tick each prerequisite with evidence as it&apos;s done. Connecting is switched off until an integration is built and reviewed; anything that writes, spends, posts or messages needs a founder&apos;s approval each time.
            </Notice>
          </div>
          <section className="mb-8">
            <h2 className="mb-3 text-sm font-semibold text-text">By hand, no connection</h2>
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              <Card className="flex flex-col p-5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-semibold text-text">Obsidian notes</div>
                    <div className="mt-0.5 text-xs text-muted">Choose individual Markdown notes, review them, and confirm before anything is sent. One-way; never the whole vault, never in the background.</div>
                  </div>
                  <Badge tone="muted"><Circle size={8} className="fill-current" /> Not connected</Badge>
                </div>
                <div className="mt-4 flex items-center justify-between gap-2 text-xs">
                  <span className="text-faint">{me.is_founder ? "Preview only: saving is switched off" : "Founders only"}</span>
                  <Link href="/tech/obsidian" className="font-semibold text-accent hover:underline">Choose notes →</Link>
                </div>
              </Card>
              <Card className="flex flex-col p-5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-semibold text-text">Slack alerts</div>
                    <div className="mt-0.5 text-xs text-muted">Opt-in alerts for a few events, with safe details only. Previewed with made-up data; no channel, no sending.</div>
                  </div>
                  <Badge tone="muted"><Circle size={8} className="fill-current" /> Not connected</Badge>
                </div>
                <div className="mt-4 flex items-center justify-between gap-2 text-xs">
                  <span className="text-faint">{me.is_founder ? "Preview only: sending is off" : "Founders only"}</span>
                  {me.is_founder && <Link href="/tech/slack" className="font-semibold text-accent hover:underline">Preview →</Link>}
                </div>
              </Card>
            </div>
          </section>
          <div className="space-y-8">
            {phases.map((ph) => (
              <section key={ph}>
                <h2 className="mb-3 text-sm font-semibold text-text">Phase {ph}</h2>
                <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                  {integrations.filter((i) => i.phase === ph).map((i) => {
                    const done = checksFor(i.provider);
                    const canTick = runsTech || i.owner_person_id === me.person_id;
                    return (
                      <Card key={i.provider} className="flex flex-col p-5">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="text-sm font-semibold text-text">{i.provider}</div>
                            <div className="mt-0.5 text-xs text-muted">{i.purpose}</div>
                          </div>
                          <Badge tone="muted"><Circle size={8} className="fill-current" /> Not connected</Badge>
                        </div>
                        <div className="mt-4 flex items-center justify-between text-[11px] font-medium uppercase tracking-wide text-faint">
                          <span>Before connecting</span>
                          <span className="tabular">{done.length}/{i.prerequisites.length}</span>
                        </div>
                        <ul className="mt-1.5 flex-1 space-y-2">
                          {i.prerequisites.map((p) => {
                            const c = done.find((x) => x.item === p);
                            return (
                              <li key={p} className="text-[13px]">
                                <div className="flex gap-2">
                                  {c ? <CheckCircle2 size={15} className="mt-0.5 shrink-0 text-good" /> : <Circle size={15} className="mt-0.5 shrink-0 text-faint" />}
                                  <span className={c ? "text-text" : "text-ink-3"}>{p}</span>
                                </div>
                                {c ? (
                                  <div className="ml-6 mt-0.5 text-xs text-muted">
                                    {c.evidence} · {who(c.done_by)}, {dateTime(c.done_at)}
                                    {canTick && (
                                      <ActionForm action={removeIntegrationCheck} className="inline space-y-0">
                                        {hidden("id", c.id)}
                                        <button type="submit" className="ml-2 text-xs font-semibold text-muted underline hover:text-danger">Untick</button>
                                      </ActionForm>
                                    )}
                                  </div>
                                ) : (
                                  canTick && (
                                    <details className="ml-6 mt-0.5">
                                      <summary className="cursor-pointer text-xs font-semibold text-accent">Mark done</summary>
                                      <ActionForm action={addIntegrationCheck} resetOnSuccess className="mt-1.5 space-y-2">
                                        {hidden("provider", i.provider)}
                                        {hidden("item", p)}
                                        <input name="evidence" required maxLength={1000} aria-label="Evidence" className={inputClass} placeholder="How you know: a link, who confirmed, when" />
                                        <SubmitButton size="sm">Save</SubmitButton>
                                      </ActionForm>
                                    </details>
                                  )
                                )}
                              </li>
                            );
                          })}
                        </ul>
                        <div className="mt-4 flex items-center justify-between gap-2 border-t border-line pt-3">
                          <span className="text-xs text-faint">Owner: {who(i.owner_person_id)} · {i.mode.replaceAll("_", " ")}</span>
                          <Button size="sm" disabled title={done.length < i.prerequisites.length ? "Finish the prerequisites first" : `The Phase ${i.phase} connector hasn't been built yet`}>
                            <Lock size={12} /> Connect
                          </Button>
                        </div>
                        <p className="mt-2 text-[11px] text-faint">
                          {done.length < i.prerequisites.length ? `Connect unlocks after all ${i.prerequisites.length} prerequisites and a reviewed connector build.` : "Prerequisites done. Connect unlocks once the connector is built and reviewed."}
                        </p>
                      </Card>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
        </>
      )}
    </>
  );
}
