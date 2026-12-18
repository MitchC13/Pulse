import { Field, inputClass } from "./ui";
import { PersonOptions } from "./crm-bits";
import { PIPELINES, SOURCES, keysOf } from "@/lib/crm-labels";
import type { Person } from "@/lib/data";
import type { Contact, Opportunity } from "@/lib/crm";

type Opt = { id: string; label: string };
export type AttributionChoices = { campaigns: Opt[]; workshops: Opt[]; partners: Opt[]; events: Opt[] };

type OfferLite = { id: string; name: string; business_id: string; current: { price_usd: number | null } | null; latest: { price_usd: number | null; approval_status: string } | null };

/** Deal fields shared by "New deal" and the deal page. Conquer (mortgage) offers are never offered here. */
export function DealFields({
  o, offers, people, isFounder, meId, contacts, attribution,
}: { o?: Opportunity; offers: OfferLite[]; people: Person[]; isFounder: boolean; meId: string; contacts: Contact[]; attribution?: AttributionChoices }) {
  const k = (s: string) => `${o?.id ?? "new"}-${s}`;
  const sellable = offers.filter((x) => x.business_id !== "CONQUER");
  const price = (x: OfferLite) => {
    if (x.current?.price_usd != null) return ` · $${x.current.price_usd.toLocaleString("en-US")}`;
    if (x.latest?.price_usd != null) return ` · $${x.latest.price_usd.toLocaleString("en-US")} (${x.latest.approval_status})`;
    return " · price unknown";
  };
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Offer" htmlFor={k("offer")}>
          <select id={k("offer")} name="offer_id" required defaultValue={o?.offer_id ?? ""} className={inputClass}>
            <option value="" disabled>Choose an offer</option>
            {sellable.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
                {price(x)}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Pipeline" htmlFor={k("pipeline")}>
          <select id={k("pipeline")} name="pipeline" defaultValue={o?.pipeline ?? "acquisition"} className={inputClass}>
            {keysOf(PIPELINES).map((p) => (
              <option key={p} value={p}>{PIPELINES[p]}</option>
            ))}
          </select>
        </Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Lead source" htmlFor={k("source")}>
          <select id={k("source")} name="source" defaultValue={o?.source ?? "unknown"} className={inputClass}>
            {keysOf(SOURCES).map((s) => (
              <option key={s} value={s}>{SOURCES[s]}</option>
            ))}
          </select>
        </Field>
        <Field label="Source detail" htmlFor={k("source_detail")}>
          <input id={k("source_detail")} name="source_detail" maxLength={300} defaultValue={o?.source_detail ?? ""} className={inputClass} placeholder="Campaign, referrer…" />
        </Field>
        <Field label="Quoted price (USD)" htmlFor={k("quoted")} hint="Leave blank if not quoted yet.">
          <input id={k("quoted")} name="quoted_amount" inputMode="decimal" defaultValue={o?.quoted_amount ?? ""} className={inputClass} placeholder="0" />
        </Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Owner" htmlFor={k("owner")} hint={isFounder ? undefined : "Only founders can assign deals to someone else."}>
          <select id={k("owner")} name="owner_person_id" defaultValue={o ? o.owner_person_id ?? "" : meId} disabled={!isFounder} className={inputClass}>
            <PersonOptions people={people} roles={["founder", "sales", "member_success", "marketing"]} />
          </select>
        </Field>
        <Field label="Contact" htmlFor={k("contact")}>
          <select id={k("contact")} name="contact_id" defaultValue={o?.contact_id ?? contacts.find((c) => c.is_primary)?.id ?? ""} className={inputClass}>
            <option value="">{contacts.length ? "None" : "Main contact (set on the customer)"}</option>
            {contacts.map((c) => (
              <option key={c.id} value={c.id}>{c.full_name}</option>
            ))}
          </select>
        </Field>
      </div>
      {attribution && (
        <fieldset className="rounded-2xl border border-line p-4">
          <legend className="px-1 text-xs font-semibold text-muted">Where it came from (optional)</legend>
          <input type="hidden" name="attr_present" value="1" />
          <div className="grid gap-4 sm:grid-cols-2">
            {(
              [
                ["campaign_id", "Campaign", attribution.campaigns, o?.campaign_id],
                ["workshop_id", "Workshop", attribution.workshops, o?.workshop_id],
                ["partner_id", "Partner", attribution.partners, o?.partner_id],
                ["event_id", "Event", attribution.events, o?.event_id],
              ] as const
            ).map(([name, label, list, value]) => (
              <Field key={name} label={label} htmlFor={k(name)}>
                <select id={k(name)} name={name} defaultValue={value ?? ""} className={inputClass} disabled={list.length === 0}>
                  <option value="">{list.length ? "None" : `No ${label.toLowerCase()}s yet`}</option>
                  {list.map((x) => (
                    <option key={x.id} value={x.id}>{x.label}</option>
                  ))}
                </select>
              </Field>
            ))}
          </div>
        </fieldset>
      )}
      <div className="grid gap-4 sm:grid-cols-[1fr_180px]">
        <Field label="Next step" htmlFor={k("next")}>
          <input id={k("next")} name="next_step" maxLength={500} defaultValue={o?.next_step ?? ""} className={inputClass} placeholder="e.g. Send workshop replay" />
        </Field>
        <Field label="By" htmlFor={k("next_due")}>
          <input id={k("next_due")} name="next_step_due" type="date" defaultValue={o?.next_step_due ?? ""} className={inputClass} />
        </Field>
      </div>
    </>
  );
}
