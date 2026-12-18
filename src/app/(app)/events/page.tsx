import type { Metadata } from "next";
import { requireMember } from "@/lib/auth";
import { ComingLater, type Area } from "@/components/coming-later";

export const metadata: Metadata = { title: "Events" };

const area: Area = {
  "title": "Events",
  "stage": "Phase 2",
  "summary": "Workshops and private events: registrations, attendance, RSVPs and follow-up.",
  "why": "Registrations and attendance come from the calendar and HighLevel. Until those are connected, the weekly workshop cadence lives in tasks.",
  "features": [
    "Weekly Acquisition (Tue) and Recruiting (Thu) workshop instances",
    "Registration → attendance → sale reconciliation",
    "RSVP thresholds and budget alerts for the private event"
  ],
  "needs": [
    "Calendar read access",
    "HighLevel connection"
  ],
  "today": [
    {
      "label": "First private event project",
      "href": "/work?scope=all"
    }
  ]
};

export default async function Page() {
  await requireMember();
  return <ComingLater area={area} />;
}
