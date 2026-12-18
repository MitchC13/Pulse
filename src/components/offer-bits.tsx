import type { OfferVersion } from "@/lib/data";
import { usd } from "@/lib/format";
import { Badge } from "./ui";

export const BILLING_LABEL: Record<string, string> = {
  one_time: "one-time", monthly: "/ month", annual: "/ year", usage: "usage", production: "per production",
};

export function priceText(v: Pick<OfferVersion, "price_usd" | "billing"> | null) {
  if (!v) return "No price";
  if (v.price_usd === null) return "Price not set";
  return `${usd(v.price_usd)} ${BILLING_LABEL[v.billing] ?? ""}`.trim();
}

export function VersionStatus({ status }: { status: OfferVersion["approval_status"] }) {
  const m = {
    draft: { tone: "muted" as const, label: "Draft" },
    pending: { tone: "warn" as const, label: "Awaiting approval" },
    approved: { tone: "good" as const, label: "Approved" },
    rejected: { tone: "danger" as const, label: "Rejected" },
    superseded: { tone: "muted" as const, label: "Superseded" },
  }[status];
  return <Badge tone={m.tone}>{m.label}</Badge>;
}
