import type { Metadata } from "next";
import { BriefcaseBusiness, CircleAlert, HandCoins, Percent, Plus, Trophy, UsersRound } from "lucide-react";
import { requireMember } from "@/lib/auth";
import { funnelMetrics, getCrm } from "@/lib/crm";
import { OPEN_STAGES, PIPELINES, STAGE, keysOf } from "@/lib/crm-labels";
import { pct } from "@/lib/format";
import { ButtonLink, Card, CardHeader, Empty, Notice, PageHeader, Segmented, Stat, buttonClass, cn, inputClass } from "@/components/ui";
import { getAttributionOptions } from "@/lib/ops";
import Link from "next/link";
import { DealCard, money } from "@/components/crm-bits";

export const metadata: Metadata = { title: "Sales" };

export default async function SalesPage({ searchParams }: PageProps<"/sales">) {
  const me = await requireMember();
  const sp = await searchParams;
  const get = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : "");
  const pipeline = keysOf(PIPELINES).includes(get("pipeline") as keyof typeof PIPELINES) ? get("pipeline") : "";
  // Deals credited to a campaign, workshop, partner or event (links from those pages).
  const ATTR = ["campaign", "workshop", "partner", "event"] as const;
  const attrKey = ATTR.find((k) => /^[0-9a-f-]{36}$/.test(get(k)));
  const attrId = attrKey ? get(attrKey) : "";
  const scope = get("scope") === "mine" || (!me.is_founder && !attrKey && get("scope") !== "all") ? "mine" : "all";
  const owner = me.is_founder ? get("owner") : "";
  const view = get("view") === "closed" ? "closed" : "board";

  const [crm, attrOptions] = await Promise.all([getCrm(), attrKey ? getAttributionOptions() : null]);
  const attrLabel = attrKey && attrOptions ? attrOptions[`${attrKey}s`].find((x) => x.id === attrId)?.label ?? "a record you can't see" : "";
  const canSell = ["founder", "sales", "member_success", "marketing"].includes(me.role);
  let deals = crm.opportunities;
  if (pipeline) deals = deals.filter((o) => o.pipeline === pipeline);
  if (scope === "mine") deals = deals.filter((o) => o.owner_person_id === me.person_id);
  if (owner) deals = deals.filter((o) => o.owner_person_id === owner);
  if (attrKey) deals = deals.filter((o) => o[`${attrKey}_id`] === attrId);

  const m = funnelMetrics(deals, crm.heldIds);
  const wonIds = new Set(deals.filter((o) => o.stage === "won").map((o) => o.id));
  const sold = crm.engagements.filter((e) => e.opportunity_id && wonIds.has(e.opportunity_id) && e.currency === "USD").reduce((s, e) => s + e.sold_amount, 0);
  const pay = crm.collections.filter((c) => c.opportunity_id && deals.some((o) => o.id === c.opportunity_id));
  const engIds = new Set(crm.engagements.filter((e) => e.opportunity_id && wonIds.has(e.opportunity_id)).map((e) => e.id));
  const payments = crm.collections.filter((c) => pay.includes(c) || (c.engagement_id && engIds.has(c.engagement_id)));
  const confirmed = payments.filter((c) => c.status === "confirmed" && c.currency === "USD").reduce((s, c) => s + c.amount, 0);
  const waiting = payments.filter((c) => c.status === "unconfirmed" && c.currency === "USD").reduce((s, c) => s + c.amount, 0);
  const attention = deals.filter((o) => o.callMissing || o.nextOverdue);

  const href = (patch: Record<string, string>) => {
    const p = new URLSearchParams();
    const merged: Record<string, string> = { pipeline, scope, owner, view, ...(attrKey ? { [attrKey]: attrId } : {}), ...patch };
    for (const [k, v] of Object.entries(merged)) {
      if (!v || (k === "view" && v === "board")) continue;
      if (k === "scope" && ((me.is_founder && v === "all") || (!me.is_founder && v === "mine"))) continue;
      p.set(k, v);
    }
    const s = p.toString();
    return `/sales${s ? `?${s}` : ""}`;
  };

  return (
    <>
      <PageHeader
        icon={<BriefcaseBusiness />}
        title="Sales"
        subtitle="Every deal from first contact to won or lost. Booked calls need an outcome; won deals start onboarding automatically."
        actions={
          canSell ? (
            <ButtonLink href="/sales/new" variant="primary">
              <Plus size={15} /> New deal
            </ButtonLink>
          ) : (
            <span className={cn(buttonClass("secondary"), "cursor-not-allowed opacity-60")} title="Your role can view deals but not add them.">
              <Plus size={15} /> New deal
            </span>
          )
        }
      />
      {attrKey && (
        <div className="mb-5">
          <Notice tone="accent" title={`Deals credited to the ${attrKey}: ${attrLabel}`}>
            Only deals whose source is set to this {attrKey} are shown. <Link href={href({ [attrKey]: "" })} className="font-semibold underline">Show all deals</Link>
          </Notice>
        </div>
      )}

      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Open deals" value={m.open} icon={<UsersRound size={17} />} tile="blue" sub={`${money(m.pipelineValue)} quoted${m.unpriced ? ` · ${m.unpriced} without a quote` : ""}`} />
        <Stat
          label="Show rate"
          value={m.showRate === null ? "Unknown" : pct(m.showRate, 0)}
          icon={<Percent size={17} />}
          tile="violet"
          sub={m.showRate === null ? "No calls held or missed yet" : `${m.held} held · ${m.noShows} no-show${m.noShows === 1 ? "" : "s"}`}
        />
        <Stat
          label="Close rate"
          value={m.closeRate === null ? "Unknown" : pct(m.closeRate, 0)}
          icon={<Trophy size={17} />}
          tile="green"
          sub={m.closeRate === null ? "No calls held yet" : `${m.won} won of ${m.held} held calls · ${money(sold)} sold`}
        />
        <Stat
          label="Collected"
          value={money(confirmed)}
          icon={<HandCoins size={17} />}
          tile="orange"
          sub={waiting > 0 ? `${money(waiting)} waiting for a founder to confirm` : "Confirmed by a founder (USD)"}
          href={me.is_founder && waiting > 0 ? "/approvals#payments" : undefined}
        />
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Segmented
          label="View"
          items={[
            { label: "Pipeline", href: href({ view: "board" }), active: view === "board" },
            { label: "Closed", href: href({ view: "closed" }), active: view === "closed", count: m.won + m.lost },
          ]}
        />
        <Segmented
          label="Owner"
          items={[
            { label: "Mine", href: href({ scope: "mine", owner: "" }), active: scope === "mine" },
            { label: me.is_founder ? "Everyone" : "All I can see", href: href({ scope: "all" }), active: scope === "all" && !owner },
          ]}
        />
        <form className="ml-auto flex flex-wrap items-center gap-2" action="/sales">
          {view !== "board" && <input type="hidden" name="view" value={view} />}
          <input type="hidden" name="scope" value={scope} />
          <select name="pipeline" defaultValue={pipeline} aria-label="Pipeline" className={cn(inputClass, "h-9 !w-auto rounded-full py-0 pr-8 text-xs")}>
            <option value="">All pipelines</option>
            {keysOf(PIPELINES).map((p) => (
              <option key={p} value={p}>{PIPELINES[p]}</option>
            ))}
          </select>
          {me.is_founder && (
            <select name="owner" defaultValue={owner} aria-label="Owner" className={cn(inputClass, "h-9 !w-auto rounded-full py-0 pr-8 text-xs")}>
              <option value="">Any owner</option>
              {crm.people.filter((p) => p.status !== "revoked" && ["founder", "sales", "member_success", "marketing"].includes(p.role)).map((p) => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </select>
          )}
          <button className={buttonClass("secondary", "sm")}>Filter</button>
        </form>
      </div>

      {attention.length > 0 && view === "board" && (
        <Card className="mb-6 border-danger/25">
          <CardHeader title="Needs attention" subtitle="Calls whose time has passed without an outcome, and next steps past their date." icon={<CircleAlert size={17} />} tile="pink" />
          <div className="grid gap-3 border-t border-line p-5 sm:grid-cols-2 xl:grid-cols-4">
            {attention.slice(0, 8).map((o) => (
              <DealCard key={o.id} o={o} showStage />
            ))}
          </div>
        </Card>
      )}

      {view === "board" ? (
        crm.opportunities.length === 0 ? (
          <Card>
            <Empty title="No deals yet" action={canSell ? <ButtonLink href="/sales/new" variant="primary" size="sm"><Plus size={14} /> Add the first deal</ButtonLink> : undefined}>
              Add a deal when someone registers for a workshop or books a call. Nothing is pulled from HighLevel until that connection is approved.
            </Empty>
          </Card>
        ) : (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
            {OPEN_STAGES.map((s) => {
              const col = deals.filter((o) => o.stage === s);
              const value = col.reduce((a, o) => a + (o.quoted_amount ?? 0), 0);
              return (
                <section key={s} aria-label={STAGE[s].label} className="rounded-[var(--radius-card)] border border-line bg-[#f1f0fb] p-3">
                  <div className="mb-3 flex items-center justify-between px-1.5 pt-1">
                    <div>
                      <div className="text-sm font-bold text-ink">
                        {STAGE[s].label} <span className="tabular ml-1 text-faint">{col.length}</span>
                      </div>
                      <div className="text-[11px] text-faint">{STAGE[s].hint}</div>
                    </div>
                    <span className="tabular text-xs font-semibold text-muted">{value ? money(value) : ""}</span>
                  </div>
                  <div className="space-y-3">
                    {col.length === 0 ? <div className="rounded-2xl border border-dashed border-line-strong px-3 py-6 text-center text-xs text-faint">None</div> : col.map((o) => <DealCard key={o.id} o={o} />)}
                  </div>
                </section>
              );
            })}
          </div>
        )
      ) : (
        <Card>
          <CardHeader title="Closed deals" subtitle="Won deals created a sale and onboarding; lost deals keep their reason." />
          {deals.filter((o) => o.stage === "won" || o.stage === "lost").length === 0 ? (
            <Empty title="Nothing closed yet" />
          ) : (
            <div className="grid gap-4 border-t border-line p-6 sm:grid-cols-2 xl:grid-cols-4">
              {deals
                .filter((o) => o.stage === "won" || o.stage === "lost")
                .sort((a, b) => (b.closed_at ?? "").localeCompare(a.closed_at ?? ""))
                .map((o) => (
                  <DealCard key={o.id} o={o} showStage />
                ))}
            </div>
          )}
        </Card>
      )}
      <p className="mt-3 text-xs text-faint">
        Show rate = held ÷ (held + no-shows). Close rate = won ÷ held calls. Both are Unknown until there&apos;s something to count. Mortgage (Conquer) deals stay out of PULSE.
      </p>
    </>
  );
}
