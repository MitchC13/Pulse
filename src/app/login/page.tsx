import type { Metadata } from "next";
import { AuthShell } from "@/components/brand";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const sp = await searchParams;
  const next = typeof sp.next === "string" && sp.next.startsWith("/") && !sp.next.startsWith("//") ? sp.next : "/home";
  const reset = sp.reset === "1";
  return (
    <AuthShell title="Sign in" subtitle="Use the email your founder invited.">
      <LoginForm next={next} notice={reset ? "Password updated. Sign in with your new password." : undefined} />
    </AuthShell>
  );
}
