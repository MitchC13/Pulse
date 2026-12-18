import type { Metadata } from "next";
import { Receipt } from "lucide-react";
import { requireMember } from "@/lib/auth";
import { getOffers } from "@/lib/data";
import { todayISO } from "@/lib/format";
import { ButtonLink, Notice, PageHeader } from "@/components/ui";
import { PurchaseImportWizard } from "@/components/purchase-import-wizard";
import { importPurchases } from "../../../crm-actions";

export const metadata: Metadata = { title: "Import past purchases" };

const BUSINESS_NAME: Record<string, string> = { TLD: "Listing Dealer", AGENCY: "Agency", SHARED: "Shared" };

export default async function ImportPurchasesPage() {
  const me = await requireMember();
  const header = (
    <PageHeader
      icon={<Receipt />}
      title="Import past purchases"
      subtitle="What each customer bought and paid, from Stripe, QuickBooks or your own sheet. Customers are matched by email or created."
      actions={<ButtonLink href="/customers/import">Back to import</ButtonLink>}
    />
  );
  if (!me.is_founder) {
    return (
      <>
        {header}
        <div className="max-w-3xl">
          <Notice tone="warn" title="Founders only">Past payments count as collected revenue, so only a founder can import them.</Notice>
        </div>
      </>
    );
  }
  const { offers } = await getOffers();
  const choices = offers
    .filter((o) => o.business_id !== "CONQUER")
    .map((o) => ({ id: o.id, name: o.name, business: BUSINESS_NAME[o.business_id] ?? o.business_id, billing: o.billing }));
  return (
    <>
      {header}
      <div className="max-w-5xl">
        {me.aal !== "aal2" ? (
          <Notice tone="warn" title="Two-factor sign-in needed">Sign out and back in with your authenticator code to import payments.</Notice>
        ) : (
          <PurchaseImportWizard offers={choices} today={todayISO()} action={importPurchases} />
        )}
        <p className="mt-6 text-xs text-faint">
          Customer contact details, products, dates and amounts only. Card numbers, bank details, SIN/SSN and borrower files are never imported; leave those columns out.
          Mortgage production (Conquer) isn&apos;t imported here.
        </p>
      </div>
    </>
  );
}
