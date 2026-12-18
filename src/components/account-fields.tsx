import { Field, inputClass } from "./ui";
import { PersonOptions } from "./crm-bits";
import { HEALTH, KINDS, keysOf } from "@/lib/crm-labels";
import type { Person } from "@/lib/data";
import type { Account } from "@/lib/crm";

/** Customer fields shared by "Add customer" and the customer's edit form. */
export function AccountFields({ a, people, isFounder, meId }: { a?: Account; people: Person[]; isFounder: boolean; meId: string }) {
  const id = (k: string) => `${a?.id ?? "new"}-${k}`;
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Customer name" htmlFor={id("name")} hint="A person, team or brokerage.">
          <input id={id("name")} name="name" required maxLength={200} defaultValue={a?.name} className={inputClass} />
        </Field>
        <Field label="Type" htmlFor={id("kind")}>
          <select id={id("kind")} name="kind" defaultValue={a?.kind ?? "individual"} className={inputClass}>
            {keysOf(KINDS).map((k) => (
              <option key={k} value={k}>{KINDS[k]}</option>
            ))}
          </select>
        </Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Status" htmlFor={id("status")} hint={a ? undefined : "Becomes Customer automatically when a deal is won."}>
          <select id={id("status")} name="status" defaultValue={a?.status ?? "prospect"} className={inputClass}>
            <option value="prospect">Prospect</option>
            <option value="customer">Customer</option>
            <option value="former">Former customer</option>
            {a && <option value="archived">Archived</option>}
          </select>
        </Field>
        <Field label="Health" htmlFor={id("health")} hint="Leave as Unknown until someone has assessed it.">
          <select id={id("health")} name="health" defaultValue={a?.health ?? ""} className={inputClass}>
            <option value="">Unknown</option>
            {keysOf(HEALTH).map((k) => (
              <option key={k} value={k}>{HEALTH[k].label}</option>
            ))}
          </select>
        </Field>
        <Field label="Website" htmlFor={id("website")}>
          <input id={id("website")} name="website" maxLength={300} defaultValue={a?.website ?? ""} className={inputClass} placeholder="https://" />
        </Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Province / state" htmlFor={id("region")}>
          <input id={id("region")} name="region" maxLength={100} defaultValue={a?.region ?? ""} className={inputClass} />
        </Field>
        <Field label="Country" htmlFor={id("country")} hint="2-letter code, e.g. CA or US.">
          <input id={id("country")} name="country" maxLength={2} defaultValue={a?.country ?? ""} className={inputClass} style={{ textTransform: "uppercase" }} />
        </Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Sales owner" htmlFor={id("owner")} hint={isFounder ? undefined : "Only founders can assign customers to someone else."}>
          <select id={id("owner")} name="owner_person_id" defaultValue={a ? a.owner_person_id ?? "" : meId} disabled={!isFounder} className={inputClass}>
            <option value="">Unassigned</option>
            <PersonOptions people={people} roles={["founder", "sales", "member_success", "marketing"]} />
          </select>
        </Field>
        <Field label="Member success" htmlFor={id("success")}>
          <select id={id("success")} name="success_person_id" defaultValue={a?.success_person_id ?? ""} disabled={!isFounder} className={inputClass}>
            <option value="">Not assigned</option>
            <PersonOptions people={people} roles={["founder", "member_success"]} />
          </select>
        </Field>
      </div>
      <Field label="Notes" htmlFor={id("notes")} hint="Business context only. Never borrower, banking or SIN details.">
        <textarea id={id("notes")} name="notes" rows={3} maxLength={8000} defaultValue={a?.notes ?? ""} className={inputClass} />
      </Field>
    </>
  );
}
