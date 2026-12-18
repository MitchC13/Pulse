import { requireMember, ROLE_LABEL } from "@/lib/auth";
import { getPendingApprovalCount, getUnreadCount } from "@/lib/data";
import { AppNav, NotificationBell } from "@/components/nav";
import { daysBetween, todayISO } from "@/lib/format";

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const me = await requireMember();
  const [unread, pending] = await Promise.all([getUnreadCount(), me.is_founder ? getPendingApprovalCount() : Promise.resolve(0)]);
  const today = todayISO();
  const planLabel =
    today < "2027-01-01"
      ? `Starts in ${daysBetween(today, "2027-01-01")} days`
      : today <= "2027-03-31"
        ? `Day ${daysBetween("2027-01-01", today) + 1} of 90`
        : "Quarter closed";
  return (
    <div className="min-h-screen">
      <AppNav name={me.name} roleLabel={`${ROLE_LABEL[me.role]}${me.has_mfa_factor ? " · 2FA on" : ""}`} isFounder={me.is_founder} unread={unread} pendingApprovals={pending} planLabel={planLabel} />
      <div className="lg:pl-[272px]">
        <div className="pointer-events-none fixed right-6 top-5 z-20 hidden lg:block">
          <div className="pointer-events-auto"><NotificationBell unread={unread} /></div>
        </div>
        <main className="mx-auto max-w-[1240px] px-4 py-7 sm:px-8 lg:px-12 lg:py-12">{children}</main>
      </div>
    </div>
  );
}
