import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, Circle, Landmark } from "lucide-react";
import { requireFounder } from "@/lib/auth";
import { Badge, Notice, PageHeader } from "@/components/ui";
import { ReconciliationPreview } from "@/components/reconciliation-preview";

export const metadata: Metadata = { title: "Payment check (preview)" };

// Why a chosen file is never compared with PULSE's records yet. The records would come from several
// separate, capped queries, and pulse_collections has no updated_at, so PULSE can't prove the set is
// complete or that nothing changed while it loaded. Comparing against a partial set could suggest a
// wrong match or call a paid bill unpaid, so no PULSE records are loaded here at all.
const COMPARISON_OFF =
  "Comparing with PULSE's own customers, sales and payments is also switched off: PULSE can't yet load them as one complete, consistent snapshot, and a partial set could suggest wrong matches or unpaid bills.";

// Founder-only and offline. Nothing is read from PULSE's database, nothing is sent, nothing is saved,
// and Stripe/Whop are never contacted.
export default async function ReconciliationPage() {
  const me = await requireFounder();
  return (
    <>
      <Link href="/finance" className="mb-3 inline-flex items-center gap-1.5 text-sm font-semibold text-muted hover:text-accent">
        <ArrowLeft size={14} /> Finance
      </Link>
      <PageHeader
        icon={<Landmark />}
        title="Payment check (preview)"
        subtitle="How a future check of Stripe and Whop payments against PULSE would look, shown with synthetic data. Real exports can't be read yet. Nothing is saved, confirmed or changed."
        actions={<Badge tone="muted"><Circle size={8} className="fill-current" /> Not connected</Badge>}
      />
      {me.aal !== "aal2" ? (
        <Notice tone="warn" title="Two-factor sign-in needed">Sign out and back in with your authenticator code to open the payment check.</Notice>
      ) : (
        <ReconciliationPreview comparisonOff={COMPARISON_OFF} />
      )}
    </>
  );
}
