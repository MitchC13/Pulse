import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { supabaseServer } from "./supabase/server";

export type Role = "founder" | "marketing" | "technology" | "sales" | "member_success" | "viewer";

export interface Me {
  person_id: string;
  name: string;
  role: Role;
  title: string | null;
  email: string;
  is_founder: boolean;
  aal: "aal1" | "aal2";
  has_mfa_factor: boolean;
  mfa_required: boolean;
}

type MeResult = { signed_in: false } | { signed_in: true; member: false; email: string } | ({ signed_in: true; member: true } & Me);

/** Resolve the current PULSE identity once per request (also claims a pending invite). */
export const getMeResult = cache(async (): Promise<MeResult> => {
  const supabase = await supabaseServer();
  const { data, error } = await supabase.rpc("pulse_me");
  if (error || !data) return { signed_in: false };
  return data as MeResult;
});

/** For every app page: a signed-in, active member who has passed MFA if their role requires it. */
export async function requireMember(): Promise<Me> {
  const r = await getMeResult();
  if (!r.signed_in) redirect("/login");
  if (!r.member) redirect("/auth/no-access");
  if (r.mfa_required && r.aal !== "aal2") redirect("/auth/mfa");
  return r;
}

/** Founder pages: finance, people/compensation, approvals decisions. */
export async function requireFounder(): Promise<Me> {
  const me = await requireMember();
  if (!me.is_founder) redirect("/home?denied=founder");
  return me;
}

export const ROLE_LABEL: Record<Role, string> = {
  founder: "Founder",
  marketing: "Marketing",
  technology: "Technology",
  sales: "Sales",
  member_success: "Member Success",
  viewer: "Viewer",
};
