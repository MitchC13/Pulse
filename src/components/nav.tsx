"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import {
  Bell, BriefcaseBusiness, CalendarRange, ChartNoAxesCombined, CheckCheck, CircleDollarSign, Cpu, Handshake, House,
  Megaphone, Menu, Network, Package, PartyPopper, Settings, Stamp, Users, UsersRound, Wrench, X,
} from "lucide-react";
import { PulseMark } from "./brand";
import { Avatar, cn } from "./ui";

type Item = { href: string; label: string; icon: React.ComponentType<{ size?: number; className?: string }>; badge?: number; later?: boolean };

export function AppNav({
  name, roleLabel, isFounder, unread, pendingApprovals,
}: { name: string; roleLabel: string; isFounder: boolean; unread: number; pendingApprovals: number }) {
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
    <div className="flex h-full flex-col">
      <div className="flex h-14 items-center gap-2.5 px-4">
        <PulseMark size={26} />
        <span className="text-[15px] font-semibold tracking-tight text-white">PULSE HQ</span>
      </div>
      <nav className="flex-1 space-y-5 overflow-y-auto px-2.5 pb-4 pt-2" aria-label="Main">
        {groups.map((g, i) => (
          <div key={i}>
            {g.label && <div className="mb-1 px-2.5 text-[11px] font-medium uppercase tracking-wider text-white/40">{g.label}</div>}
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
                        "flex h-8 items-center gap-2.5 rounded-md px-2.5 text-[13px] transition-colors",
                        active ? "bg-white/12 font-medium text-white" : "text-white/70 hover:bg-white/6 hover:text-white",
                      )}
                    >
                      <Icon size={16} className={active ? "text-white" : "text-white/55"} />
                      <span className="flex-1 truncate">{it.label}</span>
                      {it.later && <span className="text-[10px] uppercase tracking-wide text-white/35">Soon</span>}
                      {!!it.badge && <span className="rounded-full bg-white px-1.5 text-[11px] font-semibold text-ink">{it.badge}</span>}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>
      <div className="border-t border-white/10 p-2.5">
        <Link
          href="/settings"
          className={cn("flex items-center gap-2.5 rounded-md px-2.5 py-2 hover:bg-white/6", isActive("/settings") && "bg-white/12")}
        >
          <Avatar name={name} size={26} />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[13px] font-medium text-white">{name}</span>
            <span className="block truncate text-[11px] text-white/50">{roleLabel}</span>
          </span>
          <Settings size={15} className="text-white/50" />
        </Link>
      </div>
    </div>
  );

  return (
    <>
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 bg-ink lg:block">{body}</aside>
      {/* Mobile */}
      <div className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-line bg-surface px-4 lg:hidden">
        <button onClick={() => setOpen(true)} aria-label="Open menu" className="-ml-2 rounded-md p-2 text-muted hover:bg-canvas">
          <Menu size={20} />
        </button>
        <div className="flex items-center gap-2">
          <PulseMark size={22} />
          <span className="text-sm font-semibold">PULSE HQ</span>
        </div>
        <NotificationBell unread={unread} />
      </div>
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true" aria-label="Menu">
          <div className="absolute inset-0 bg-ink/40" onClick={() => setOpen(false)} />
          <div className="absolute inset-y-0 left-0 w-72 bg-ink shadow-xl">
            <button onClick={() => setOpen(false)} aria-label="Close menu" className="absolute right-2 top-3 rounded-md p-2 text-white/70 hover:text-white">
              <X size={18} />
            </button>
            {body}
          </div>
        </div>
      )}
    </>
  );
}

export function NotificationBell({ unread }: { unread: number }) {
  return (
    <Link
      href="/notifications"
      aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}
      className="relative rounded-md p-2 text-muted hover:bg-canvas hover:text-text"
    >
      <Bell size={18} />
      {unread > 0 && (
        <span className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-danger px-1 text-[10px] font-semibold text-white">
          {unread > 9 ? "9+" : unread}
        </span>
      )}
    </Link>
  );
}


