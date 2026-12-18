import type { Metadata } from "next";
import Link from "next/link";
import { CheckCheck, Plus } from "lucide-react";
import { requireMember } from "@/lib/auth";
import { getWorkGraph, type TaskView } from "@/lib/data";
import { ButtonLink, Card, PageHeader, STATE_META, cn, inputClass, type TaskState } from "@/components/ui";
import { TaskList, TaskRow, byUrgency } from "@/components/task-bits";

export const metadata: Metadata = { title: "My Work" };

const STATES: TaskState[] = ["planned", "in_progress", "blocked", "done"];

export default async function WorkPage({ searchParams }: PageProps<"/work">) {
  const me = await requireMember();
  const sp = await searchParams;
  const get = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : "");
  const scope = get("scope") === "all" ? "all" : "mine";
  const view = ["board", "overdue"].includes(get("view")) ? get("view") : "list";
  const state = get("state") || "open";
  const project = get("project");
  const owner = get("owner");
  const q = get("q").toLowerCase();

  const { tasks, projects, people } = await getWorkGraph();
  let list: TaskView[] = tasks;
  if (scope === "mine") list = list.filter((t) => t.owner_person_id === me.person_id);
  if (owner && scope === "all") list = list.filter((t) => t.owner_person_id === owner);
  if (project) list = list.filter((t) => t.project_id === project);
  if (q) list = list.filter((t) => t.title.toLowerCase().includes(q) || (t.key ?? "").toLowerCase().includes(q));
  if (view === "overdue") list = list.filter((t) => t.overdue);
  if (view === "list") {
    if (state === "open") list = list.filter((t) => t.state !== "done" && t.state !== "cancelled");
    else if (state !== "all") list = list.filter((t) => t.state === state);
  }
  list = [...list].sort(byUrgency);

  const href = (patch: Record<string, string>) => {
    const p = new URLSearchParams();
    const merged = { scope, view, state, project, owner, q: get("q"), ...patch };
    for (const [k, v] of Object.entries(merged)) if (v && !(k === "scope" && v === "mine") && !(k === "view" && v === "list") && !(k === "state" && v === "open")) p.set(k, v);
    const s = p.toString();
    return `/work${s ? `?${s}` : ""}`;
  };

  // Group the list view by project so the connected structure stays visible.
  const groups = new Map<string, { name: string; tasks: TaskView[] }>();
  for (const t of list) {
    const k = t.project?.id ?? "none";
    if (!groups.has(k)) groups.set(k, { name: t.project ? `${t.project.name}` : "No project", tasks: [] });
    groups.get(k)!.tasks.push(t);
  }

  return (
    <>
      <PageHeader
        title={scope === "mine" ? "My work" : "All work"}
        icon={<CheckCheck />}
        subtitle="Every task belongs to the roadmap, carries its dependencies and needs evidence to be done."
        actions={
          <ButtonLink href="/work/new" variant="primary">
            <Plus size={15} /> New task
          </ButtonLink>
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Segmented
          items={[
            { label: "Mine", href: href({ scope: "mine", owner: "" }), active: scope === "mine" },
            { label: "Everyone", href: href({ scope: "all" }), active: scope === "all" },
          ]}
        />
        <Segmented
          items={[
            { label: "List", href: href({ view: "list" }), active: view === "list" },
            { label: "Board", href: href({ view: "board" }), active: view === "board" },
            { label: "Overdue", href: href({ view: "overdue" }), active: view === "overdue" },
          ]}
        />
        {view === "list" && (
          <Segmented
            items={[
              { label: "Open", href: href({ state: "open" }), active: state === "open" },
              { label: "Blocked", href: href({ state: "blocked" }), active: state === "blocked" },
              { label: "Done", href: href({ state: "done" }), active: state === "done" },
              { label: "All", href: href({ state: "all" }), active: state === "all" },
            ]}
          />
        )}
        <form className="ml-auto flex flex-wrap items-center gap-2" action="/work">
          {scope === "all" && <input type="hidden" name="scope" value="all" />}
          {view !== "list" && <input type="hidden" name="view" value={view} />}
          {state !== "open" && <input type="hidden" name="state" value={state} />}
          <select name="project" defaultValue={project} className={cn(inputClass, "h-9 !w-auto rounded-full py-0 pr-8 text-xs")} aria-label="Project">
            <option value="">All projects</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          {scope === "all" && (
            <select name="owner" defaultValue={owner} className={cn(inputClass, "h-9 !w-auto rounded-full py-0 pr-8 text-xs")} aria-label="Owner">
              <option value="">Anyone</option>
              {people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          )}
          <input name="q" defaultValue={get("q")} placeholder="Search tasks" className={cn(inputClass, "h-9 !w-44 rounded-full py-0 text-xs")} />
          <button className="h-9 rounded-full border border-line-strong bg-surface px-4 text-xs font-semibold hover:border-accent/40">Apply</button>
        </form>
      </div>

      {view === "board" ? (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          {STATES.map((s) => {
            const col = list.filter((t) => t.state === s);
            return (
              <Card key={s} className="flex min-h-40 flex-col bg-surface/80">
                <div className="flex items-center justify-between border-b border-line px-4 py-3.5">
                  <span className="text-[14px] font-bold text-ink">{STATE_META[s].label}</span>
                  <span className="rounded-full bg-accent-soft px-2 py-0.5 text-xs font-semibold tabular text-accent">{col.length}</span>
                </div>
                <ul className="divide-y divide-line border-t border-line">
                  {col.slice(0, 60).map((t) => (
                    <TaskRow key={t.id} t={t} compact />
                  ))}
                </ul>
                {!col.length && <div className="px-4 py-6 text-center text-xs text-faint">None</div>}
              </Card>
            );
          })}
        </div>
      ) : list.length === 0 ? (
        <Card>
          <TaskList
            tasks={[]}
            empty={
              scope === "mine" ? (
                <>
                  Nothing matches. <Link className="text-accent hover:underline" href={href({ scope: "all" })}>See everyone&apos;s work</Link>.
                </>
              ) : (
                "No tasks match these filters."
              )
            }
          />
        </Card>
      ) : (
        <div className="space-y-4">
          {[...groups.values()].map((g) => (
            <Card key={g.name}>
              <div className="flex items-center justify-between px-6 pb-3 pt-5">
                <span className="text-[16px] font-bold tracking-[-0.02em] text-ink">{g.name}</span>
                <span className="rounded-full bg-accent-soft px-2.5 py-0.5 text-xs font-semibold tabular text-accent">{g.tasks.length}</span>
              </div>
              <TaskList tasks={g.tasks} showOwner={scope === "all"} />
            </Card>
          ))}
        </div>
      )}
    </>
  );
}

function Segmented({ items }: { items: { label: string; href: string; active: boolean }[] }) {
  return (
    <div className="inline-flex rounded-full border border-line bg-[#efedf8] p-1">
      {items.map((i) => (
        <Link
          key={i.label}
          href={i.href}
          aria-current={i.active ? "page" : undefined}
          className={cn("rounded-full px-3 py-1.5 text-xs font-semibold transition-all", i.active ? "bg-surface text-ink shadow-[var(--shadow-card)]" : "text-muted hover:text-ink")}
        >
          {i.label}
        </Link>
      ))}
    </div>
  );
}
