import type { Metadata } from "next";
import { AuthShell } from "@/components/brand";
import { LoginForm } from "./login-form";
import { safeNextPath } from "@/lib/safe-next";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const sp = await searchParams;
  const next = safeNextPath(sp.next);
  const reset = sp.reset === "1";
  return (
    <AuthShell title="Sign in" subtitle="Use the email your founder invited.">
      <LoginForm next={next} notice={reset ? "Password updated. Sign in with your new password." : undefined} />
    </AuthShell>
  );
}
