import { Bell } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { requireMember } from "@/lib/auth";
import { supabaseServer } from "@/lib/supabase/server";
import { dateTime } from "@/lib/format";
import { Card, Empty, PageHeader, cn } from "@/components/ui";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { markNotificationsRead } from "../actions";

export const metadata: Metadata = { title: "Notifications" };

export default async function NotificationsPage() {
  await requireMember();
  const supabase = await supabaseServer();
  const { data } = await supabase.from("pulse_notifications").select("id,kind,title,body,link,read_at,created_at").order("created_at", { ascending: false }).limit(100);
  const list = data ?? [];
  const unread = list.filter((n) => !n.read_at).length;
  return (
    <>
      <PageHeader
        icon={<Bell />}
        title="Notifications"
        subtitle="Only real transitions: assigned to you, unblocked, blocked, approval requested or decided."
        actions={
          unread > 0 && (
            <ActionForm action={markNotificationsRead} className="space-y-0">
              <SubmitButton variant="secondary" size="sm">Mark all read</SubmitButton>
            </ActionForm>
          )
        }
      />
      <Card>
        {list.length === 0 ? (
          <Empty title="You're all caught up">You&apos;ll hear about it here when work is assigned to you or something you&apos;re waiting on finishes.</Empty>
        ) : (
          <ul className="divide-y divide-line border-t border-line">
            {list.map((n) => (
              <li key={n.id} className={cn("flex items-start gap-3 px-6 py-3.5", !n.read_at && "bg-accent-soft/30")}>
                <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", n.read_at ? "bg-transparent" : "bg-accent")} />
                <div className="min-w-0 flex-1">
                  {n.link ? <Link href={n.link} className="text-sm font-medium text-text hover:underline">{n.title}</Link> : <span className="text-sm font-medium">{n.title}</span>}
                  {n.body && <p className="mt-0.5 text-xs text-muted">{n.body}</p>}
                  <div className="mt-1 text-[11px] text-faint">{dateTime(n.created_at)}</div>
                </div>
                {!n.read_at && (
                  <ActionForm action={markNotificationsRead} className="space-y-0">
                    <input type="hidden" name="id" value={n.id} />
                    <SubmitButton size="sm" variant="ghost" pendingLabel="…">Mark read</SubmitButton>
                  </ActionForm>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}
