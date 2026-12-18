import type { Metadata } from "next";
import { requireMember } from "@/lib/auth";
import { ComingLater, type Area } from "@/components/coming-later";

export const metadata: Metadata = { title: "Marketing" };

const area: Area = {
  "title": "Marketing",
  "stage": "Phase 2",
  "summary": "Campaigns, spend vs plan, CAC and the content calendar.",
  "why": "Spend and lead data must come from Meta and Google read-only connections. Until they're authorized, showing numbers here would mean making them up.",
  "features": [
    "Read-only ad spend and lead events by campaign",
    "Paid CAC against the ceiling, with the spend gate",
    "Content and workshop calendar",
    "Draft-only campaign changes that need approval before anything goes live"
  ],
  "needs": [
    "Meta Ads read access + app review",
    "Ad account mapping",
    "Tracking verified end to end (Q1-008)"
  ],
  "today": [
    {
      "label": "Ad spend targets",
      "href": "/home"
    },
    {
      "label": "Integrations checklist",
      "href": "/tech"
    }
  ]
};

export default async function Page() {
  await requireMember();
  return <ComingLater area={area} />;
}
