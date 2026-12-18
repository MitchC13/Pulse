import type { Metadata } from "next";
import { Circle, Cpu, Lock } from "lucide-react";
import { requireMember } from "@/lib/auth";
import { getPeople } from "@/lib/data";
import { supabaseServer } from "@/lib/supabase/server";
import { Badge, Button, Card, PageHeader, Notice } from "@/components/ui";

export const metadata: Metadata = { title: "Tech & Integrations" };

type Integration = { provider: string; state: string; mode: string; purpose: string | null; phase: number; owner_person_id: string | null; prerequisites: string[]; last_success_at: string | null };

export default async function TechPage() {
  await requireMember();
  const supabase = await supabaseServer();
  const [{ data }, people] = await Promise.all([supabase.from("pulse_integrations").select("*").order("phase").order("provider"), getPeople()]);
  const list = (data ?? []) as Integration[];
  const phases = [...new Set(list.map((i) => i.phase))].sort();
  return (
    <>
      <PageHeader
        icon={<Cpu />}
        title="Tech & Integrations"
        subtitle="Every outside system PULSE will read from, with what has to be true before it's connected. Nothing is connected yet, and nothing is simulated."
      />
      <div className="mb-6">
        <Notice tone="plan" title="Read-only first">
          Integrations start read-only, in a sandbox, with credentials stored server-side. Anything that writes, spends, posts or messages needs explicit founder approval per action.
        </Notice>
      </div>
      <div className="space-y-8">
        {phases.map((ph) => (
          <section key={ph}>
            <h2 className="mb-3 text-sm font-semibold text-text">Phase {ph}</h2>
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {list.filter((i) => i.phase === ph).map((i) => (
                <Card key={i.provider} className="flex flex-col p-5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-sm font-semibold text-text">{i.provider}</div>
                      <div className="mt-0.5 text-xs text-muted">{i.purpose}</div>
                    </div>
                    <Badge tone="muted"><Circle size={8} className="fill-current" /> Not connected</Badge>
                  </div>
                  <div className="mt-4 text-[11px] font-medium uppercase tracking-wide text-faint">Before connecting</div>
                  <ul className="mt-1.5 flex-1 space-y-1.5">
                    {i.prerequisites.map((p) => (
                      <li key={p} className="flex gap-2 text-[13px] text-text">
                        <span className="mt-1.5 size-1.5 shrink-0 rounded-full border border-line-strong" /> {p}
                      </li>
                    ))}
                  </ul>
                  <div className="mt-4 flex items-center justify-between gap-2 border-t border-line pt-3">
                    <span className="text-xs text-faint">Owner: {people.find((p) => p.id === i.owner_person_id)?.name ?? "—"} · {i.mode.replaceAll("_", " ")}</span>
                    <Button size="sm" disabled title={`Phase ${i.phase}: complete the prerequisites first`}>
                      <Lock size={12} /> Connect
                    </Button>
                  </div>
                </Card>
              ))}
            </div>
          </section>
        ))}
      </div>
    </>
  );
}
