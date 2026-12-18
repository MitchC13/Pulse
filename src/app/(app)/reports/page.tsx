import type { Metadata } from "next";
import { requireMember } from "@/lib/auth";
import { ComingLater, type Area } from "@/components/coming-later";

export const metadata: Metadata = { title: "Reports" };

const area: Area = {
  "title": "Reports",
  "stage": "Phase 2",
  "summary": "Weekly scorecard, plan vs actual and month-end close.",
  "why": "Plan vs actual needs actuals. They arrive with the QuickBooks sandbox reconciliation in Phase 2. Until then the plan lives in Finance and is labelled PLAN.",
  "features": [
    "Friday role scorecards",
    "Plan vs actual by month with variance explanations",
    "Month-end reconciliation sign-off",
    "Exports that respect the same permissions as the app"
  ],
  "needs": [
    "QuickBooks Online read access (sandbox first)",
    "Category allocation approved by founders"
  ],
  "today": [
    {
      "label": "Q1 forecast (founders)",
      "href": "/finance"
    },
    {
      "label": "Milestones",
      "href": "/roadmap"
    }
  ]
};

export default async function Page() {
  await requireMember();
  return <ComingLater area={area} />;
}
