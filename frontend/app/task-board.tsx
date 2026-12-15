import { SignalHigh, SignalLow, SignalMedium } from "lucide-react";
import {
  CalendarDays,
  CircleCheck,
  Clock as Clock3,
  Lock as LockKeyhole,
  Users,
  Flame,
} from "@/components/snap-icons";
import type { CanonicalRecord } from "../lib/contracts";
import { CandyButton } from "../components/ui";

const priorities = {
  low: [
    SignalLow,
    "text-zinc-600 bg-zinc-100 dark:text-zinc-300 dark:bg-zinc-800",
  ],
  normal: [
    SignalMedium,
    "text-blue-700 bg-blue-50 dark:text-blue-300 dark:bg-blue-400/10",
  ],
  high: [
    SignalHigh,
    "text-amber-800 bg-amber-50 dark:text-amber-300 dark:bg-amber-400/10",
  ],
  urgent: [
    Flame,
    "text-rose-700 bg-rose-50 dark:text-rose-300 dark:bg-rose-400/10",
  ],
} as const;

const columns = [
  { key: "open", title: "To do", color: "bg-sky-400" },
  { key: "focus", title: "High priority", color: "bg-amber-400" },
  { key: "done", title: "Completed", color: "bg-emerald-400" },
] as const;

function group(task: CanonicalRecord) {
  if (task.status === "done") return "done";
  return task.priority === "high" || task.priority === "urgent"
    ? "focus"
    : "open";
}

function Priority({ value }: { value: CanonicalRecord["priority"] }) {
  const [Mark, tone] = priorities[value];
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium capitalize ${tone}`}
    >
      <Mark className="size-3.5" aria-hidden />
      {value}
    </span>
  );
}

export default function TaskBoard({
  entries,
  onOpen,
  selectedId,
}: {
  entries: CanonicalRecord[];
  onOpen: (id: string, keyboard: boolean) => void;
  selectedId?: string;
}) {
  return (
    <div className="grid items-start gap-4 md:grid-cols-3">
      {columns.map(({ key, title, color }) => {
        const tasks = entries.filter((task) => group(task) === key);
        return (
          <div
            key={key}
            className="min-w-0 rounded-2xl bg-zinc-200/45 p-2.5 dark:bg-white/[0.035]"
          >
            <h2 className="flex h-10 items-center gap-2 px-2 pb-2 text-sm font-medium">
              <span className={`size-2 rounded-full ${color}`} />
              {title}
              <span className="rounded-md bg-black/5 px-1.5 text-xs text-zinc-600 tabular-nums dark:bg-white/5 dark:text-zinc-400">
                {tasks.length}
              </span>
            </h2>
            <ul className="grid gap-2.5">
              {tasks.map((task) => {
                const Access =
                  task.visibility === "private" ? LockKeyhole : Users;
                return (
                  <li key={task.id} className="min-w-0">
                    <CandyButton
                      variant="ghost"
                      size="unstyled"
                      aria-pressed={selectedId === task.id}
                      onClick={(event) => onOpen(task.id, event.detail === 0)}
                      className="grid w-full min-w-0 gap-3 rounded-xl border border-zinc-200 bg-white p-4 text-left shadow-xs transition-[scale,background-color,border-color] duration-150 ease-out hover:border-zinc-300 hover:bg-white hover:shadow-sm active:scale-[0.985] aria-pressed:border-zinc-900/40 aria-pressed:ring-2 aria-pressed:ring-zinc-900/10 motion-reduce:transition-none motion-reduce:active:scale-100 dark:border-white/8 dark:bg-[#1d1d20] dark:hover:border-white/25 dark:hover:bg-[#232328] dark:aria-pressed:border-white/35 dark:aria-pressed:ring-white/15"
                    >
                      <span className="flex items-center justify-between gap-2">
                        <Priority value={task.priority} />
                        <Access
                          className="size-3.5 text-zinc-500 dark:text-zinc-400"
                          aria-label={
                            task.visibility === "private" ? "Private" : "Shared"
                          }
                        />
                      </span>
                      <strong
                        className={`text-[15px] leading-snug font-medium wrap-anywhere ${key === "done" ? "text-zinc-500 line-through dark:text-zinc-400" : "text-zinc-900 dark:text-zinc-100"}`}
                      >
                        {task.title}
                      </strong>
                      <span className="flex flex-wrap items-center gap-2 text-xs font-normal text-zinc-600 dark:text-zinc-400">
                        {key === "done" ? (
                          <span className="inline-flex items-center gap-1.5">
                            <CircleCheck className="size-3.5 text-emerald-500" />
                            Complete
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5">
                            <CalendarDays className="size-3.5" />
                            {task.deadline
                              ? new Date(
                                  task.deadline + "T00:00:00",
                                ).toLocaleDateString(undefined, {
                                  month: "short",
                                  day: "numeric",
                                  year: "numeric",
                                })
                              : "No deadline"}
                          </span>
                        )}
                        {task.estimateMinutes && (
                          <span className="ml-auto inline-flex items-center gap-1.5">
                            <Clock3 className="size-3.5" />
                            {task.estimateMinutes} min
                          </span>
                        )}
                      </span>
                    </CandyButton>
                  </li>
                );
              })}
              {!tasks.length && (
                <li className="rounded-xl border border-dashed border-line-strong py-7 text-center text-xs font-normal text-zinc-500 dark:text-zinc-400">
                  No tasks here
                </li>
              )}
            </ul>
          </div>
        );
      })}
    </div>
  );
}
