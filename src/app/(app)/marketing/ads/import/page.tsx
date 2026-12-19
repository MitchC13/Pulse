import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, Lock, Upload } from "lucide-react";
import { requireMember } from "@/lib/auth";
import { getBusinesses } from "@/lib/data";
import { CAMPAIGN_PIPELINES } from "@/lib/ops-labels";
import { supabaseServer } from "@/lib/supabase/server";
import { Card, CardHeader, Notice, PageHeader } from "@/components/ui";
import { MetaImportWizard } from "@/components/meta-import-wizard";
import { importMetaAds } from "../../../ops-actions";

export const metadata: Metadata = { title: "Upload Meta Ads results" };

export default async function MetaImportPage() {
  const me = await requireMember();
  const seesMoney = me.is_founder || me.role === "marketing";
  const back = (
    <Link href="/marketing/ads" className="mb-3 inline-flex items-center gap-1.5 text-sm font-semibold text-muted hover:text-accent"><ArrowLeft size={14} /> Meta Ads</Link>
  );
  if (!seesMoney) {
    return (
      <>
        {back}
        <PageHeader icon={<Upload />} title="Upload Meta Ads results" />
        <Notice tone="accent" title="Founders and marketing only"><span className="inline-flex items-center gap-1.5"><Lock size={13} /> Ad spend is visible to founders and marketing.</span></Notice>
      </>
    );
  }
  const supabase = await supabaseServer();
  const [businesses, campRes] = await Promise.all([
    getBusinesses(),
    supabase.from("pulse_campaigns").select("id, name, currency").eq("platform", "meta").order("name"),
  ]);
  return (
    <>
      {back}
      <PageHeader
        icon={<Upload />}
        title="Upload Meta Ads results"
        subtitle="Upload an Ads Manager export. You'll see exactly what changes before anything is saved, and uploading overlapping days again just updates them."
      />
      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
        <MetaImportWizard
          existing={(campRes.data ?? []) as { id: string; name: string; currency: string }[]}
          businesses={businesses.map((b) => ({ id: b.id, name: b.name }))}
          pipelines={Object.entries(CAMPAIGN_PIPELINES).map(([id, name]) => ({ id, name }))}
          action={importMetaAds}
        />
        <Card className="h-fit">
          <CardHeader title="How to export from Ads Manager" />
          <ol className="list-decimal space-y-2 border-t border-line px-6 py-4 pl-10 text-sm text-text">
            <li>Open <b>Ads Manager</b> on the <b>Campaigns</b> tab, for one ad account.</li>
            <li>Pick the date range, e.g. the last 30 days. Overlapping an earlier upload is fine.</li>
            <li><b>Breakdown → By time → Day</b>.</li>
            <li>Make sure the columns include <b>Campaign name</b>, <b>Amount spent</b> and, if you can, <b>Campaign ID</b>, <b>Impressions</b>, <b>Link clicks</b> and <b>Leads</b> (or Results).</li>
            <li><b>Reports → Export table data → .csv</b>, then upload it here.</li>
          </ol>
          <p className="border-t border-line px-6 py-3 text-xs text-muted">
            PULSE only reads the file. It never connects to Meta, and never changes, pauses or spends anything there. Weeks typed in by hand on a campaign are kept.
          </p>
        </Card>
      </div>
    </>
  );
}
