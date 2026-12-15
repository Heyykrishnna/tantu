"use client";

import { Select } from "@/components/ui/select";
import { CandyButton } from "@/components/ui/candy-button";
import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { api } from "../lib/api";
import {
  Button,
  Field,
  Notice,
  pageTitleClass,
  inputClass,
  mutedClass,
  panelClass,
} from "../components/ui";
import { Orb } from "@/components/ui/orb";

export interface SharingExposureItem {
  id: string;
  workspaceId: string;
  targetRecordId: string;
  targetRecordType: "page" | "task" | "project" | "collection";
  recipientEmail: string;
  accessLevel: "view" | "comment" | "edit" | "admin";
  inheritedAccess: Array<{
    sourceId: string;
    sourceType: string;
    role: string;
  }>;
  inaccessibleReferences: Array<{
    referenceId: string;
    referenceType: string;
    title: string;
  }>;
  exposureSummary: string;
  createdAt: string;
}

export interface HandoverPackItem {
  id: string;
  workspaceId: string;
  title: string;
  fromUserId: string;
  toUserEmail: string;
  handoverToken: string;
  status: "pending" | "accepted" | "revoked" | "expired";
  recordIds: string[];
  checklist: Array<{ task: string; completed: boolean }>;
  notes: string | null;
  expiresAt: string;
  acceptedAt: string | null;
  createdAt: string;
}

export interface KnowledgeFreshnessItem {
  id: string;
  workspaceId: string;
  pageId: string;
  reviewCadenceDays: number;
  lastReviewedAt: string;
  freshnessStatus: "fresh" | "due_for_review" | "stale";
  sourceChangeAlerts: string[];
  updatedAt: string;
}

export interface ScenarioPlanItem {
  id: string;
  workspaceId: string;
  name: string;
  baselineProjectId: string | null;
  description: string | null;
  modifications: Array<{
    entityId: string;
    field: string;
    baselineValue: unknown;
    simulatedValue: unknown;
  }>;
  impactSummary: {
    deadlineShiftDays: number;
    workloadDeltaHours: number;
    impactedCommitmentCount: number;
    feasibility: "feasible" | "tight" | "infeasible";
  };
  createdAt: string;
  updatedAt: string;
}

export interface AttentionBudgetItem {
  workspaceId: string;
  userId: string;
  focusWindowStart: string;
  focusWindowEnd: string;
  batchingIntervalMinutes: number;
  urgentBypassEnabled: boolean;
}

