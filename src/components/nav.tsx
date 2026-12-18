"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import {
  Bell, BriefcaseBusiness, CalendarRange, ChartNoAxesCombined, CheckCheck, CircleDollarSign, Cpu, Handshake, House,
  Megaphone, Menu, Network, Package, PartyPopper, Settings, Stamp, Users, UsersRound, Wrench, X,
} from "lucide-react";
import { PulseMark } from "./brand";
import { cn } from "./ui";

type Item = { href: string; label: string; icon: React.ComponentType<{ size?: number; className?: string }>; badge?: number; later?: boolean };

export function AppNav({
  name, roleLabel, isFounder, unread, pendingApprovals, planLabel,
}: { name: string; roleLabel: string; isFounder: boolean; unread: number; pendingApprovals: number; planLabel: string }) {
  const path = usePathname();
  // The menu is open only for the path it was opened on, so navigating closes it.
  const [openAt, setOpenAt] = useState<string | null>(null);
  const open = openAt === path;
  const setOpen = (v: boolean) => setOpenAt(v ? path : null);

  const groups: { label?: string; items: Item[] }[] = [
    {
      items: [
        { href: "/home", label: "Home", icon: House },
        { href: "/work", label: "My Work", icon: CheckCheck },
        { href: "/roadmap", label: "Roadmap", icon: CalendarRange },
        { href: "/approvals", label: "Approvals", icon: Stamp, badge: pendingApprovals },
      ],
    },
    {
      label: "Business",
      items: [
        { href: "/ecosystem", label: "Ecosystem", icon: Network },
        { href: "/offers", label: "Offers", icon: Package },
        { href: "/customers", label: "Customers", icon: UsersRound, later: true },
        { href: "/sales", label: "Sales", icon: BriefcaseBusiness, later: true },
        { href: "/marketing", label: "Marketing", icon: Megaphone, later: true },
        { href: "/delivery", label: "Delivery", icon: Wrench, later: true },
        { href: "/partners", label: "Partners", icon: Handshake, later: true },
        { href: "/events", label: "Events", icon: PartyPopper, later: true },
      ],
    },
    {
      label: "Company",
      items: [
        ...(isFounder ? [{ href: "/finance", label: "Finance", icon: CircleDollarSign }] : []),
        { href: "/people", label: "People", icon: Users },
        { href: "/tech", label: "Tech & Integrations", icon: Cpu },
        { href: "/reports", label: "Reports", icon: ChartNoAxesCombined, later: true },
      ],
    },
  ];

  const isActive = (href: string) => path === href || path.startsWith(href + "/") || (href === "/work" && path.startsWith("/tasks"));

  const body = (
    <div className="relative flex h-full flex-col overflow-hidden">
      {/* soft glow at the foot of the sidebar */}
      <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-72 bg-[radial-gradient(120%_80%_at_0%_100%,rgb(176_108_240/0.22),transparent_70%),radial-gradient(100%_60%_at_100%_100%,rgb(79_91_247/0.12),transparent_70%)]" />
      <Link href="/home" className="relative flex items-center gap-2.5 px-6 pb-5 pt-6">
        <PulseMark size={34} />
        <span className="text-[19px] font-extrabold tracking-[-0.03em] text-ink">PULSE <span className="text-brand">HQ</span></span>
      </Link>
      <Link href="/settings" className="relative mx-4 mb-4 flex items-center gap-3 rounded-2xl border border-line bg-surface px-3 py-2.5 shadow-[var(--shadow-card)] hover:border-accent/30">
        <span className="tile tile-violet size-9 rounded-xl text-[12px] font-bold">{initials(name)}</span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13.5px] font-bold text-ink">{name}</span>
          <span className="block truncate text-[11.5px] text-muted">{roleLabel}</span>
        </span>
        <Settings size={15} className="text-faint" />
      </Link>
      <nav className="relative flex-1 space-y-4 overflow-y-auto px-4 pb-3" aria-label="Main">
        {groups.map((g, i) => (
          <div key={i}>
            {g.label && <div className="eyebrow mb-1.5 px-2 text-[10.5px] text-faint">{g.label}</div>}
            <ul className="space-y-0.5">
              {g.items.map((it) => {
                const active = isActive(it.href);
                const Icon = it.icon;
                return (
                  <li key={it.href}>
                    <Link
                      href={it.href}
                      aria-current={active ? "page" : undefined}
                      className={cn(
                        "flex h-10 items-center gap-3 rounded-2xl px-2 text-[14px] transition-all",
                        active ? "bg-surface font-semibold text-ink shadow-[var(--shadow-pop)]" : "text-ink-3 hover:bg-surface/70",
                      )}
                    >
                      <span className={cn("flex size-7 shrink-0 items-center justify-center rounded-[10px]", active ? "tile tile-blue" : "bg-[#f0eff7] text-muted")}>
                        <Icon size={14} />
                      </span>
                      <span className="flex-1 truncate">{it.label}</span>
                      {it.later && <span className="rounded-full bg-[#f0eff7] px-1.5 py-0.5 text-[9.5px] font-semibold uppercase tracking-wide text-faint">Soon</span>}
                      {!!it.badge && <span className="bg-brand min-w-5 rounded-full px-1.5 text-center text-[11px] font-bold leading-5 text-white">{it.badge}</span>}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>
      <Link href="/roadmap" className="relative mx-4 mb-4 mt-2 flex items-center gap-3 rounded-2xl border border-white/70 bg-surface/90 px-3 py-2.5 shadow-[var(--shadow-pop)] backdrop-blur hover:border-accent/30">
        <span className="flex size-9 items-center justify-center rounded-xl bg-ink text-white"><CalendarRange size={16} /></span>
        <span className="min-w-0 flex-1">
          <span className="block text-[13.5px] font-bold text-ink">Q1 2027 plan</span>
          <span className="block truncate text-[11.5px] text-muted">{planLabel}</span>
        </span>
      </Link>
    </div>
  );

  return (
    <>
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[272px] border-r border-line bg-[#fbfaff]/80 backdrop-blur-xl lg:block">{body}</aside>
      {/* Mobile */}
      <div className="sticky top-0 z-30 flex h-16 items-center justify-between border-b border-line bg-surface/85 px-4 backdrop-blur-xl lg:hidden">
        <button onClick={() => setOpen(true)} aria-label="Open menu" className="-ml-2 rounded-xl p-2 text-muted hover:bg-accent-soft">
          <Menu size={20} />
        </button>
        <div className="flex items-center gap-2">
          <PulseMark size={26} />
          <span className="text-[15px] font-extrabold tracking-tight">PULSE HQ</span>
        </div>
        <NotificationBell unread={unread} />
      </div>
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true" aria-label="Menu">
          <div className="absolute inset-0 bg-ink/30 backdrop-blur-sm" onClick={() => setOpen(false)} />
          <div className="absolute inset-y-0 left-0 w-[290px] bg-[#fbfaff] shadow-xl">
            <button onClick={() => setOpen(false)} aria-label="Close menu" className="absolute right-3 top-6 z-10 rounded-xl p-2 text-muted hover:bg-accent-soft">
              <X size={18} />
            </button>
            {body}
          </div>
        </div>
      )}
    </>
  );
}

function initials(name: string) {
  return name.split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase();
}

export function NotificationBell({ unread }: { unread: number }) {
  return (
    <Link
      href="/notifications"
      aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}
      className="relative flex size-10 items-center justify-center rounded-full border border-line bg-surface text-muted shadow-[var(--shadow-card)] hover:text-accent"
    >
      <Bell size={18} />
      {unread > 0 && (
        <span className="bg-brand absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-semibold text-white">
          {unread > 9 ? "9+" : unread}
        </span>
      )}
    </Link>
  );
}


