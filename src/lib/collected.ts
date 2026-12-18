// Collected revenue: confirmed payments only, per currency (never converted).

/** Confirmed payments already added up per month, currency and offer (pulse_collected_summary). */
export interface CollectedRow {
  month: string; // YYYY-MM
  currency: string;
  offer_id: string | null;
  amount: number;
  payments: number;
}

export interface CollectedSummary {
  currencies: string[];
  lifetime: Record<string, number>;
  last12: Record<string, number>;
  thisMonth: Record<string, number>;
  customers: number;
  payments: number;
  months: { month: string; byCurrency: Record<string, number>; payments: number }[]; // newest first, 12 months
  byOffer: { offer_id: string | null; byCurrency: Record<string, number>; payments: number }[];
  first: string | null;
}

const add = (t: Record<string, number>, cur: string, v: number) => {
  t[cur] = Math.round(((t[cur] ?? 0) + v) * 100) / 100;
};

function monthsBack(today: string, n: number): string[] {
  const [y, m] = today.slice(0, 7).split("-").map(Number);
  const out: string[] = [];
  for (let i = 0; i < n; i++) {
    const d = new Date(Date.UTC(y, m - 1 - i, 1));
    out.push(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`);
  }
  return out;
}

export function summarizeCollected(rows: CollectedRow[], today: string, meta: { customers: number; first: string | null }): CollectedSummary {
  const months = monthsBack(today, 12);
  const oldest = months.at(-1)!;
  const thisMonth = months[0];
  const s: CollectedSummary = {
    currencies: [],
    lifetime: {},
    last12: {},
    thisMonth: {},
    customers: meta.customers,
    payments: rows.reduce((n, r) => n + r.payments, 0),
    months: months.map((month) => ({ month, byCurrency: {}, payments: 0 })),
    byOffer: [],
    first: meta.first,
  };
  const offers = new Map<string | null, { offer_id: string | null; byCurrency: Record<string, number>; payments: number }>();
  for (const r of rows) {
    const ym = r.month;
    add(s.lifetime, r.currency, r.amount);
    if (ym >= oldest && ym <= thisMonth) {
      add(s.last12, r.currency, r.amount);
      const m = s.months.find((x) => x.month === ym)!;
      add(m.byCurrency, r.currency, r.amount);
      m.payments += r.payments;
    }
    if (ym === thisMonth) add(s.thisMonth, r.currency, r.amount);
    const o = offers.get(r.offer_id) ?? { offer_id: r.offer_id, byCurrency: {}, payments: 0 };
    add(o.byCurrency, r.currency, r.amount);
    o.payments += r.payments;
    offers.set(r.offer_id, o);
  }
  s.currencies = Object.keys(s.lifetime).sort();
  s.byOffer = [...offers.values()].sort((a, b) => b.payments - a.payments);
  return s;
}
