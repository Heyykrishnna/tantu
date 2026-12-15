"use client";
import { Select } from "@/components/ui/select";
import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { acknowledgment, api, list, page, record, string } from "../lib/api";
import { integer } from "../lib/projects";
import {
  Button,
  Field,
  Notice,
  inputClass,
  mutedClass,
} from "../components/ui";
function parse(value: unknown) {
  const row = record(value);
  return {
    candidates: list(row.candidates, record),
    pages: list(row.pages, record),
    references: list(row.references, record),
    members: list(row.members, record),
    milestones: list(row.milestones, record),
    coverage: string(row.coverage),
  };
}
export default function ProjectCoordination({
  workspaceId,
  projectId,
  csrf,
  owner,
}: {
  workspaceId: string;
  projectId: string;
  csrf: string;
  owner: boolean;
}) {
  const [data, setData] = useState<ReturnType<typeof parse> | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const base = `/workspaces/${workspaceId}/projects/${projectId}/coordination`;
  useEffect(() => {
    const controller = new AbortController();
    api(base, parse, { signal: controller.signal })
      .then(setData)
      .catch((error: unknown) => {
        if (!controller.signal.aborted)
          setMessage(
            error instanceof Error
              ? error.message
              : "Coordination unavailable.",
          );
      });
    return () => controller.abort();
  }, [base]);
  async function submit(
    event: FormEvent<HTMLFormElement>,
    kind: "milestones" | "members" | "references",
  ) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    setBusy(true);
    try {
      await api(
        `/workspaces/${workspaceId}/projects/${projectId}/${kind}`,
        acknowledgment,
        {
          method: "POST",
          csrf,
          body: {
            operationId: crypto.randomUUID(),
            ...(kind === "references"
              ? {
                  recordId: String(fields.get("recordId")),
                  type: String(fields.get("type")),
                  linked: true,
                }
              : kind === "members"
                ? {
                    userId: String(fields.get("userId")),
                    permission: String(fields.get("permission")),
                  }
                : {
                    title: String(fields.get("title")),
                    deadline: fields.get("deadline") || null,
                    ...(fields.get("id")
                      ? {
                          id: String(fields.get("id")),
                          expectedVersion: Number(
                            fields.get("expectedVersion"),
                          ),
                        }
                      : { expectedVersion: 0 }),
                  }),
          },
        },
      );
      setData(await api(base, parse));
      form.reset();
      setMessage("Project coordination saved.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Save failed.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <details className="border-t border-[#dedfeb] pt-4 dark:border-[#303032]">
      <summary className="cursor-pointer text-[12px] font-medium">
        Milestones and project members
      </summary>
      <div className="mt-4 grid gap-3">
        <Notice>{message}</Notice>
        {data?.milestones.map((value) => (
          <details
            key={string(value.id)}
            className="rounded-lg border border-[#dedfeb] p-3 dark:border-[#303032]"
          >
            <summary className="cursor-pointer text-[11px]">
              {string(value.title)} · {integer(value.done)}/
              {integer(value.total)} done ·{" "}
              {String(value.deadline ?? "No deadline")} ·{" "}
              {Number(value.missing_estimates ?? 0)} missing estimates
            </summary>
            <form
              key={integer(value.version)}
              onSubmit={(event) => void submit(event, "milestones")}
              className="mt-3 grid gap-3"
            >
              <input type="hidden" name="id" value={string(value.id)} />
              <input
                type="hidden"
                name="expectedVersion"
                value={integer(value.version)}
              />
              <Field label="Edit milestone title">
                <input
                  name="title"
                  defaultValue={string(value.title)}
                  required
                  maxLength={200}
                  className={inputClass}
                />
              </Field>
              <Field label="Edit milestone deadline">
                <input
                  name="deadline"
                  type="date"
                  defaultValue={
                    typeof value.deadline === "string" ? value.deadline : ""
                  }
                  className={inputClass}
                />
              </Field>
              <Button type="submit" disabled={busy}>
                Save milestone changes
              </Button>
            </form>
          </details>
        ))}
        <p className={`text-[10px] ${mutedClass}`}>{data?.coverage}</p>
        {data?.references.map((value) => (
          <p
            key={string(value.id) + string(value.type)}
            className="text-[11px]"
          >
            {string(value.type)}: {string(value.title)}
          </p>
        ))}
        <form
          onSubmit={(event) => void submit(event, "references")}
          className="grid gap-3"
        >
          <Field label="Source page">
            <Select
              name="recordId"
              aria-label="Source page"
              required
              className={inputClass}
            >
              <option value="">Choose a readable page</option>
              {data?.pages.map((value) => (
                <option key={string(value.id)} value={string(value.id)}>
                  {string(value.title)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Source type">
            <Select name="type" aria-label="Source type" className={inputClass}>
              <option value="page">Page</option>
              <option value="decision">Decision reference</option>
            </Select>
          </Field>
          <Button type="submit" disabled={busy}>
            Link source page
          </Button>
        </form>
        <form
          onSubmit={(event) => void submit(event, "milestones")}
          className="grid gap-3"
        >
          <Field label="Milestone title">
            <input
              name="title"
              required
              maxLength={200}
              className={inputClass}
            />
          </Field>
          <Field label="Milestone deadline">
            <input name="deadline" type="date" className={inputClass} />
          </Field>
          <Button type="submit" disabled={busy}>
            Create milestone
          </Button>
        </form>
        {data?.members.map((value) => (
          <p key={string(value.userId)} className="text-[11px]">
            {string(value.name)} · {string(value.permission)}
          </p>
        ))}
        {owner && (
          <form
            onSubmit={(event) => void submit(event, "members")}
            className="grid gap-3"
          >
            <Field label="Project member">
              <Select
                aria-label="Project member"
                name="userId"
                required
                className={inputClass}
              >
                <option value="">Select active workspace member</option>
                {data?.candidates.map((member) => (
                  <option key={string(member.id)} value={string(member.id)}>
                    {string(member.name)}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Project permission">
              <Select
                aria-label="Project permission"
                name="permission"
                className={inputClass}
              >
                <option>read</option>
                <option>edit</option>
                <option>remove</option>
              </Select>
            </Field>
            <Button type="submit" disabled={busy}>
              Save project member
            </Button>
          </form>
        )}
      </div>
    </details>
  );
}
export function TaskCoordination({
  workspaceId,
  taskId,
  csrf,
}: {
  workspaceId: string;
  taskId: string;
  csrf: string;
}) {
  const [data, setData] = useState<Record<string, unknown> | null>(null);
  const [tasks, setTasks] = useState<{ id: string; title: string }[]>([]);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const path = `/workspaces/${workspaceId}/tasks/${taskId}/coordination`;
  useEffect(() => {
    const controller = new AbortController();
    api(path, record, { signal: controller.signal })
      .then(setData)
      .catch((error: unknown) => {
        if (!controller.signal.aborted)
          setMessage(
            error instanceof Error
              ? error.message
              : "Task coordination unavailable.",
          );
      });
    return () => controller.abort();
  }, [path]);
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!data) return;
    const fields = new FormData(event.currentTarget);
    setBusy(true);
    try {
      await api(path, acknowledgment, {
        method: "POST",
        csrf,
        body: {
          parentTaskId: fields.get("parentTaskId") || null,
          assigneeId: fields.get("assigneeId") || null,
          milestoneId: fields.get("milestoneId") || null,
          expectedVersion: integer(record(data.details).version),
          operationId: crypto.randomUUID(),
        },
      });
      setData(await api(path, record));
      setMessage("Task coordination saved.");
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : "Could not save coordination.",
      );
    } finally {
      setBusy(false);
    }
  }
  const subtasks = data ? list(data.subtasks, record) : [];
  const completed = subtasks.filter((task) => task.status === "done").length;
  return (
    <div className="grid min-w-0 gap-4">
      <Notice>{message}</Notice>
      {data && (
        <div className="grid gap-3">
          {subtasks.length ? (
            <>
              <label className="flex items-center gap-3 text-xs text-zinc-500 dark:text-zinc-400">
                <progress
                  aria-label="Subtask progress"
                  className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full accent-blue-500"
                  value={completed}
                  max={subtasks.length}
                />
                {completed} of {subtasks.length} complete
              </label>
              {subtasks.map((task) => (
                <p
                  key={string(task.id)}
                  className="flex items-center gap-3 text-[13px] wrap-anywhere"
                >
                  <span
                    aria-label={string(task.status)}
                    role="img"
                    className={
                      task.status === "done"
                        ? "grid size-4 shrink-0 place-items-center rounded bg-blue-500 text-xs text-white"
                        : "size-4 shrink-0 rounded border border-zinc-500"
                    }
                  >
                    {task.status === "done" ? "✓" : ""}
                  </span>
                  {string(task.title)}
                </p>
              ))}
            </>
          ) : (
            <p className="text-[13px] text-zinc-600 dark:text-zinc-400">
              No subtasks yet. Set this task as a parent to link another task.
            </p>
          )}
          {list(data.prerequisites, record).map((task) => (
            <p key={string(task.id)} className="text-[11px]">
              Prerequisite: {string(task.title)} · {string(task.status)}
            </p>
          ))}
        </div>
      )}
      <details className="border-t border-[#dedfeb] pt-4 dark:border-[#303032]">
        <summary
          className="cursor-pointer text-[12px] font-medium"
          onClick={() => {
            api(`/workspaces/${workspaceId}/tasks?limit=50`, page)
              .then((value) => setTasks(value.items))
              .catch((error: unknown) =>
                setMessage(
                  error instanceof Error ? error.message : "Tasks unavailable.",
                ),
              );
          }}
        >
          Assignment and subtasks
        </summary>
        <div className="mt-4 grid gap-3">
          {data && (
            <>
              <form
                key={integer(record(data.details).version)}
                onSubmit={(event) => void save(event)}
                className="grid gap-3"
              >
                <Field label="Parent task">
                  <Select
                    aria-label="Parent task"
                    name="parentTaskId"
                    defaultValue={String(
                      record(data.details).parentTaskId ?? "",
                    )}
                    className={inputClass}
                  >
                    <option value="">No parent</option>
                    {tasks
                      .filter((task) => task.id !== taskId)
                      .map((task) => (
                        <option key={task.id} value={task.id}>
                          {task.title}
                        </option>
                      ))}
                  </Select>
                </Field>
                <Field label="Assignee">
                  <Select
                    aria-label="Assignee"
                    name="assigneeId"
                    defaultValue={String(record(data.details).assigneeId ?? "")}
                    className={inputClass}
                  >
                    <option value="">Unassigned</option>
                    {list(data.candidates, record).map((member) => (
                      <option key={string(member.id)} value={string(member.id)}>
                        {string(member.name)}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Milestone">
                  <Select
                    aria-label="Milestone"
                    name="milestoneId"
                    defaultValue={String(
                      record(data.details).milestoneId ?? "",
                    )}
                    className={inputClass}
                  >
                    <option value="">No milestone</option>
                    {list(data.milestones, record).map((milestone) => (
                      <option
                        key={string(milestone.id)}
                        value={string(milestone.id)}
                      >
                        {string(milestone.title)}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Button type="submit" disabled={busy}>
                  Save assignment and parent
                </Button>
              </form>
            </>
          )}
        </div>
      </details>
    </div>
  );
}
