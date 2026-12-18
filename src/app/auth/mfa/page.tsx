import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthShell } from "@/components/brand";
import { getMeResult } from "@/lib/auth";
import { MfaFlow } from "./mfa-flow";

export const metadata: Metadata = { title: "Two-factor verification" };

export default async function MfaPage() {
  const me = await getMeResult();
  if (!me.signed_in) redirect("/login");
  if (!me.member) redirect("/auth/no-access");
  if (me.aal === "aal2") redirect("/home");
  return (
    <AuthShell
      title={me.has_mfa_factor ? "Enter your 6-digit code" : "Set up two-factor sign-in"}
      subtitle={
        me.has_mfa_factor
          ? "Open your authenticator app and enter the current code for PULSE HQ."
          : me.mfa_required
            ? "Founders must use an authenticator app. It protects finance, compensation and approvals."
            : "Add an authenticator app to protect your account."
      }
    >
      <MfaFlow mode={me.has_mfa_factor ? "verify" : "enroll"} />
    </AuthShell>
  );
}
