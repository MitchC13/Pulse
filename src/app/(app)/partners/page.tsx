import type { Metadata } from "next";
import { requireMember } from "@/lib/auth";
import { ComingLater, type Area } from "@/components/coming-later";

export const metadata: Metadata = { title: "Partners" };

const area: Area = {
  "title": "Partners",
  "stage": "Next build",
  "summary": "Brokerage partners, co-sell vs bulk deals, and commission settlements.",
  "why": "Partner contracts and payouts need approval and effective dates. No partner agreement is assumed signed, so nothing is shown as live.",
  "features": [
    "Partner records with the agreement version and effective date",
    "Co-sell commission and refund adjustments (engine already tested)",
    "Settlement statements that require founder approval",
    "Partner-sourced sales in the forecast"
  ],
  "needs": [
    "Partner terms approved (P-PART project)",
    "Founder approval of the payout policy"
  ],
  "today": [
    {
      "label": "Partner pilot project",
      "href": "/work?scope=all"
    },
    {
      "label": "Commission rate in scenarios",
      "href": "/finance"
    }
  ]
};

export default async function Page() {
  await requireMember();
  return <ComingLater area={area} />;
}
