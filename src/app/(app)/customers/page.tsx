import type { Metadata } from "next";
import { requireMember } from "@/lib/auth";
import { ComingLater, type Area } from "@/components/coming-later";

export const metadata: Metadata = { title: "Customers" };

const area: Area = {
  "title": "Customers",
  "stage": "Next build",
  "summary": "One record per customer across all three businesses: what they bought, what they're entitled to, and their health.",
  "why": "Customer records hold personal data. They come next, entered manually with consent, before any CRM import, so we never copy data we haven't mapped and approved.",
  "features": [
    "Customer and engagement records linked to offers and booked price versions",
    "Entitlements and legacy access, so promised access never changes silently",
    "Health, renewal dates and 14/7/1-day renewal reminders",
    "MRR from real contract lines (the engine is already built and tested)"
  ],
  "needs": [
    "Q1-006: existing-client entitlement list (Carl)",
    "Consent and data-retention rules confirmed",
    "Founder sign-off on the customer fields"
  ],
  "today": [
    {
      "label": "Membership & renewals project",
      "href": "/work?scope=all&state=all"
    },
    {
      "label": "Offer catalog",
      "href": "/offers"
    }
  ]
};

export default async function Page() {
  await requireMember();
  return <ComingLater area={area} />;
}
