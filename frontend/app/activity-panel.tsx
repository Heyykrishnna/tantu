"use client";

import { LoadingState } from "../components/ui/loading-state";
import { useEffect, useState } from "react";
import { acknowledgment, api, items, record, string } from "../lib/api";
import { Icon } from "../components/icon";
import {
  Badge,
  Button,
  pageTitleClass,
  headingClass,
  mutedClass,
  Notice,
  panelClass,
} from "../components/ui";

interface Row {
  id: string;
  label: string;
  when: string;
  state: string;
}

interface SloTelemetry {
  uptimeSeconds: number;
  queueBacklog: number;
  failedJobCount: number;
  deadLetterCount: number;
  databaseStatus: string;
  p95QueryLatencyMs: number;
  observedAvailability: number;
  targetAvailability: number;
}

interface LaunchReadinessResponse {
  overallStatus: "passed" | "attention";
  passedChecks: Array<{ check: string; status: string; detail: string }>;
}

export default function ActivityPanel({
  workspaceId,
  csrf,
  operations,
}: {
  workspaceId: string;
  csrf: string;
  operations: boolean;
}) {
  const [rows, setRows] = useState<Row[]>([]);
  const [slo, setSlo] = useState<SloTelemetry | null>(null);
  const [readiness, setReadiness] = useState<LaunchReadinessResponse | null>(
    null,
  );
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(true);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const listRequest = api(
      `/workspaces/${workspaceId}/${operations ? "operations" : "activity"}`,
      items((value) => {
        const data = record(value);
        return {
          id: string(data.id),
          label: string(operations ? data.name : data.type),
          when: string(data.createdAt),
          state: string(operations ? data.state : data.deliveryState),
        };
      }),
      { signal: controller.signal },
    );

    if (!operations) {
      listRequest
        .then(setRows)
        .catch((error: unknown) => {
          if (!(error instanceof Error && error.name === "AbortError"))
            setMessage(
              error instanceof Error
                ? error.message
                : "Activity is unavailable.",
            );
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
    } else {
      Promise.all([
        listRequest,
        api<{ telemetry: SloTelemetry }>(
          `/workspaces/${workspaceId}/slos`,
          (v) => v as { telemetry: SloTelemetry },
          { signal: controller.signal },
        ).catch(() => null),
        api<LaunchReadinessResponse>(
          `/workspaces/${workspaceId}/launch-readiness`,
          (v) => v as LaunchReadinessResponse,
          { signal: controller.signal },
        ).catch(() => null),
      ])
        .then(([itemsList, sloRes, readinessRes]) => {
          setRows(itemsList);
          setSlo(sloRes?.telemetry ?? null);
          setReadiness(readinessRes);
        })
        .catch((error: unknown) => {
          if (!(error instanceof Error && error.name === "AbortError"))
            setMessage(
              error instanceof Error
                ? error.message
                : "Operations are unavailable.",
            );
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
    }
    return () => controller.abort();
  }, [workspaceId, operations, version]);
  async function action(row: Row, action: "retry" | "cancel") {
    try {
      await api(`/workspaces/${workspaceId}/jobs/${row.id}`, acknowledgment, {
        method: "POST",
        csrf,
        body: { action },
      });
      setVersion((value) => value + 1);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Operation failed.");
    }
  }
  return (
    <section className="grid gap-6">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className={pageTitleClass}>
            {operations ? "Operations" : "Workspace activity"}
          </h1>
          <p className={`max-w-xl text-[12px] ${mutedClass}`}>
            {operations
              ? "Keep an eye on processing. Review failures and recover safely."
              : "A timeline of the changes you can access. Just the details that matter."}
          </p>
        </div>
        <Button onClick={() => setVersion((value) => value + 1)}>
          <Icon name="refresh" className="size-3.5" />
          Refresh
        </Button>
      </header>
      <Notice tone="error" role="alert">
        {message}
      </Notice>
      {operations && slo && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
          <div className={`${panelClass} p-4`}>
            <span
              className={`block text-[10px] font-semibold uppercase ${mutedClass}`}
            >
              Service Availability
            </span>
            <span
              className={`mt-1 block text-sm font-semibold tabular-nums ${
                slo.observedAvailability >= slo.targetAvailability
                  ? "text-emerald-600 dark:text-emerald-400"
                  : "text-amber-600 dark:text-amber-400"
              }`}
            >
              {(slo.observedAvailability * 100).toFixed(2)}% observed
            </span>
            <span className={`text-[10px] tabular-nums ${mutedClass}`}>
              p95 query latency {slo.p95QueryLatencyMs.toFixed(1)} ms
            </span>
          </div>
          <div className={`${panelClass} p-4`}>
            <span
              className={`block text-[10px] font-semibold uppercase ${mutedClass}`}
            >
              Queue Backlog
            </span>
            <span className="mt-1 block text-sm font-semibold text-[#283346] tabular-nums dark:text-[#eeeeF0]">
              {slo.queueBacklog} active · {slo.failedJobCount} failed
            </span>
            <span className={`text-[10px] tabular-nums ${mutedClass}`}>
              {slo.deadLetterCount} dead-letter jobs
            </span>
          </div>
          <div className={`${panelClass} p-4`}>
            <span
              className={`block text-[10px] font-semibold uppercase ${mutedClass}`}
            >
              Database Health
            </span>
            <span
              className={`mt-1 block text-sm font-semibold capitalize ${
                slo.databaseStatus === "healthy"
                  ? "text-emerald-600 dark:text-emerald-400"
                  : "text-amber-600 dark:text-amber-400"
              }`}
            >
              {slo.databaseStatus}
            </span>
            <span className={`text-[10px] tabular-nums ${mutedClass}`}>
              Process uptime {slo.uptimeSeconds}s
            </span>
          </div>
          <div className={`${panelClass} p-4`}>
            <span
              className={`block text-[10px] font-semibold uppercase ${mutedClass}`}
            >
              Launch Readiness
            </span>
            <span
              className={`mt-1 block text-sm font-semibold capitalize ${
                readiness?.overallStatus === "passed"
                  ? "text-emerald-600 dark:text-emerald-400"
                  : "text-amber-600 dark:text-amber-400"
              }`}
            >
              {readiness ? readiness.overallStatus : "Checking…"}
            </span>
            <span className={`text-[10px] ${mutedClass}`}>
              {readiness
                ? `${readiness.passedChecks.filter((c) => c.status === "passed").length}/${readiness.passedChecks.length} checks passed`
                : "Evaluating RLS and storage"}
            </span>
          </div>
        </div>
      )}
      <div className={panelClass}>
        <div className="flex min-h-13.5 items-center justify-between gap-4 border-b border-[#e3e6ef] px-5 dark:border-[#303034]">
          <h2 className="flex items-center gap-2 text-[12px] font-medium">
            <Icon
              name={operations ? "operations" : "activity"}
              className="size-4 text-[#9991d8]"
            />
            {operations ? "Processing history" : "Recent activity"}
          </h2>
          <span className={`text-[10px] ${mutedClass}`}>
            {rows.length} events shown
          </span>
        </div>
        {loading ? (
          <LoadingState label="Loading activity…" />
        ) : rows.length ? (
          <ul className="divide-y divide-[#e8eaf2] dark:divide-[#2e2e32]">
            {rows.map((row) => (
              <li
                key={row.id}
                className="flex flex-wrap items-center gap-3 px-5 py-4"
              >
                <span className="grid size-8 place-items-center rounded-lg border border-[#e3e1f1] bg-[#f1f0fa] text-[#9690cd] dark:border-[#3b354c] dark:bg-[#2c2938]">
                  <Icon
                    name={operations ? "operations" : "activity"}
                    className="size-4"
                  />
                </span>
                <div className="min-w-0 flex-1">
                  <strong className="block text-[12px] font-medium capitalize">
                    {row.label.replace(/[._-]/g, " ")}
                  </strong>
                  <span className={`mt-0.5 block text-[10px] ${mutedClass}`}>
                    {new Date(row.when).toLocaleString()}
                  </span>
                </div>
                <Badge
                  tone={
                    row.state === "completed" || row.state === "published"
                      ? "green"
                      : row.state === "failed" || row.state === "retry"
                        ? "amber"
                        : "neutral"
                  }
                >
                  {row.state}
                </Badge>
                {operations &&
                  ["created", "active", "retry"].includes(row.state) && (
                    <Button
                      size="sm"
                      onClick={() => void action(row, "cancel")}
                    >
                      Cancel
                    </Button>
                  )}
                {operations &&
                  row.state === "failed" &&
                  row.label !== "dead-letters" && (
                    <Button size="sm" onClick={() => void action(row, "retry")}>
                      <Icon name="refresh" className="size-3.5" />
                      Retry
                    </Button>
                  )}
              </li>
            ))}
          </ul>
        ) : (
          <div className="px-6 py-20 text-center">
            <span className="mx-auto mb-4 grid size-12 place-items-center rounded-xl border border-zinc-200 bg-zinc-100 text-zinc-700 shadow-xs dark:border-zinc-800 dark:bg-zinc-850 dark:text-zinc-300">
              <Icon
                name={operations ? "operations" : "activity"}
                className="size-6"
              />
            </span>
            <h2 className={`${headingClass} mb-2 text-[18px]`}>
              A quiet beginning.
            </h2>
            <p className={`text-[12px] ${mutedClass}`}>
              Changes will appear here as you work.
            </p>
          </div>
        )}
      </div>
    </section>
  );
}
