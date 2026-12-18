import type { Metadata } from "next";
import Link from "next/link";
import { Plus } from "lucide-react";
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
        title={scope === "mine" ? "My Work" : "All work"}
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
          <select name="project" defaultValue={project} className={cn(inputClass, "h-8 w-auto py-0 text-xs")} aria-label="Project">
            <option value="">All projects</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          {scope === "all" && (
            <select name="owner" defaultValue={owner} className={cn(inputClass, "h-8 w-auto py-0 text-xs")} aria-label="Owner">
              <option value="">Anyone</option>
              {people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          )}
          <input name="q" defaultValue={get("q")} placeholder="Search tasks" className={cn(inputClass, "h-8 w-40 py-0 text-xs")} />
          <button className="h-8 rounded-lg border border-line-strong bg-surface px-3 text-xs font-medium hover:bg-canvas">Apply</button>
        </form>
      </div>

      {view === "board" ? (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          {STATES.map((s) => {
            const col = list.filter((t) => t.state === s);
            return (
              <Card key={s} className="flex min-h-40 flex-col bg-surface/80">
                <div className="flex items-center justify-between border-b border-line px-4 py-2.5">
                  <span className="text-xs font-semibold text-text">{STATE_META[s].label}</span>
                  <span className="text-xs tabular text-faint">{col.length}</span>
                </div>
                <ul className="divide-y divide-line">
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
              <div className="flex items-center justify-between border-b border-line px-5 py-2.5">
                <span className="text-xs font-semibold text-text">{g.name}</span>
                <span className="text-xs tabular text-faint">{g.tasks.length}</span>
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
    <div className="inline-flex rounded-lg border border-line-strong bg-surface p-0.5">
      {items.map((i) => (
        <Link
          key={i.label}
          href={i.href}
          aria-current={i.active ? "page" : undefined}
          className={cn("rounded-md px-2.5 py-1 text-xs font-medium", i.active ? "bg-ink text-white" : "text-muted hover:text-text")}
        >
          {i.label}
        </Link>
      ))}
    </div>
  );
}
