import type { Metadata } from "next";
import { Plus } from "lucide-react";
import { requireMember } from "@/lib/auth";
import { getCrm } from "@/lib/crm";
import { getAttributionOptions } from "@/lib/ops";
import { KINDS, keysOf } from "@/lib/crm-labels";
import { ButtonLink, Card, Field, Notice, PageHeader, inputClass } from "@/components/ui";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { DealFields } from "@/components/deal-fields";
import { createOpportunity } from "../../crm-actions";

export const metadata: Metadata = { title: "New deal" };

export default async function NewDealPage({ searchParams }: PageProps<"/sales/new">) {
  const me = await requireMember();
  const sp = await searchParams;
  const preAccount = typeof sp.account === "string" ? sp.account : "";
  const [crm, attribution] = await Promise.all([getCrm(), getAttributionOptions()]);
  const canSell = ["founder", "sales", "member_success", "marketing"].includes(me.role);
  // Deals can be added to customers you can edit (yours, or any if you're a founder).
  const accounts = crm.accounts.filter(
    (a) => a.status !== "archived" && (me.is_founder || a.owner_person_id === me.person_id || a.success_person_id === me.person_id),
  );
  const pre = accounts.find((a) => a.id === preAccount);

  return (
    <>
      <PageHeader icon={<Plus />} title="New deal" subtitle="One deal per sales conversation. It starts as a new lead; move it along from its page." />
      {!canSell ? (
        <Notice tone="warn" title="Your role can't add deals">Ask a founder or someone in sales.</Notice>
      ) : (
        <Card className="max-w-3xl p-6">
          <ActionForm action={createOpportunity} className="space-y-5">
            <div className="rounded-2xl border border-line bg-[#f8f7fe] p-5">
              <Field label="Customer" htmlFor="account_id" hint={pre ? undefined : "Pick an existing customer, or leave this on “New customer” and fill in their details."}>
                <select id="account_id" name="account_id" defaultValue={pre?.id ?? ""} className={inputClass}>
                  <option value="">+ New customer (fill in below)</option>
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                      {a.status === "customer" ? " · customer" : ""}
                    </option>
                  ))}
                </select>
              </Field>
              {!pre && (
                <div className="mt-4 grid gap-4 sm:grid-cols-2">
                  <Field label="New customer's name" htmlFor="new_account_name">
                    <input id="new_account_name" name="new_account_name" maxLength={200} className={inputClass} placeholder="Person, team or brokerage" />
                  </Field>
                  <Field label="Type" htmlFor="new_account_kind">
                    <select id="new_account_kind" name="new_account_kind" defaultValue="individual" className={inputClass}>
                      {keysOf(KINDS).map((k) => (
                        <option key={k} value={k}>{KINDS[k]}</option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Email" htmlFor="new_contact_email">
                    <input id="new_contact_email" name="new_contact_email" type="email" maxLength={320} className={inputClass} />
                  </Field>
                  <Field label="Phone" htmlFor="new_contact_phone">
                    <input id="new_contact_phone" name="new_contact_phone" maxLength={50} className={inputClass} />
                  </Field>
                </div>
              )}
            </div>
            <DealFields
              offers={crm.offers}
              people={crm.people}
              isFounder={me.is_founder}
              meId={me.person_id}
              contacts={pre ? crm.contacts.filter((c) => c.account_id === pre.id) : []}
              attribution={attribution}
            />
            <div className="flex justify-end gap-2">
              <ButtonLink href={pre ? `/customers/${pre.id}?tab=deals` : "/sales"}>Cancel</ButtonLink>
              <SubmitButton>Create deal</SubmitButton>
            </div>
          </ActionForm>
        </Card>
      )}
    </>
  );
}
