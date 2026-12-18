import { NextResponse, type NextRequest } from "next/server";
import { getMeResult } from "@/lib/auth";
import { reportByKey, toCsv } from "@/lib/reports";
import { supabaseServer } from "@/lib/supabase/server";

const isDate = (v: string | null): v is string => !!v && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));

// CSV download of a standard report. The database checks who may see it and records the export.
export async function GET(req: NextRequest, ctx: RouteContext<"/reports/[key]/export">) {
  const { key } = await ctx.params;
  const def = reportByKey(key);
  if (!def) return new NextResponse("Unknown report", { status: 404 });
  const me = await getMeResult();
  if (!me.signed_in || !me.member) return new NextResponse("Sign in first", { status: 401 });
  const from = req.nextUrl.searchParams.get("from");
  const to = req.nextUrl.searchParams.get("to");
  if (!isDate(from) || !isDate(to)) return new NextResponse("Pick a valid date range", { status: 400 });
  const supabase = await supabaseServer();
  const { data, error } = await supabase.rpc("pulse_report", { p_key: key, p_from: from, p_to: to, p_export: true });
  if (error) return new NextResponse(error.message, { status: error.code === "42501" ? 403 : 400 });
  const csv = "\uFEFF" + toCsv(def, (data ?? {}) as Record<string, unknown>, from, to);
  return new NextResponse(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="pulse-${key}-${from}-to-${to}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
