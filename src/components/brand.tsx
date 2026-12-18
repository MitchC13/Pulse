import { useId } from "react";

export function PulseMark({ size = 28 }: { size?: number }) {
  const gid = `pulse-mark-${useId().replace(/:/g, "")}`;
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden className="shrink-0 drop-shadow-[0_6px_10px_rgba(124,77,219,0.45)]">
      <defs>
        <linearGradient id={gid} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#8b7bff" />
          <stop offset="1" stopColor="#b06cf0" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="9" fill={`url(#${gid})`} />
      <path d="M5 17h5l2.5-6 4 11 3-8 1.8 3H27" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function AuthShell({ title, subtitle, children }: { title: string; subtitle?: React.ReactNode; children: React.ReactNode }) {
  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden px-4 py-12">
      <div aria-hidden className="pointer-events-none absolute left-1/2 top-1/2 h-[520px] w-[720px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[radial-gradient(closest-side,rgb(139_92_246/0.22),transparent)] blur-2xl" />
      <div className="relative w-full max-w-[420px]">
        <div className="mb-8 flex items-center justify-center gap-2.5">
          <PulseMark size={38} />
          <span className="text-[22px] font-extrabold tracking-[-0.03em] text-ink">PULSE HQ</span>
        </div>
        <div className="deco rounded-[24px] border border-line bg-surface/95 p-8 shadow-[var(--shadow-pop)] backdrop-blur">
          <h1 className="text-[26px] font-extrabold tracking-[-0.03em] text-ink">{title}<span className="text-brand">.</span></h1>
          {subtitle && <p className="mt-1 text-sm text-muted">{subtitle}</p>}
          <div className="mt-6">{children}</div>
        </div>
        <p className="mt-6 text-center text-xs text-faint">Internal system. Access is by invitation only.</p>
      </div>
    </main>
  );
}
