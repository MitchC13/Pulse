import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, BellRing, Circle } from "lucide-react";
import { requireFounder } from "@/lib/auth";
import { SLACK_PROPOSED_SCOPES } from "@/lib/slack-alerts";
import { Badge, Card, CardHeader, PageHeader } from "@/components/ui";
import { SlackAlertsPreview } from "@/components/slack-alerts-preview";

export const metadata: Metadata = { title: "Slack alerts (preview)" };

// Founder-only and offline: no Slack app, token, channel or sending exists. See docs/next-steps.md.
export default async function SlackAlertsPage() {
  await requireFounder();
  return (
    <>
      <Link href="/tech?tab=integrations" className="mb-3 inline-flex items-center gap-1.5 text-sm font-semibold text-muted hover:text-accent">
        <ArrowLeft size={14} /> Integrations
      </Link>
      <PageHeader
        icon={<BellRing />}
        title="Slack alerts (preview)"
        subtitle="Opt-in alerts for a few PULSE events, previewed with made-up data. Not connected: nothing is saved or sent."
        actions={<Badge tone="muted"><Circle size={8} className="fill-current" /> Not connected</Badge>}
      />
      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
        <SlackAlertsPreview />
        <Card>
          <CardHeader title="Before alerts could go live" />
          <ol className="list-decimal space-y-1.5 px-6 pb-6 pl-10 text-sm text-muted">
            <li>A Slack app with only {SLACK_PROPOSED_SCOPES.join(", ")} (not chat:write.public).</li>
            <li>A founder chooses one channel and adds the app to it (private channels need it as a member).</li>
            <li>A founder gives standing approval for that channel, those events and this alert content; any change needs a new approval.</li>
            <li>PULSE&apos;s real web address is verified for alert links.</li>
            <li>Sending is built, paced to about one message a second, reviewed, and switched on.</li>
          </ol>
        </Card>
      </div>
    </>
  );
}