export default function FutureDiscoveryPanel({
  workspaceId,
  csrf,
}: {
  workspaceId: string;
  csrf: string;
}) {
  const [activeTab, setActiveTab] = useState<
    "exposure" | "handover" | "freshness" | "scenarios" | "attention"
  >("exposure");

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const [previews, setPreviews] = useState<SharingExposureItem[]>([]);
  const [workspaceRecords, setWorkspaceRecords] = useState<{
    page: Array<{ id: string; title: string }>;
    task: Array<{ id: string; title: string }>;
    project: Array<{ id: string; title: string }>;
    collection: Array<{ id: string; title: string }>;
  }>({ page: [], task: [], project: [], collection: [] });
  const [targetId, setTargetId] = useState("");
  const [targetType, setTargetType] = useState<
    "page" | "task" | "project" | "collection"
  >("page");
  const [recipientEmail, setRecipientEmail] = useState("");
  const [accessLevel, setAccessLevel] = useState<
    "view" | "comment" | "edit" | "admin"
  >("view");
  const [latestPreview, setLatestPreview] =
    useState<SharingExposureItem | null>(null);

  const [handovers, setHandovers] = useState<HandoverPackItem[]>([]);
  const [handoverTitle, setHandoverTitle] = useState("");
  const [handoverEmail, setHandoverEmail] = useState("");
  const [handoverNotes, setHandoverNotes] = useState("");
  const [selectedHandoverIds, setSelectedHandoverIds] = useState<string[]>([]);

  const [freshnessList, setFreshnessList] = useState<KnowledgeFreshnessItem[]>(
    [],
  );
  const [verifyPageId, setVerifyPageId] = useState("");

  const [scenarios, setScenarios] = useState<ScenarioPlanItem[]>([]);
  const [scenarioName, setScenarioName] = useState("");
  const [deadlineShiftInput, setDeadlineShiftInput] = useState(5);
  const [workloadDeltaInput, setWorkloadDeltaInput] = useState(10);

  const [, setAttention] = useState<AttentionBudgetItem | null>(null);
  const [focusStart, setFocusStart] = useState("09:00");
  const [focusEnd, setFocusEnd] = useState("12:00");
  const [batchingInterval, setBatchingInterval] = useState(60);
  const [urgentBypass, setUrgentBypass] = useState(true);

  useEffect(() => {
    const controller = new AbortController();
    Promise.all([
      api<{ previews: SharingExposureItem[] }>(
        `/workspaces/${workspaceId}/exposure/previews`,
        (v) => v as { previews: SharingExposureItem[] },
        { signal: controller.signal },
      ),
      api<{ packs: HandoverPackItem[] }>(
        `/workspaces/${workspaceId}/handovers`,
        (v) => v as { packs: HandoverPackItem[] },
        { signal: controller.signal },
      ),
      api<{ reviews: KnowledgeFreshnessItem[] }>(
        `/workspaces/${workspaceId}/freshness`,
        (v) => v as { reviews: KnowledgeFreshnessItem[] },
        { signal: controller.signal },
      ),
      api<{ scenarios: ScenarioPlanItem[] }>(
        `/workspaces/${workspaceId}/scenarios`,
        (v) => v as { scenarios: ScenarioPlanItem[] },
        { signal: controller.signal },
      ),
      api<{ budget: AttentionBudgetItem }>(
        `/workspaces/${workspaceId}/attention-budget`,
        (v) => v as { budget: AttentionBudgetItem },
        { signal: controller.signal },
      ),
      api<{ items: Array<{ id: string; title: string }> }>(
        `/workspaces/${workspaceId}/pages?limit=25`,
        (v) => v as { items: Array<{ id: string; title: string }> },
        { signal: controller.signal },
      ).catch(() => ({ items: [] })),
      api<{ items: Array<{ id: string; title: string }> }>(
        `/workspaces/${workspaceId}/tasks?limit=25`,
        (v) => v as { items: Array<{ id: string; title: string }> },
        { signal: controller.signal },
      ).catch(() => ({ items: [] })),
      api<{ items: Array<{ id: string; title?: string; name?: string }> }>(
        `/workspaces/${workspaceId}/projects?limit=25`,
        (v) =>
          v as { items: Array<{ id: string; title?: string; name?: string }> },
        { signal: controller.signal },
      ).catch(() => ({ items: [] })),
      api<{ items: Array<{ id: string; title: string }> }>(
        `/workspaces/${workspaceId}/collections`,
        (v) => v as { items: Array<{ id: string; title: string }> },
        { signal: controller.signal },
      ).catch(() => ({ items: [] })),
    ])
      .then(
        ([
          prevRes,
          handRes,
          freshRes,
          scenRes,
          attRes,
          pagesRes,
          tasksRes,
          projectsRes,
          collectionsRes,
        ]) => {
          setPreviews(prevRes.previews ?? []);
          setHandovers(handRes.packs ?? []);
          setFreshnessList(freshRes.reviews ?? []);
          setScenarios(scenRes.scenarios ?? []);
          const pages = pagesRes.items ?? [];
          const tasks = tasksRes.items ?? [];
          const projects = (projectsRes.items ?? []).map((p) => ({
            id: p.id,
            title: p.title ?? p.name ?? p.id,
          }));
          const collections = collectionsRes.items ?? [];
          setWorkspaceRecords({
            page: pages,
            task: tasks,
            project: projects,
            collection: collections,
          });
          setTargetId(pages[0]?.id ?? tasks[0]?.id ?? "");
          setVerifyPageId(pages[0]?.id ?? "");
          setSelectedHandoverIds(
            [...tasks.slice(0, 1), ...pages.slice(0, 1)].map((item) => item.id),
          );
          const b = attRes.budget;
          setAttention(b);
          setFocusStart(b.focusWindowStart);
          setFocusEnd(b.focusWindowEnd);
          setBatchingInterval(b.batchingIntervalMinutes);
          setUrgentBypass(b.urgentBypassEnabled);
          setLoading(false);
        },
      )
      .catch((err: unknown) => {
        if (!controller.signal.aborted) {
          setError(
            err instanceof Error
              ? err.message
              : "Failed to load discovery data.",
          );
          setLoading(false);
        }
      });

    return () => controller.abort();
  }, [workspaceId]);

  function previewExposure(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");

    api<{ preview: SharingExposureItem }>(
      `/workspaces/${workspaceId}/exposure/preview`,
      (v) => v as { preview: SharingExposureItem },
      {
        method: "POST",
        csrf,
        body: {
          targetRecordId: targetId.trim(),
          targetRecordType: targetType,
          recipientEmail: recipientEmail.trim(),
          accessLevel,
        },
      },
    )
      .then((res) => {
        setLatestPreview(res.preview);
        setPreviews([res.preview, ...previews]);
        setNotice(
          "Exposure map evaluated. Review visible links and inherited rights below.",
        );
        setBusy(false);
      })
      .catch((err: unknown) => {
        setError(
          err instanceof Error ? err.message : "Exposure evaluation failed.",
        );
        setBusy(false);
      });
  }

  function handleCreateHandover(e: FormEvent) {
    e.preventDefault();
    if (
      !handoverTitle.trim() ||
      !handoverEmail.trim() ||
      selectedHandoverIds.length === 0
    )
      return;
    setBusy(true);
    setError("");
    setNotice("");

    api<{ pack: HandoverPackItem }>(
      `/workspaces/${workspaceId}/handovers`,
      (v) => v as { pack: HandoverPackItem },
      {
        method: "POST",
        csrf,
        body: {
          title: handoverTitle.trim(),
          toUserEmail: handoverEmail.trim(),
          recordIds: selectedHandoverIds,
          notes: handoverNotes.trim() || undefined,
          expiryDays: 14,
        },
      },
    )
      .then((res) => {
        setHandovers([res.pack, ...handovers]);
        setHandoverTitle("");
        setHandoverEmail("");
        setHandoverNotes("");
        setNotice(
          `Handover pack created with token: ${res.pack.handoverToken}`,
        );
        setBusy(false);
      })
      .catch((err: unknown) => {
        setError(
          err instanceof Error
            ? err.message
            : "Failed to create handover pack.",
        );
        setBusy(false);
      });
  }

  function handleRevokeHandover(packId: string) {
    setBusy(true);
    setError("");
    api(`/workspaces/${workspaceId}/handovers/${packId}`, (v) => v, {
      method: "DELETE",
      csrf,
    })
      .then(() => {
        setHandovers(
          handovers.map((p) =>
            p.id === packId ? { ...p, status: "revoked" as const } : p,
          ),
        );
        setNotice("Handover pack revoked.");
        setBusy(false);
      })
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : "Failed to revoke pack.");
        setBusy(false);
      });
  }

  function markFresh(pageId: string) {
    setBusy(true);
    setError("");
    api<{ review: KnowledgeFreshnessItem }>(
      `/workspaces/${workspaceId}/freshness/${pageId}/verify`,
      (v) => v as { review: KnowledgeFreshnessItem },
      {
        method: "POST",
        csrf,
        body: { reviewCadenceDays: 90 },
      },
    )
      .then((res) => {
        setFreshnessList(
          freshnessList.map((f) => (f.pageId === pageId ? res.review : f)),
        );
        setNotice(
          `Freshness verified for page '${pageId}'. Next review in 90 days.`,
        );
        setBusy(false);
      })
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : "Verification failed.");
        setBusy(false);
      });
  }

  function handleCreateScenario(e: FormEvent) {
    e.preventDefault();
    if (!scenarioName.trim()) return;
    setBusy(true);
    setError("");
    setNotice("");

    const simulatedModifications = [
      {
        entityId: workspaceRecords.task[0]?.id ?? "baseline-schedule",
        field: "deadline",
        baselineValue: new Date().toISOString().slice(0, 10),
        simulatedValue: new Date(Date.now() + deadlineShiftInput * 86_400_000)
          .toISOString()
          .slice(0, 10),
      },
      {
        entityId:
          workspaceRecords.task[1]?.id ??
          workspaceRecords.task[0]?.id ??
          "baseline-effort",
        field: "estimateMinutes",
        baselineValue: 120,
        simulatedValue: 120 + workloadDeltaInput * 60,
      },
    ];

    api<{ scenario: ScenarioPlanItem }>(
      `/workspaces/${workspaceId}/scenarios`,
      (v) => v as { scenario: ScenarioPlanItem },
      {
        method: "POST",
        csrf,
        body: {
          name: scenarioName.trim(),
          baselineProjectId: workspaceRecords.project[0]?.id,
          description: "Simulated schedule shift and estimate revision impact",
          modifications: simulatedModifications,
        },
      },
    )
      .then((res) => {
        setScenarios([res.scenario, ...scenarios]);
        setScenarioName("");
        setNotice(
          `Scenario '${res.scenario.name}' created with feasibility: ${res.scenario.impactSummary.feasibility}.`,
        );
        setBusy(false);
      })
      .catch((err: unknown) => {
        setError(
          err instanceof Error ? err.message : "Failed to simulate scenario.",
        );
        setBusy(false);
      });
  }

  function handleSaveAttention(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");

    api<{ budget: AttentionBudgetItem }>(
      `/workspaces/${workspaceId}/attention-budget`,
      (v) => v as { budget: AttentionBudgetItem },
      {
        method: "PUT",
        csrf,
        body: {
          focusWindowStart: focusStart,
          focusWindowEnd: focusEnd,
          batchingIntervalMinutes: batchingInterval,
          urgentBypassEnabled: urgentBypass,
        },
      },
    )
      .then((res) => {
        setAttention(res.budget);
        setNotice("Attention budget and focus windows updated.");
        setBusy(false);
      })
      .catch((err: unknown) => {
        setError(
          err instanceof Error
            ? err.message
            : "Failed to update attention budget.",
        );
        setBusy(false);
      });
  }

  if (loading) {
    return (
      <div
        className={`${panelClass} flex flex-col items-center justify-center gap-3 p-12 text-center`}
      >
        <Orb
          state="solving"
          interactive={false}
          theme="auto"
          size={64}
          display={44}
        />
        <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
          Loading future discovery capabilities...
        </p>
      </div>
    );
  }

  return (
    <div className={`${panelClass} space-y-6 p-5 sm:p-6`}>
      <div className="flex flex-col justify-between gap-4 border-b border-zinc-200 pb-4 md:flex-row md:items-center dark:border-zinc-800">
        <div>
          <h1 className={pageTitleClass}>
            Future Discovery & Advanced Capabilities
          </h1>
          <p className={`${mutedClass} mt-1.5 text-sm leading-relaxed`}>
            Explore and evaluate exposure maps, handover packs, knowledge
            freshness, and scenario planning.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <CandyButton
            variant="ghost"
            size="unstyled"
            type="button"
            onClick={() => setActiveTab("exposure")}
            className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
              activeTab === "exposure"
                ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900"
                : "text-zinc-600 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-800"
            }`}
          >
            Exposure Map
          </CandyButton>
          <CandyButton
            variant="ghost"
            size="unstyled"
            type="button"
            onClick={() => setActiveTab("handover")}
            className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
              activeTab === "handover"
                ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900"
                : "text-zinc-600 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-800"
            }`}
          >
            Handover Packs
          </CandyButton>
          <CandyButton
            variant="ghost"
            size="unstyled"
            type="button"
            onClick={() => setActiveTab("freshness")}
            className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
              activeTab === "freshness"
                ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900"
                : "text-zinc-600 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-800"
            }`}
          >
            Knowledge Freshness
          </CandyButton>
          <CandyButton
            variant="ghost"
            size="unstyled"
            type="button"
            onClick={() => setActiveTab("scenarios")}
            className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
              activeTab === "scenarios"
                ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900"
                : "text-zinc-600 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-800"
            }`}
          >
            Scenario Planning
          </CandyButton>
          <CandyButton
            variant="ghost"
            size="unstyled"
            type="button"
            onClick={() => setActiveTab("attention")}
            className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
              activeTab === "attention"
                ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900"
                : "text-zinc-600 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-800"
            }`}
          >
            Attention Budgets
          </CandyButton>
        </div>
      </div>

      {error && <Notice tone="error">{error}</Notice>}
      {notice && <Notice tone="success">{notice}</Notice>}

      {activeTab === "exposure" && (
        <div className="space-y-6 pt-4">
          <form
            onSubmit={previewExposure}
            className="space-y-4 rounded-lg border border-zinc-200 bg-zinc-50 p-4 dark:border-zinc-800 dark:bg-zinc-900/40"
          >
            <h3 className="text-base font-semibold">
              Evaluate Sharing Preview & Exposure Map (F-05)
            </h3>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
              <Field label="Target Record">
                {workspaceRecords[targetType].length > 0 ? (
                  <Select
                    value={targetId}
                    onChange={(e) => setTargetId(e.target.value)}
                    className={inputClass}
                  >
                    {workspaceRecords[targetType].map((rec) => (
                      <option key={rec.id} value={rec.id}>
                        {rec.title}
                      </option>
                    ))}
                  </Select>
                ) : (
                  <input
                    type="text"
                    placeholder="Record UUID"
                    value={targetId}
                    onChange={(e) => setTargetId(e.target.value)}
                    className={inputClass}
                    required
                  />
                )}
              </Field>
              <Field label="Record Type">
                <Select
                  value={targetType}
                  onChange={(e) => {
                    const nextType = e.target.value as
                      "page" | "task" | "project" | "collection";
                    setTargetType(nextType);
                    setTargetId(workspaceRecords[nextType][0]?.id ?? "");
                  }}
                  className={inputClass}
                >
                  <option value="page">Page</option>
                  <option value="task">Task</option>
                  <option value="project">Project</option>
                  <option value="collection">Collection</option>
                </Select>
              </Field>
              <Field label="Recipient Email">
                <input
                  type="email"
                  value={recipientEmail}
                  onChange={(e) => setRecipientEmail(e.target.value)}
                  className={inputClass}
                  required
                />
              </Field>
              <Field label="Granted Access">
                <Select
                  value={accessLevel}
                  onChange={(e) =>
                    setAccessLevel(
                      e.target.value as "view" | "comment" | "edit" | "admin",
                    )
                  }
                  className={inputClass}
                >
                  <option value="view">View</option>
                  <option value="comment">Comment</option>
                  <option value="edit">Edit</option>
                  <option value="admin">Admin</option>
                </Select>
              </Field>
            </div>
            <Button type="submit" disabled={busy}>
              Inspect Exposure Map
            </Button>
          </form>

          {latestPreview && (
            <div className="space-y-3 rounded-lg border border-blue-200 bg-blue-50/50 p-4 dark:border-blue-900 dark:bg-blue-950/20">
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-semibold text-blue-900 dark:text-blue-300">
                  Simulated Recipient Exposure Result
                </h4>
                <span className="rounded bg-blue-200 px-2 py-0.5 font-mono text-xs text-blue-800 uppercase dark:bg-blue-900 dark:text-blue-200">
                  {latestPreview.accessLevel}
                </span>
              </div>
              <p className="text-xs text-zinc-700 dark:text-zinc-300">
                {latestPreview.exposureSummary}
              </p>
              <div className="font-mono text-xs text-zinc-500">
                Inherited context: {latestPreview.inheritedAccess.length} parent
                permissions validated.
              </div>
            </div>
          )}

          <div className="space-y-3">
            <h4 className="text-base font-semibold">
              Recent Exposure Map Evaluations
            </h4>
            {previews.length === 0 ? (
              <p className={mutedClass}>
                No exposure map evaluations conducted yet.
              </p>
            ) : (
              <div className="divide-y divide-zinc-200 overflow-hidden rounded-lg border border-zinc-200 text-xs dark:divide-zinc-800 dark:border-zinc-800">
                {previews.map((prev) => (
                  <div
                    key={prev.id}
                    className="flex items-center justify-between p-3"
                  >
                    <div>
                      <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                        {prev.recipientEmail}
                      </span>
                      <span className="ml-2 text-zinc-500">
                        ({prev.targetRecordType}: {prev.targetRecordId})
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="rounded bg-zinc-100 px-2 py-0.5 font-mono text-[11px] dark:bg-zinc-800">
                        {prev.accessLevel}
                      </span>
                      <span className="text-zinc-400">
                        {new Date(prev.createdAt).toLocaleDateString()}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {activeTab === "handover" && (
        <div className="space-y-6 pt-4">
          <form
            onSubmit={handleCreateHandover}
            className="space-y-4 rounded-lg border border-zinc-200 bg-zinc-50 p-4 dark:border-zinc-800 dark:bg-zinc-900/40"
          >
            <h3 className="text-base font-semibold">
              Initiate Secure Handover Pack (F-03)
            </h3>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <Field label="Handover Title">
                <input
                  type="text"
                  placeholder="e.g. Q4 Sprint Leadership Transfer"
                  value={handoverTitle}
                  onChange={(e) => setHandoverTitle(e.target.value)}
                  className={inputClass}
                  required
                />
              </Field>
              <Field label="Recipient Email">
                <input
                  type="email"
                  placeholder="successor@example.com"
                  value={handoverEmail}
                  onChange={(e) => setHandoverEmail(e.target.value)}
                  className={inputClass}
                  required
                />
              </Field>
            </div>
            <Field label="Handover Briefing Notes">
              <textarea
                rows={2}
                placeholder="Key context, pending deliverables, and stakeholder expectations..."
                value={handoverNotes}
                onChange={(e) => setHandoverNotes(e.target.value)}
                className={inputClass}
              />
            </Field>
            <Field label="Records to Include">
              {workspaceRecords.task.length + workspaceRecords.page.length ===
              0 ? (
                <p className={`text-xs ${mutedClass}`}>
                  Create at least one task or page to bundle into a handover
                  pack.
                </p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {[
                    ...workspaceRecords.task.slice(0, 6),
                    ...workspaceRecords.page.slice(0, 6),
                  ].map((rec) => {
                    const checked = selectedHandoverIds.includes(rec.id);
                    return (
                      <label
                        key={rec.id}
                        className="inline-flex cursor-pointer items-center gap-1.5 rounded border border-zinc-200 bg-white px-2.5 py-1 text-xs dark:border-zinc-700 dark:bg-zinc-900"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setSelectedHandoverIds((curr) =>
                              checked
                                ? curr.filter((id) => id !== rec.id)
                                : [...curr, rec.id],
                            )
                          }
                        />
                        <span className="max-w-44 truncate">{rec.title}</span>
                      </label>
                    );
                  })}
                </div>
              )}
            </Field>
            <Button
              type="submit"
              disabled={
                busy ||
                !handoverTitle.trim() ||
                !handoverEmail.trim() ||
                selectedHandoverIds.length === 0
              }
            >
              Create Handover Pack
            </Button>
          </form>

          <div className="space-y-3">
            <h4 className="text-base font-semibold">
              Active & Completed Handover Packs
            </h4>
            {handovers.length === 0 ? (
              <p className={mutedClass}>
                No handover packs active in this workspace.
              </p>
            ) : (
              <div className="divide-y divide-zinc-200 overflow-hidden rounded-lg border border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
                {handovers.map((h) => (
                  <div
                    key={h.id}
                    className="flex flex-col justify-between gap-3 p-4 sm:flex-row sm:items-center"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                          {h.title}
                        </span>
                        <span
                          className={`rounded px-2 py-0.5 font-mono text-xs ${
                            h.status === "accepted"
                              ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300"
                              : h.status === "pending"
                                ? "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300"
                                : "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300"
                          }`}
                        >
                          {h.status}
                        </span>
                      </div>
                      <div className="mt-1 text-xs text-zinc-500">
                        To: {h.toUserEmail} • Token:{" "}
                        <span className="font-mono">
                          {h.handoverToken.slice(0, 12)}...
                        </span>
                      </div>
                      {h.checklist && h.checklist.length > 0 && (
                        <div className="mt-2 text-xs text-zinc-600 dark:text-zinc-400">
                          {h.checklist.length} handover responsibilities linked.
                        </div>
                      )}
                    </div>
                    {h.status === "pending" && (
                      <Button
                        variant="secondary"
                        onClick={() => handleRevokeHandover(h.id)}
                        disabled={busy}
                        className="self-start text-xs text-red-600 sm:self-center dark:text-red-400"
                      >
                        Revoke
                      </Button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {activeTab === "freshness" && (
        <div className="space-y-6 pt-4">
          <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-4 dark:border-zinc-800 dark:bg-zinc-900/40">
            <h3 className="text-base font-semibold">
              Knowledge Freshness & Review Cycles (F-04)
            </h3>
            <p className="mt-1 text-xs text-zinc-500">
              Automated review schedules ensure documentation remains accurate
              and flags changes to linked source entities.
            </p>
          </div>

          <div className="space-y-3">
            <h4 className="text-base font-semibold">Audited Workspace Pages</h4>
            {freshnessList.length === 0 ? (
              <div className="space-y-3 rounded-lg border border-zinc-200 p-4 text-center dark:border-zinc-800">
                <p className={mutedClass}>
                  {workspaceRecords.page.length > 0
                    ? "Select a page below to register a 90-day freshness verification schedule."
                    : "No pages exist yet. Create a page first to track its freshness schedule."}
                </p>
                {workspaceRecords.page.length > 0 && (
                  <div className="mx-auto flex max-w-md flex-wrap items-center justify-center gap-2">
                    <Select
                      aria-label="Select page for freshness check"
                      value={verifyPageId}
                      onChange={(e) => setVerifyPageId(e.target.value)}
                      className={inputClass}
                    >
                      {workspaceRecords.page.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.title}
                        </option>
                      ))}
                    </Select>
                    <Button
                      variant="secondary"
                      onClick={() => verifyPageId && markFresh(verifyPageId)}
                      disabled={busy || !verifyPageId}
                      className="text-xs"
                    >
                      Register Freshness Schedule
                    </Button>
                  </div>
                )}
              </div>
            ) : (
              <div className="divide-y divide-zinc-200 overflow-hidden rounded-lg border border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
                {freshnessList.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between p-4"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                          {item.pageId}
                        </span>
                        <span
                          className={`rounded px-2 py-0.5 font-mono text-xs ${
                            item.freshnessStatus === "fresh"
                              ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300"
                              : item.freshnessStatus === "due_for_review"
                                ? "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300"
                                : "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300"
                          }`}
                        >
                          {item.freshnessStatus}
                        </span>
                      </div>
                      <div className="mt-1 text-xs text-zinc-500">
                        Cadence: {item.reviewCadenceDays} days • Last Reviewed:{" "}
                        {new Date(item.lastReviewedAt).toLocaleDateString()}
                      </div>
                    </div>
                    <Button
                      variant="secondary"
                      onClick={() => markFresh(item.pageId)}
                      disabled={busy}
                      className="text-xs"
                    >
                      Confirm Freshness
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {activeTab === "scenarios" && (
        <div className="space-y-6 pt-4">
          <form
            onSubmit={handleCreateScenario}
            className="space-y-4 rounded-lg border border-zinc-200 bg-zinc-50 p-4 dark:border-zinc-800 dark:bg-zinc-900/40"
          >
            <h3 className="text-base font-semibold">
              Workspace Scenario Planning & Impact Simulation (F-01)
            </h3>
            <Field label="Scenario Name">
              <input
                type="text"
                placeholder="e.g. Expedited Q4 Delivery (+5h buffer, -3 days)"
                value={scenarioName}
                onChange={(e) => setScenarioName(e.target.value)}
                className={inputClass}
                required
              />
            </Field>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <Field label="Simulated Deadline Shift (days)">
                <input
                  type="number"
                  value={deadlineShiftInput}
                  onChange={(e) =>
                    setDeadlineShiftInput(parseInt(e.target.value, 10) || 0)
                  }
                  className={inputClass}
                />
              </Field>
              <Field label="Simulated Workload Delta (hours)">
                <input
                  type="number"
                  value={workloadDeltaInput}
                  onChange={(e) =>
                    setWorkloadDeltaInput(parseInt(e.target.value, 10) || 0)
                  }
                  className={inputClass}
                />
              </Field>
            </div>
            <Button type="submit" disabled={busy || !scenarioName.trim()}>
              Run Scenario Impact Simulation
            </Button>
          </form>

          <div className="space-y-3">
            <h4 className="text-base font-semibold">
              Simulated Workspace Scenarios
            </h4>
            {scenarios.length === 0 ? (
              <p className={mutedClass}>No scenario simulations created yet.</p>
            ) : (
              <div className="space-y-3">
                {scenarios.map((scen) => (
                  <div
                    key={scen.id}
                    className="space-y-2 rounded-lg border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                        {scen.name}
                      </span>
                      <span
                        className={`rounded px-2 py-0.5 font-mono text-xs ${
                          scen.impactSummary.feasibility === "feasible"
                            ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300"
                            : scen.impactSummary.feasibility === "tight"
                              ? "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300"
                              : "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300"
                        }`}
                      >
                        {scen.impactSummary.feasibility}
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-2 pt-2 font-mono text-xs text-zinc-600 dark:text-zinc-400">
                      <div>Shift: {scen.impactSummary.deadlineShiftDays}d</div>
                      <div>
                        Workload: {scen.impactSummary.workloadDeltaHours}h
                      </div>
                      <div>
                        Commitments:{" "}
                        {scen.impactSummary.impactedCommitmentCount}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {activeTab === "attention" && (
        <form onSubmit={handleSaveAttention} className="space-y-6 pt-4">
          <div className="space-y-4 rounded-lg border border-zinc-200 bg-zinc-50 p-4 dark:border-zinc-800 dark:bg-zinc-900/40">
            <h3 className="text-base font-semibold">
              Attention Budgets & Interruption Controls (F-06)
            </h3>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <Field label="Daily Focus Window Start">
                <input
                  type="text"
                  value={focusStart}
                  onChange={(e) => setFocusStart(e.target.value)}
                  className={inputClass}
                />
              </Field>
              <Field label="Daily Focus Window End">
                <input
                  type="text"
                  value={focusEnd}
                  onChange={(e) => setFocusEnd(e.target.value)}
                  className={inputClass}
                />
              </Field>
            </div>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <Field label="Batching Interval (minutes)">
                <input
                  type="number"
                  min="15"
                  max="480"
                  value={batchingInterval}
                  onChange={(e) =>
                    setBatchingInterval(parseInt(e.target.value, 10) || 60)
                  }
                  className={inputClass}
                />
              </Field>
              <label className="flex cursor-pointer items-center gap-3 self-end rounded-lg border border-zinc-200 bg-white p-3 dark:border-zinc-800 dark:bg-zinc-900">
                <input
                  type="checkbox"
                  checked={urgentBypass}
                  onChange={(e) => setUrgentBypass(e.target.checked)}
                  className="rounded text-zinc-900 focus:ring-zinc-500"
                />
                <span className="text-sm text-zinc-700 dark:text-zinc-300">
                  Allow Urgent Priority Bypasses
                </span>
              </label>
            </div>
            <Button type="submit" disabled={busy}>
              Save Attention Budget
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}
