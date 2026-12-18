import "server-only";
import { cache } from "react";
import { supabaseServer } from "./supabase/server";
import type { Assumptions, MonthDrivers } from "./finance/engine";

export interface ScenarioRow {
  id: string;
  name: string;
  kind: "base" | "downside" | "upside" | "custom";
  status: "draft" | "saved" | "locked";
  assumptions: Assumptions;
  months: MonthDrivers[];
  notes: string | null;
  based_on: string | null;
  created_at: string;
  updated_at: string;
}

/** Founder + MFA only (RLS). Returns [] for anyone else. */
export const getScenarios = cache(async (): Promise<ScenarioRow[]> => {
  const s = await supabaseServer();
  const { data } = await s.from("pulse_scenarios").select("*").order("kind").order("created_at");
  return ((data ?? []) as ScenarioRow[]).sort((a, b) => (a.kind === "base" ? -1 : b.kind === "base" ? 1 : a.created_at.localeCompare(b.created_at)));
});
