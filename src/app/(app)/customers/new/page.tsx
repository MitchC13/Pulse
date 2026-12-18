import type { Metadata } from "next";
import { UserRoundPlus } from "lucide-react";
import { requireMember } from "@/lib/auth";
import { getPeople } from "@/lib/data";
import { ButtonLink, Card, Field, Notice, PageHeader, inputClass } from "@/components/ui";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { AccountFields } from "@/components/account-fields";
import { createAccount } from "../../crm-actions";

export const metadata: Metadata = { title: "Add customer" };

export default async function NewCustomerPage() {
  const me = await requireMember();
  const people = await getPeople();
  const canSell = ["founder", "sales", "member_success", "marketing"].includes(me.role);
  return (
    <>
      <PageHeader icon={<UserRoundPlus />} title="Add customer" subtitle="One record per customer. Add a deal from their page once they're in." />
      {!canSell ? (
        <Notice tone="warn" title="Your role can't add customers">Ask a founder or someone in sales.</Notice>
      ) : (
        <Card className="max-w-3xl p-6">
          <ActionForm action={createAccount} className="space-y-5">
            <AccountFields people={people} isFounder={me.is_founder} meId={me.person_id} />
            <div className="rounded-2xl border border-line bg-[#f8f7fe] p-5">
              <div className="mb-3 text-sm font-bold text-ink">Main contact</div>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Full name" htmlFor="contact_name" hint="Leave blank to use the customer name.">
                  <input id="contact_name" name="contact_name" maxLength={200} className={inputClass} />
                </Field>
                <Field label="Role" htmlFor="contact_role">
                  <input id="contact_role" name="contact_role" maxLength={120} className={inputClass} placeholder="e.g. Team lead" />
                </Field>
                <Field label="Email" htmlFor="contact_email">
                  <input id="contact_email" name="contact_email" type="email" maxLength={320} className={inputClass} />
                </Field>
                <Field label="Phone" htmlFor="contact_phone">
                  <input id="contact_phone" name="contact_phone" maxLength={50} className={inputClass} />
                </Field>
              </div>
              <p className="mt-3 text-xs text-faint">Marketing consent starts as Unknown. Record it on the customer page with where it came from.</p>
            </div>
            <div className="flex justify-end gap-2">
              <ButtonLink href="/customers">Cancel</ButtonLink>
              <SubmitButton>Add customer</SubmitButton>
            </div>
          </ActionForm>
        </Card>
      )}
    </>
  );
}
