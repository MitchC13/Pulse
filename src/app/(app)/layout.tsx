import { requireMember, ROLE_LABEL } from "@/lib/auth";
import { getPendingApprovalCount, getUnreadCount } from "@/lib/data";
import { AppNav, NotificationBell } from "@/components/nav";

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const me = await requireMember();
  const [unread, pending] = await Promise.all([getUnreadCount(), me.is_founder ? getPendingApprovalCount() : Promise.resolve(0)]);
  return (
    <div className="min-h-screen">
      <AppNav name={me.name} roleLabel={ROLE_LABEL[me.role]} isFounder={me.is_founder} unread={unread} pendingApprovals={pending} />
      <div className="lg:pl-60">
        <div className="sticky top-0 z-20 hidden h-14 items-center justify-end gap-2 border-b border-line bg-canvas/85 px-8 backdrop-blur lg:flex">
          <span className="mr-auto text-xs text-faint">
            Signed in as <span className="text-muted">{me.email}</span>
          </span>
          <NotificationBell unread={unread} />
        </div>
        <main className="mx-auto max-w-[1280px] px-4 py-6 sm:px-6 lg:px-8 lg:py-8">{children}</main>
      </div>
    </div>
  );
}
