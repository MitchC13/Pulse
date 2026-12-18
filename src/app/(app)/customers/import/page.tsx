import type { Metadata } from "next";
import { FileUp } from "lucide-react";
import { requireMember } from "@/lib/auth";
import { getPeople } from "@/lib/data";
import { ButtonLink, Notice, PageHeader } from "@/components/ui";
import { ImportWizard } from "@/components/import-wizard";
import { importContacts } from "../../crm-actions";

export const metadata: Metadata = { title: "Import customers" };

export default async function ImportCustomersPage() {
  const me = await requireMember();
  const canSell = ["founder", "sales", "member_success", "marketing"].includes(me.role);
  const owners = me.is_founder
    ? (await getPeople()).filter((p) => p.status !== "revoked" && ["founder", "sales", "member_success", "marketing"].includes(p.role)).map((p) => ({ id: p.id, name: p.name }))
    : undefined;
  return (
    <>
      <PageHeader
        icon={<FileUp />}
        title="Import customers"
        subtitle="Bring your existing customers in from a spreadsheet. Each row becomes a customer with its main contact."
        actions={
          <>
            {me.is_founder && <ButtonLink href="/customers/import/purchases">Import past purchases</ButtonLink>}
            <ButtonLink href="/customers">Back to customers</ButtonLink>
          </>
        }
      />
      <div className="max-w-5xl">
        {canSell ? (
          <>
            {!me.is_founder && (
              <div className="mb-4">
                <Notice tone="warn">Everyone you import will be assigned to you. A founder can reassign them afterwards.</Notice>
              </div>
            )}
            <ImportWizard action={importContacts} owners={owners} />
          </>
        ) : (
          <Notice tone="warn" title="Your role can't import customers">Ask a founder or someone in sales.</Notice>
        )}
        <p className="mt-6 text-xs text-faint">
          Contact details only: names, emails, phones, team and region. Don&apos;t include borrower files, bank details, SIN/SSN or payment card numbers; PULSE doesn&apos;t store them.
        </p>
      </div>
    </>
  );
}
