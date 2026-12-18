"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { Button, Field, Notice, inputClass } from "@/components/ui";

export function ResetRequest() {
  const [state, setState] = useState<"idle" | "busy" | "sent">("idle");
  const [error, setError] = useState<string | null>(null);
  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setState("busy");
    setError(null);
    const email = String(new FormData(e.currentTarget).get("email") ?? "").trim();
    const { error } = await supabaseBrowser().auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/auth/callback?next=/reset-password/update`,
    });
    if (error) {
      setState("idle");
      setError(error.message);
      return;
    }
    setState("sent");
  }
  if (state === "sent")
    return (
      <div className="space-y-4">
        <Notice tone="good">If that email has an account, a reset link is on its way.</Notice>
        <Link href="/login" className="text-sm text-muted hover:text-text">
          Back to sign in
        </Link>
      </div>
    );
  return (
    <form onSubmit={onSubmit} className="space-y-4">
      {error && <Notice tone="danger">{error}</Notice>}
      <Field label="Work email" htmlFor="email">
        <input id="email" name="email" type="email" required autoComplete="email" className={inputClass} />
      </Field>
      <Button type="submit" variant="primary" className="w-full" disabled={state === "busy"}>
        Email me a link
      </Button>
      <div className="text-center text-xs">
        <Link href="/login" className="text-muted hover:text-text">
          Back to sign in
        </Link>
      </div>
    </form>
  );
}

export function ResetUpdate() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [hasSession, setHasSession] = useState<boolean | null>(null);
  useEffect(() => {
    supabaseBrowser()
      .auth.getUser()
      .then(({ data }) => setHasSession(!!data.user));
  }, []);
  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const a = String(fd.get("password") ?? "");
    const b = String(fd.get("confirm") ?? "");
    if (a.length < 12) return setError("Use at least 12 characters.");
    if (a !== b) return setError("The two passwords don't match.");
    setBusy(true);
    const sb = supabaseBrowser();
    const { error } = await sb.auth.updateUser({ password: a });
    if (error) {
      setBusy(false);
      return setError(error.message);
    }
    await sb.auth.signOut();
    router.replace("/login?reset=1");
  }
  if (hasSession === false)
    return (
      <Notice tone="warn" title="This link has expired">
        Request a new reset link from the <Link href="/reset-password" className="underline">reset page</Link>.
      </Notice>
    );
  return (
    <form onSubmit={onSubmit} className="space-y-4">
      {error && <Notice tone="danger">{error}</Notice>}
      <Field label="New password" htmlFor="password" hint="At least 12 characters.">
        <input id="password" name="password" type="password" required autoComplete="new-password" className={inputClass} />
      </Field>
      <Field label="Confirm new password" htmlFor="confirm">
        <input id="confirm" name="confirm" type="password" required autoComplete="new-password" className={inputClass} />
      </Field>
      <Button type="submit" variant="primary" className="w-full" disabled={busy || hasSession === null}>
        Save password
      </Button>
    </form>
  );
}
