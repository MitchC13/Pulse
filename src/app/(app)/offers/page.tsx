import type { Metadata } from "next";
import Link from "next/link";
import { requireMember } from "@/lib/auth";
import { getBusinesses, getOffers } from "@/lib/data";
import { shortDate } from "@/lib/format";
import { BUSINESS_COLOR, Card, Notice, PageHeader } from "@/components/ui";
import { VersionStatus, priceText } from "@/components/offer-bits";

export const metadata: Metadata = { title: "Offers" };

export default async function OffersPage() {
  await requireMember();
  const [{ offers }, businesses] = await Promise.all([getOffers(), getBusinesses()]);
  const noneApproved = offers.every((o) => !o.current);
  return (
    <>
      <PageHeader
        title="Offer catalog"
        subtitle="Every product across the group, with dated price versions. Prices change only through approval; sold contracts keep their booked price."
      />
      {noneApproved && (
        <div className="mb-6">
          <Notice tone="plan" title="Catalog prices are proposals">
            The seeded prices are drafts until a founder approves them (task Q1-001). Open an offer and submit its draft, then approve it in Approvals.
          </Notice>
        </div>
      )}
      <div className="space-y-8">
        {businesses.map((b) => {
          const list = offers.filter((o) => o.business_id === b.id);
          if (!list.length) return null;
          return (
            <section key={b.id}>
              <div className="mb-3 flex items-center gap-2">
                <span className="size-2.5 rounded-full" style={{ background: BUSINESS_COLOR[b.id] }} />
                <h2 className="text-sm font-semibold text-text">{b.name}</h2>
                {b.role_summary && <span className="truncate text-xs text-faint">· {b.role_summary}</span>}
              </div>
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {list.map((o) => {
                  const shown = o.current ?? o.latest;
                  return (
                    <Link key={o.id} href={`/offers/${o.id}`} className="group">
                      <Card className="h-full p-5 transition-shadow group-hover:shadow-[var(--shadow-pop)]">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="font-mono text-[10px] text-faint">{o.id}</div>
                            <h3 className="mt-0.5 text-sm font-semibold text-text">{o.name}</h3>
                          </div>
                          <span className="h-6 w-1 shrink-0 rounded-full" style={{ background: BUSINESS_COLOR[o.business_id] }} />
                        </div>
                        <div className="mt-4 text-lg font-semibold tabular tracking-tight text-text">{priceText(shown)}</div>
                        <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px] text-muted">
                          {shown && <VersionStatus status={shown.approval_status} />}
                          {shown && <span>v{shown.version} · from {shortDate(shown.effective_date)}</span>}
                          {o.scheduled && <span className="text-accent">· new price {shortDate(o.scheduled.effective_date)}</span>}
                        </div>
                        {o.icp && <p className="mt-3 line-clamp-2 text-xs text-muted">{o.icp}</p>}
                      </Card>
                    </Link>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>
    </>
  );
}
