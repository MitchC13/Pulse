import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthShell } from "@/components/brand";
import { getMeResult } from "@/lib/auth";

export const metadata: Metadata = { title: "No access" };

export default async function NoAccessPage() {
  const me = await getMeResult();
  if (!me.signed_in) redirect("/login");
  if (me.member) redirect("/home");
  return (
    <AuthShell title={"You don\u2019t have access yet"} subtitle={<>You&apos;re signed in as <strong className="text-text">{me.email}</strong>.</>}>
      <div className="space-y-4 text-sm text-muted">
        <p>PULSE is invitation-only. Ask a founder to invite this exact email address. Once they do, sign in again and you&apos;ll be let in automatically.</p>
        <p>If you just confirmed your email, sign out and back in.</p>
        <form action="/auth/signout" method="post">
          <button className="text-sm font-medium text-text underline-offset-2 hover:underline">Sign out</button>
        </form>
      </div>
    </AuthShell>
  );
}
