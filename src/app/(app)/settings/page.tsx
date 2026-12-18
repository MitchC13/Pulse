import type { Metadata } from "next";
import { Settings, ShieldCheck } from "lucide-react";
import { requireMember, ROLE_LABEL } from "@/lib/auth";
import { Badge, ButtonLink, Card, CardHeader, PageHeader } from "@/components/ui";

export const metadata: Metadata = { title: "Settings" };

export default async function SettingsPage() {
  const me = await requireMember();
  return (
    <>
      <PageHeader icon={<Settings />}
        title="Settings" subtitle="Your account and security." />
      <div className="grid max-w-3xl gap-6">
        <Card>
          <CardHeader title="Account" />
          <dl className="divide-y divide-line border-t border-line text-sm">
            <Row label="Name">{me.name}</Row>
            <Row label="Email">{me.email}</Row>
            <Row label="Role">{ROLE_LABEL[me.role]}</Row>
            <Row label="Title">{me.title ?? "—"}</Row>
          </dl>
        </Card>
        <Card>
          <CardHeader title="Security" />
          <div className="flex flex-wrap items-center gap-3 px-6 py-4 text-sm">
            <ShieldCheck size={18} className={me.has_mfa_factor ? "text-good" : "text-faint"} />
            <span className="flex-1">
              Two-factor sign-in {me.has_mfa_factor ? <Badge tone="good">On</Badge> : <Badge tone="muted">Off</Badge>}
              <span className="mt-0.5 block text-xs text-muted">{me.mfa_required ? "Required for founders." : "Recommended for everyone."}</span>
            </span>
            {!me.has_mfa_factor && <ButtonLink href="/auth/mfa" size="sm">Set up</ButtonLink>}
          </div>
          <div className="flex flex-wrap items-center gap-3 border-t border-line px-6 py-4 text-sm">
            <span className="flex-1">Password<span className="mt-0.5 block text-xs text-muted">We&apos;ll email a reset link.</span></span>
            <ButtonLink href="/reset-password" size="sm">Change password</ButtonLink>
          </div>
        </Card>
        <form action="/auth/signout" method="post">
          <button className="h-10 rounded-full border border-line-strong bg-surface px-5 text-sm font-semibold hover:bg-canvas">Sign out</button>
        </form>
      </div>
    </>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-4 px-6 py-2.5">
      <dt className="text-muted">{label}</dt>
      <dd className="text-text">{children}</dd>
    </div>
  );
}
