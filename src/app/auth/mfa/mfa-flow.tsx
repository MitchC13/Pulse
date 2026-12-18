"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { Button, Field, Notice, inputClass } from "@/components/ui";

type Enroll = { factorId: string; qr: string; secret: string };

export function MfaFlow({ mode }: { mode: "enroll" | "verify" }) {
  const router = useRouter();
  const [enroll, setEnroll] = useState<Enroll | null>(null);
  const [factorId, setFactorId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const sb = supabaseBrowser();
    (async () => {
      const { data: list, error: listErr } = await sb.auth.mfa.listFactors();
      if (listErr) return setError(listErr.message);
      const verified = list.totp.find((f) => f.status === "verified");
      if (verified) return setFactorId(verified.id);
      if (mode === "verify") return setError("No verified authenticator found. Refresh to set one up.");
      // Clear half-finished enrolments so a fresh QR code always works.
      for (const f of list.all.filter((f) => f.status === "unverified")) await sb.auth.mfa.unenroll({ factorId: f.id });
      const { data, error } = await sb.auth.mfa.enroll({ factorType: "totp", friendlyName: `PULSE ${new Date().toISOString().slice(0, 10)}` });
      if (error) return setError(error.message);
      setEnroll({ factorId: data.id, qr: data.totp.qr_code, secret: data.totp.secret });
      setFactorId(data.id);
    })();
  }, [mode]);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!factorId) return;
    const code = String(new FormData(e.currentTarget).get("code") ?? "").replace(/\s/g, "");
    if (!/^\d{6}$/.test(code)) return setError("Enter the 6-digit code.");
    setBusy(true);
    setError(null);
    const { error } = await supabaseBrowser().auth.mfa.challengeAndVerify({ factorId, code });
    if (error) {
      setBusy(false);
      return setError(error.message.includes("Invalid") ? "That code didn't work. Wait for the next one and try again." : error.message);
    }
    router.replace("/home");
    router.refresh();
  }

  return (
    <>
    <form onSubmit={onSubmit} className="space-y-5">
      {error && <Notice tone="danger">{error}</Notice>}
      {enroll && (
        <div className="space-y-3">
          <ol className="list-decimal space-y-1 pl-4 text-sm text-muted">
            <li>Open Google Authenticator, 1Password, Authy or similar.</li>
            <li>Scan this code, then enter the 6 digits it shows.</li>
          </ol>
          <div className="flex justify-center rounded-2xl border border-line bg-white p-4 shadow-[var(--shadow-card)]">
            {/* Supabase returns the QR code as an SVG data URL. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={enroll.qr} alt="QR code for your authenticator app" width={180} height={180} />
          </div>
          <details className="text-xs text-muted">
            <summary className="cursor-pointer">Can&apos;t scan? Enter this key instead</summary>
            <code className="mt-2 block break-all rounded bg-canvas px-2 py-1.5 font-mono text-text">{enroll.secret}</code>
          </details>
        </div>
      )}
      {!enroll && !factorId && !error && <div className="skeleton h-11 rounded-xl" />}
      <Field label="6-digit code" htmlFor="code">
        <input
          id="code"
          name="code"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9 ]*"
          maxLength={7}
          required
          autoFocus
          className={`${inputClass} text-center font-mono text-lg tracking-[0.4em]`}
        />
      </Field>
      <Button type="submit" variant="primary" className="w-full" disabled={busy || !factorId}>
        {busy ? "Verifying…" : "Verify"}
      </Button>
    </form>
    <form action="/auth/signout" method="post" className="mt-4 text-center text-xs text-faint">
      <button className="hover:text-text">Sign out</button>
    </form>
    </>
  );
}
