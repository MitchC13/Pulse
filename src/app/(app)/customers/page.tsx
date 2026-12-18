import type { Metadata } from "next";
import Link from "next/link";
import { FileUp, HandCoins, Plus, UserRoundCheck, UsersRound, UserRoundPlus } from "lucide-react";
import { requireMember } from "@/lib/auth";
import { getCrm } from "@/lib/crm";
import { ACCOUNT_STATUS, KINDS } from "@/lib/crm-labels";
import { shortDate } from "@/lib/format";
import { Avatar, ButtonLink, Card, Empty, PageHeader, Segmented, Stat, buttonClass, cn, inputClass } from "@/components/ui";
import { AccountStatusBadge, HealthBadge } from "@/components/crm-bits";

export const metadata: Metadata = { title: "Customers" };

const SELL_ROLES = ["founder", "sales", "member_success", "marketing"];

export default async function CustomersPage({ searchParams }: PageProps<"/customers">) {
  const me = await requireMember();
  const sp = await searchParams;
  const get = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : "");
  const status = ["customer", "prospect", "former", "archived", "all"].includes(get("status")) ? get("status") : "active";
  const scope = get("scope") === "mine" ? "mine" : "all";
  const q = get("q").trim().toLowerCase();

  const crm = await getCrm();
  const canSell = SELL_ROLES.includes(me.role);
  const primary = new Map<string, (typeof crm.contacts)[number]>();
  for (const c of crm.contacts) if (!primary.has(c.account_id) || c.is_primary) primary.set(c.account_id, c);

  let list = crm.accounts;
  if (status === "active") list = list.filter((a) => a.status === "customer" || a.status === "prospect");
  else if (status !== "all") list = list.filter((a) => a.status === status);
  if (scope === "mine") list = list.filter((a) => a.owner_person_id === me.person_id || a.success_person_id === me.person_id);
  if (q)
    list = list.filter((a) => {
      const c = primary.get(a.id);
      return a.name.toLowerCase().includes(q) || (c?.email ?? "").includes(q) || (c?.full_name ?? "").toLowerCase().includes(q);
    });

  const openDeals = new Map<string, number>();
  for (const o of crm.opportunities) if (o.stage !== "won" && o.stage !== "lost") openDeals.set(o.account_id, (openDeals.get(o.account_id) ?? 0) + 1);

  const count = (s: string) => crm.accounts.filter((a) => a.status === s).length;
  const onboarding = crm.engagements.filter((e) => e.status === "onboarding").length;
  const unconfirmed = crm.collections.filter((c) => c.status === "unconfirmed").length;

  const href = (patch: Record<string, string>) => {
    const p = new URLSearchParams();
    const merged = { status, scope, q: get("q"), ...patch };
    for (const [k, v] of Object.entries(merged)) if (v && !(k === "status" && v === "active") && !(k === "scope" && v === "all")) p.set(k, v);
    const s = p.toString();
    return `/customers${s ? `?${s}` : ""}`;
  };

  return (
    <>
      <PageHeader
        icon={<UsersRound />}
        title="Customers"
        subtitle={
          me.is_founder
            ? "Every customer and prospect across the group: who they are, what they bought, who owns them."
            : "The customers and prospects you own or look after. Founders see everyone."
        }
        actions={
          canSell ? (
            <>
              <ButtonLink href="/customers/import">
                <FileUp size={15} /> Import spreadsheet
              </ButtonLink>
              <ButtonLink href="/customers/new" variant="primary">
                <Plus size={15} /> Add customer
              </ButtonLink>
            </>
          ) : (
            <span className={cn(buttonClass("secondary"), "cursor-not-allowed opacity-60")} title="Viewers and technology roles can't add customers.">
              <Plus size={15} /> Add customer
            </span>
          )
        }
      />

      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Customers" value={count("customer")} icon={<UserRoundCheck size={17} />} tile="green" sub="Bought at least once" href={href({ status: "customer" })} />
        <Stat label="Prospects" value={count("prospect")} icon={<UserRoundPlus size={17} />} tile="blue" sub="Not bought yet" href={href({ status: "prospect" })} />
        <Stat label="Onboarding" value={onboarding} icon={<UsersRound size={17} />} tile="violet" sub="Sales still being set up" href="/delivery" />
        <Stat
          label="Payments to confirm"
          value={unconfirmed}
          icon={<HandCoins size={17} />}
          tile="orange"
          sub={me.is_founder ? "Recorded by sales, waiting for you" : "You recorded; a founder confirms"}
          href={me.is_founder ? "/approvals#payments" : undefined}
        />
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Segmented
          label="Status"
          items={[
            { label: "Active", href: href({ status: "active" }), active: status === "active" },
            { label: "Customers", href: href({ status: "customer" }), active: status === "customer" },
            { label: "Prospects", href: href({ status: "prospect" }), active: status === "prospect" },
            { label: "Former", href: href({ status: "former" }), active: status === "former" },
            { label: "All", href: href({ status: "all" }), active: status === "all" },
          ]}
        />
        {me.is_founder && (
          <Segmented
            label="Owner"
            items={[
              { label: "Everyone", href: href({ scope: "all" }), active: scope === "all" },
              { label: "Mine", href: href({ scope: "mine" }), active: scope === "mine" },
            ]}
          />
        )}
        <form className="ml-auto flex items-center gap-2" action="/customers">
          {status !== "active" && <input type="hidden" name="status" value={status} />}
          {scope !== "all" && <input type="hidden" name="scope" value={scope} />}
          <input name="q" defaultValue={get("q")} placeholder="Search name or email" aria-label="Search customers" className={cn(inputClass, "h-9 !w-56 rounded-full py-0 text-xs")} />
        </form>
      </div>

      <Card>
        {list.length === 0 ? (
          <Empty
            title={crm.accounts.length === 0 ? "No customers yet" : "Nothing matches"}
            action={
              crm.accounts.length === 0 && canSell ? (
                <div className="flex flex-wrap justify-center gap-2">
                  <ButtonLink href="/customers/import" size="sm">
                    <FileUp size={14} /> Import your spreadsheet
                  </ButtonLink>
                  <ButtonLink href="/customers/new" variant="primary" size="sm">
                    <Plus size={14} /> Add one
                  </ButtonLink>
                </div>
              ) : undefined
            }
          >
            {crm.accounts.length === 0
              ? "Bring in your existing customers from a CSV (for example a HighLevel export), or add them one at a time. Nothing is imported automatically."
              : "Try another filter or search."}
          </Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-sm">
              <thead>
                <tr className="border-b border-line text-left text-xs font-semibold text-faint">
                  <th className="px-6 py-3 font-semibold">Customer</th>
                  <th className="px-3 py-3 font-semibold">Main contact</th>
                  <th className="px-3 py-3 font-semibold">Status</th>
                  <th className="px-3 py-3 font-semibold">Owner</th>
                  <th className="px-3 py-3 text-right font-semibold">Open deals</th>
                  <th className="px-6 py-3 text-right font-semibold">Added</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {list.map((a) => {
                  const c = primary.get(a.id);
                  const owner = a.owner_person_id ? crm.personById.get(a.owner_person_id) : null;
                  return (
                    <tr key={a.id} className="group hover:bg-[#faf9ff]">
                      <td className="px-6 py-3.5">
                        <Link href={`/customers/${a.id}`} className="font-semibold text-ink group-hover:text-accent">
                          {a.name}
                        </Link>
                        <div className="text-xs text-faint">
                          {KINDS[a.kind]}
                          {a.region ? ` · ${a.region}` : ""}
                          {a.external_source && a.external_source !== "manual" ? " · imported" : ""}
                        </div>
                      </td>
                      <td className="px-3 py-3.5">
                        {c ? (
                          <>
                            <div className="text-text">{c.full_name}</div>
                            <div className="text-xs text-faint">{c.email ?? c.phone ?? "No email"}</div>
                          </>
                        ) : (
                          <span className="text-faint">—</span>
                        )}
                      </td>
                      <td className="px-3 py-3.5">
                        <div className="flex flex-wrap gap-1">
                          <AccountStatusBadge status={a.status} />
                          {a.status === "customer" && <HealthBadge health={a.health} />}
                        </div>
                      </td>
                      <td className="px-3 py-3.5">
                        {owner ? (
                          <span className="flex items-center gap-2">
                            <Avatar name={owner.name} size={22} />
                            {owner.name}
                          </span>
                        ) : (
                          <span className="text-faint">Unassigned</span>
                        )}
                      </td>
                      <td className="tabular px-3 py-3.5 text-right">{openDeals.get(a.id) ?? 0}</td>
                      <td className="px-6 py-3.5 text-right text-xs text-faint">{shortDate(a.created_at)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <p className="mt-3 text-xs text-faint">
        {list.length} shown · {ACCOUNT_STATUS.customer.label}s are created automatically when a deal is won. No borrower or banking data is stored here.
      </p>
    </>
  );
}
