import type { Metadata } from "next";
import { requireMember } from "@/lib/auth";
import { ComingLater, type Area } from "@/components/coming-later";

export const metadata: Metadata = { title: "Sales" };

const area: Area = {
  "title": "Sales",
  "stage": "Next build",
  "summary": "Pipeline, held calls, close rate and quotes, tied to the offers and to the forecast's held-call targets.",
  "why": "Sales activity lives in HighLevel today. PULSE will start with manual opportunity records, then read from HighLevel once the connection is authorized (Phase 2). Nothing is imported or simulated until then.",
  "features": [
    "Opportunities by offer, source and owner",
    "Held calls vs the plan's held-call target",
    "Quotes that lock the approved price version on the quote date",
    "Appointment outcomes with missing-outcome alerts"
  ],
  "needs": [
    "HighLevel subaccounts confirmed (Tech & Integrations)",
    "Discovery/closing script finalized (Q1-009)",
    "Founder approval of the quote flow"
  ],
  "today": [
    {
      "label": "Sales targets on Home",
      "href": "/home"
    },
    {
      "label": "Price versions",
      "href": "/offers"
    }
  ]
};

export default async function Page() {
  await requireMember();
  return <ComingLater area={area} />;
}
