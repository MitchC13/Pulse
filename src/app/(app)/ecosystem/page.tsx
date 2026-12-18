import { Network } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { requireMember } from "@/lib/auth";
import { getBusinesses, getOffers, getWorkGraph } from "@/lib/data";
import { BUSINESS_COLOR, Card, CardHeader, PageHeader } from "@/components/ui";
import { priceText } from "@/components/offer-bits";

export const metadata: Metadata = { title: "Ecosystem" };

const KIND_COLOR: Record<string, string> = { ascension: "#4f46e5", upsell: "#157f4f", credit: "#a15c07", feeds: "#236aa0", tooling: "#8b91a7" };
const KIND_LABEL: Record<string, string> = { ascension: "Ascension", upsell: "Upsell", credit: "Credit", feeds: "Feeds / referral", tooling: "Tooling" };

const W = 210, H = 58, COL = 300, ROW = 84, PAD = 40, TOP = 56;

export default async function EcosystemPage() {
  await requireMember();
  const [{ offers, routes }, businesses, { tasks }] = await Promise.all([getOffers(), getBusinesses(), getWorkGraph()]);
  const cols = businesses.filter((b) => offers.some((o) => o.business_id === b.id));
  const pos = new Map<string, { x: number; y: number }>();
  cols.forEach((b, ci) => {
    offers.filter((o) => o.business_id === b.id).forEach((o, ri) => pos.set(o.id, { x: PAD + ci * COL, y: TOP + ri * ROW }));
  });
  const width = PAD * 2 + (cols.length - 1) * COL + W;
  const height = TOP + Math.max(...cols.map((b) => offers.filter((o) => o.business_id === b.id).length)) * ROW + 20;
  const openTasks = (oid: string) => tasks.filter((t) => t.offer_id === oid && t.state !== "done" && t.state !== "cancelled").length;

  const edge = (from: { x: number; y: number }, to: { x: number; y: number }) => {
    const fy = from.y + H / 2, ty = to.y + H / 2;
    if (from.x === to.x) {
      const x = from.x + W;
      const bulge = 40 + Math.abs(ty - fy) * 0.15;
      return `M ${x} ${fy} C ${x + bulge} ${fy}, ${x + bulge} ${ty}, ${x} ${ty}`;
    }
    const forward = to.x > from.x;
    const sx = forward ? from.x + W : from.x;
    const ex = forward ? to.x : to.x + W;
    const mid = (sx + ex) / 2;
    return `M ${sx} ${fy} C ${mid} ${fy}, ${mid} ${ty}, ${ex} ${ty}`;
  };

  return (
    <>
      <PageHeader
        icon={<Network />}
        title="Ecosystem"
        subtitle="How the three businesses feed each other: every offer, and the routes a customer takes between them. Built from the live offer catalog."
      />
      <Card className="overflow-hidden">
        <CardHeader
          title="Offer map"
          subtitle="Click an offer for prices, routes and linked work."
          action={
            <div className="hidden flex-wrap gap-3 text-[11px] text-muted sm:flex">
              {Object.entries(KIND_LABEL).map(([k, l]) => (
                <span key={k} className="inline-flex items-center gap-1.5"><span className="h-0.5 w-4 rounded" style={{ background: KIND_COLOR[k] }} /> {l}</span>
              ))}
            </div>
          }
        />
        <div className="overflow-x-auto bg-[radial-gradient(circle_at_1px_1px,#e2def5_1px,transparent_0)] [background-size:20px_20px]">
          <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Offer routes between businesses" className="mx-auto block">
            <defs>
              {Object.entries(KIND_COLOR).map(([k, c]) => (
                <marker key={k} id={`arrow-${k}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                  <path d="M0,0 L10,5 L0,10 z" fill={c} />
                </marker>
              ))}
            </defs>
            {cols.map((b, ci) => (
              <g key={b.id}>
                <circle cx={PAD + ci * COL + 6} cy={24} r={5} fill={BUSINESS_COLOR[b.id]} />
                <text x={PAD + ci * COL + 18} y={28} fontSize={13} fontWeight={600} fill="#12122a">{b.name}</text>
              </g>
            ))}
            {routes.map((r) => {
              const a = pos.get(r.from_offer_id), b = pos.get(r.to_offer_id);
              if (!a || !b) return null;
              return (
                <path key={r.id} d={edge(a, b)} fill="none" stroke={KIND_COLOR[r.kind] ?? "#8b91a7"} strokeWidth={1.6} strokeOpacity={0.75} markerEnd={`url(#arrow-${r.kind})`}>
                  <title>{`${offers.find((o) => o.id === r.from_offer_id)?.name} → ${offers.find((o) => o.id === r.to_offer_id)?.name}: ${r.label}${r.rule ? ` (${r.rule})` : ""}`}</title>
                </path>
              );
            })}
            {offers.map((o) => {
              const p = pos.get(o.id);
              if (!p) return null;
              const shown = o.current ?? o.latest;
              const n = openTasks(o.id);
              return (
                <Link key={o.id} href={`/offers/${o.id}`}>
                  <g className="cursor-pointer [&:hover>rect:first-child]:stroke-[#5b5bf6]">
                    <rect x={p.x} y={p.y} width={W} height={H} rx={14} fill="#fff" stroke="#dcd8ee" />
                    <rect x={p.x} y={p.y + 10} width={3} height={H - 20} rx={1.5} fill={BUSINESS_COLOR[o.business_id]} />
                    <text x={p.x + 14} y={p.y + 23} fontSize={12.5} fontWeight={600} fill="#12122a">{o.name.length > 27 ? o.name.slice(0, 26) + "…" : o.name}</text>
                    <text x={p.x + 14} y={p.y + 42} fontSize={11} fill="#5d5b7a">
                      {priceText(shown)}
                      {shown && shown.approval_status !== "approved" ? " · proposed" : ""}
                    </text>
                    {n > 0 && (
                      <g>
                        <rect x={p.x + W - 30} y={p.y + 8} width={22} height={16} rx={8} fill="#eceafd" />
                        <text x={p.x + W - 19} y={p.y + 19.5} fontSize={10} fontWeight={600} textAnchor="middle" fill="#5b5bf6">{n}</text>
                        <title>{`${n} open linked tasks`}</title>
                      </g>
                    )}
                  </g>
                </Link>
              );
            })}
          </svg>
        </div>
      </Card>

      <Card className="mt-6">
        <CardHeader title="Routes" subtitle={`${routes.length} connections`} />
        <ul className="divide-y divide-line border-t border-line">
          {routes.map((r) => (
            <li key={r.id} className="flex flex-wrap items-baseline gap-x-2 gap-y-1 px-6 py-2.5 text-[13px]">
              <span className="h-0.5 w-4 shrink-0 translate-y-[-3px] rounded" style={{ background: KIND_COLOR[r.kind] }} />
              <Link href={`/offers/${r.from_offer_id}`} className="font-medium hover:underline">{offers.find((o) => o.id === r.from_offer_id)?.name}</Link>
              <span className="text-faint">→</span>
              <Link href={`/offers/${r.to_offer_id}`} className="font-medium hover:underline">{offers.find((o) => o.id === r.to_offer_id)?.name}</Link>
              <span className="text-muted">· {r.label}</span>
              {r.rule && <span className="w-full pl-6 text-xs text-faint">{r.rule}</span>}
            </li>
          ))}
        </ul>
      </Card>
    </>
  );
}
