import type { Metadata } from "next";
import Link from "next/link";
import { CircleAlert, PackageCheck, Wrench } from "lucide-react";
import { requireMember } from "@/lib/auth";
import { getCrm } from "@/lib/crm";
import { getWorkGraph } from "@/lib/data";
import { ENGAGEMENT_STATUS } from "@/lib/crm-labels";
import { shortDate } from "@/lib/format";
import { Avatar, Card, CardHeader, Empty, PageHeader, Segmented, Stat } from "@/components/ui";
import { EngagementBadge, money } from "@/components/crm-bits";
import { ProgressBar, TaskList, byUrgency } from "@/components/task-bits";

export const metadata: Metadata = { title: "Delivery" };

export default async function DeliveryPage({ searchParams }: PageProps<"/delivery">) {
  const me = await requireMember();
  const sp = await searchParams;
  const status = typeof sp.status === "string" && sp.status in ENGAGEMENT_STATUS ? sp.status : "live";
  const [crm, graph] = await Promise.all([getCrm(), getWorkGraph()]);

  const onboardingTasks = graph.tasks.filter((t) => t.engagement_id);
  const openTasks = onboardingTasks.filter((t) => t.state !== "done" && t.state !== "cancelled");
  const mine = openTasks.filter((t) => t.owner_person_id === me.person_id && !t.waiting).sort(byUrgency);
  const blocked = openTasks.filter((t) => t.state === "blocked" || t.overdue).sort(byUrgency);

  let list = crm.engagements;
  if (status === "live") list = list.filter((e) => e.status === "onboarding" || e.status === "active");
  else list = list.filter((e) => e.status === status);

  const href = (s: string) => (s === "live" ? "/delivery" : `/delivery?status=${s}`);

  return (
    <>
      <PageHeader
        icon={<Wrench />}
        title="Delivery"
        subtitle="Every sale becomes onboarding work: a checklist from the offer's template, assigned to the right people and chained in order."
      />

      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <Stat label="Onboarding now" value={crm.engagements.filter((e) => e.status === "onboarding").length} icon={<PackageCheck size={17} />} tile="violet" sub="Sales still being set up" />
        <Stat label="My next steps" value={mine.length} icon={<Wrench size={17} />} tile="blue" sub="Ready for you to do" />
        <Stat label="Blocked or late" value={blocked.length} icon={<CircleAlert size={17} />} tile="pink" sub="Onboarding steps needing help" tone={blocked.length ? "danger" : undefined} />
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 xl:grid-cols-[minmax(0,1fr)_420px]">
        <Card>
          <CardHeader title="Customers in delivery" subtitle="You see the customers you work with; founders see all." />
          <div className="px-6 pb-4">
            <Segmented
              label="Status"
              items={[
                { label: "Live", href: href("live"), active: status === "live" },
                { label: "Paused", href: href("paused"), active: status === "paused" },
                { label: "Completed", href: href("completed"), active: status === "completed" },
                { label: "Cancelled", href: href("cancelled"), active: status === "cancelled" },
              ]}
            />
          </div>
          {list.length === 0 ? (
            <Empty title="No one here">Customers appear here when a deal is marked won.</Empty>
          ) : (
            <ul className="divide-y divide-line border-t border-line">
              {list.map((e) => {
                const a = crm.accountById.get(e.account_id);
                const t = onboardingTasks.filter((x) => x.engagement_id === e.id && x.required && x.state !== "cancelled");
                const done = t.filter((x) => x.state === "done").length;
                const next = t.filter((x) => x.state !== "done" && !x.waiting).sort(byUrgency)[0];
                const success = e.success_person_id ? crm.personById.get(e.success_person_id) : null;
                return (
                  <li key={e.id} className="px-6 py-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <Link href={`/customers/${e.account_id}?tab=delivery`} className="font-semibold text-ink hover:text-accent">
                          {a?.name ?? "Customer"}
                        </Link>
                        <div className="text-xs text-muted">
                          {crm.offerById.get(e.offer_id)?.name ?? e.offer_id} · started {shortDate(e.start_date)} · {money(e.sold_amount, e.currency)}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        {success && (
                          <span className="flex items-center gap-1.5 text-xs text-muted" title="Member success">
                            <Avatar name={success.name} size={20} /> {success.name}
                          </span>
                        )}
                        <EngagementBadge status={e.status} />
                      </div>
                    </div>
                    {t.length > 0 && (
                      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5">
                        <ProgressBar value={done / t.length} className="min-w-28 max-w-56 flex-1" tone={done === t.length ? "good" : "accent"} />
                        <span className="tabular text-xs text-muted">{done}/{t.length}</span>
                        {next && (
                          <Link href={`/tasks/${next.id}`} className="min-w-0 max-w-full truncate text-xs text-accent hover:underline">
                            Next: {next.title.split(" · ")[0]} ({next.owner?.name ?? "unassigned"})
                          </Link>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        <div className="space-y-6">
          <Card>
            <CardHeader title="My onboarding steps" subtitle="Ready now: nothing they depend on is open." />
            <div className="border-t border-line">
              <TaskList tasks={mine} compact showOwner={false} empty={<Empty title="Nothing for you right now" />} />
            </div>
          </Card>
          {blocked.length > 0 && (
            <Card>
              <CardHeader title="Blocked or late" />
              <div className="border-t border-line">
                <TaskList tasks={blocked.slice(0, 10)} compact />
              </div>
            </Card>
          )}
        </div>
      </div>
      <p className="mt-3 text-xs text-faint">Checklists come from each offer&apos;s delivery template. Editing templates in the app comes later; until then a founder changes them.</p>
    </>
  );
}
