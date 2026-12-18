import type { Metadata } from "next";
import { requireMember } from "@/lib/auth";
import { ComingLater, type Area } from "@/components/coming-later";

export const metadata: Metadata = { title: "Delivery" };

const area: Area = {
  "title": "Delivery",
  "stage": "Next build",
  "summary": "Implementations, coaching and SEO fulfilment: capacity, onboarding SOPs and blockers.",
  "why": "Delivery templates come right after customer records, because each delivery belongs to a customer engagement.",
  "features": [
    "Onboarding checklists generated from templates when a sale is confirmed",
    "Capacity: maximum concurrent implementations",
    "Delivery-blocked alerts to founders",
    "SEO fulfilment margin vs the 60% floor"
  ],
  "needs": [
    "Customer records (above)",
    "Q1-011: delivery capacity and payment→onboarding SOP"
  ],
  "today": [
    {
      "label": "Delivery tasks",
      "href": "/work?scope=all"
    }
  ]
};

export default async function Page() {
  await requireMember();
  return <ComingLater area={area} />;
}
