"use client";

import { CandyButton } from "@/components/ui/candy-button";
import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { api } from "../lib/api";
import { Icon } from "../components/icon";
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

export interface AiSettingsItem {
  workspaceId: string;
  isEnabled: boolean;
  provider: "local-deterministic" | "openai" | "gemini" | "anthropic";
  allowedScopes: string[];
  maxMonthlyTokens: number;
  usedMonthlyTokens: number;
  updatedAt: string;
}

export interface SourceCitationItem {
  sourceId: string;
  sourceType: string;
  excerpt: string;
  timestamp: string;
}

export interface ActionItemData {
  title: string;
  assignee?: string;
  dueDate?: string;
}

export interface MeetingBriefItem {
  id: string;
  workspaceId: string;
  eventId: string;
  title: string;
  meetingDate: string;
  attendees: Array<{ name: string; email: string }>;
  linkedTaskIds: string[];
  linkedDecisionIds: string[];
  linkedPromiseIds: string[];
  keyTopics: string[];
  citations: SourceCitationItem[];
  actionItems: ActionItemData[];
  generationMode: "deterministic" | "assisted";
  version: number;
  createdAt: string;
  updatedAt: string;
}

export default function MeetingBriefsPanel({
  workspaceId,
  csrf,
}: {
  workspaceId: string;
  csrf: string;
}) {
  const [briefs, setBriefs] = useState<MeetingBriefItem[]>([]);
  const [settings, setSettings] = useState<AiSettingsItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const [selectedBrief, setSelectedBrief] = useState<MeetingBriefItem | null>(
    null,
  );

  const [isCreating, setIsCreating] = useState(false);
  const [eventTitle, setEventTitle] = useState("");
  const [meetingDate, setMeetingDate] = useState(
    new Date().toISOString().slice(0, 10),
  );
  const [attendeeEmail, setAttendeeEmail] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    Promise.all([
      api<{ briefs: MeetingBriefItem[] }>(
        `/workspaces/${workspaceId}/meetings/briefs`,
        (v) => v as { briefs: MeetingBriefItem[] },
        { signal: controller.signal },
      ),
      api<{ settings: AiSettingsItem }>(
        `/workspaces/${workspaceId}/ai/settings`,
        (v) => v as { settings: AiSettingsItem },
        { signal: controller.signal },
      ),
    ])
      .then(([briefsRes, settingsRes]) => {
        setBriefs(briefsRes.briefs ?? []);
        setSettings(settingsRes.settings);
        if (briefsRes.briefs && briefsRes.briefs.length > 0) {
          setSelectedBrief(briefsRes.briefs[0] ?? null);
        }
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) {
          setError(
            err instanceof Error
              ? err.message
              : "Failed to load meeting briefs.",
          );
          setLoading(false);
        }
      });

    return () => controller.abort();
  }, [workspaceId]);

  function handleToggleAi(enabled: boolean) {
    if (!settings) return;
    setBusy(true);
    setError("");
    api<{ settings: AiSettingsItem }>(
      `/workspaces/${workspaceId}/ai/settings`,
      (v) => v as { settings: AiSettingsItem },
      {
        method: "PUT",
        csrf,
        body: {
          isEnabled: enabled,
          provider: settings.provider,
        },
      },
    )
      .then((res) => {
        setSettings(res.settings);
        setNotice(
          enabled
            ? "AI assistance opted in."
            : "AI assistance disabled. Full deterministic operation active.",
        );
        setBusy(false);
      })
      .catch((err: unknown) => {
        setError(
          err instanceof Error ? err.message : "Failed to update AI settings.",
        );
        setBusy(false);
      });
  }

  function handleCreateBrief(e: FormEvent) {
    e.preventDefault();
    if (!eventTitle.trim()) return;

    setBusy(true);
    setError("");
    const eventId = `event-${Date.now()}`;
    const attendees = attendeeEmail.trim()
      ? [
          {
            name: attendeeEmail.split("@")[0] ?? "Attendee",
            email: attendeeEmail.trim(),
          },
        ]
      : [];

    api<{ brief: MeetingBriefItem }>(
      `/workspaces/${workspaceId}/meetings/${eventId}/brief`,
      (v) => v as { brief: MeetingBriefItem },
      {
        method: "POST",
        csrf,
        body: {
          title: eventTitle.trim(),
          meetingDate,
          attendees,
        },
      },
    )
      .then((res) => {
        setBriefs((prev) => [res.brief, ...prev]);
        setSelectedBrief(res.brief);
        setIsCreating(false);
        setEventTitle("");
        setAttendeeEmail("");
        setNotice(
          "Meeting brief compiled from source tasks, decisions, and promises.",
        );
        setBusy(false);
      })
      .catch((err: unknown) => {
        setError(
          err instanceof Error ? err.message : "Failed to prepare brief.",
        );
        setBusy(false);
      });
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className={pageTitleClass}>
            Meeting Preparation & Review Briefs
          </h1>
          <p className={`${mutedClass} mt-1.5 text-sm leading-relaxed`}>
            Source-grounded agenda preparation, decisions review, and action
            tracking with deterministic fallbacks.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="primary"
            onClick={() => setIsCreating(true)}
            disabled={busy}
          >
            <Icon name="plus" className="size-4" />
            <span>Prepare Brief</span>
          </Button>
        </div>
      </div>

      {notice && <Notice tone="success">{notice}</Notice>}
      {error && <Notice tone="error">{error}</Notice>}

      {settings && (
        <div
          className={`${panelClass} flex flex-col justify-between gap-4 border-l-4 p-5 sm:flex-row sm:items-center sm:p-6 ${settings.isEnabled ? "border-l-zinc-900 dark:border-l-zinc-100" : "border-l-zinc-400"}`}
        >
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold">AI Assistance Mode:</span>
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${settings.isEnabled ? "bg-zinc-100 text-zinc-900 dark:bg-zinc-800 dark:text-zinc-100" : "bg-zinc-100 text-zinc-800 dark:bg-zinc-800 dark:text-zinc-300"}`}
              >
                {settings.isEnabled
                  ? "Opted In (Assisted)"
                  : "Disabled (Deterministic Only)"}
              </span>
            </div>
            <p className="text-xs text-zinc-500">
              Provider: {settings.provider} • Tokens:{" "}
              {settings.usedMonthlyTokens} / {settings.maxMonthlyTokens}
            </p>
          </div>
          <Button
            type="button"
            variant={settings.isEnabled ? "secondary" : "primary"}
            onClick={() => handleToggleAi(!settings.isEnabled)}
            disabled={busy}
          >
            <span>
              {settings.isEnabled ? "Opt Out / Disable AI" : "Opt In to AI"}
            </span>
          </Button>
        </div>
      )}

      {isCreating && (
        <form
          onSubmit={handleCreateBrief}
          className={`${panelClass} space-y-4 p-5 sm:p-6`}
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-medium">Prepare New Meeting Brief</h3>
            <CandyButton
              variant="ghost"
              size="unstyled"
              type="button"
              onClick={() => setIsCreating(false)}
              className="text-xs text-zinc-400 hover:text-zinc-600"
            >
              Cancel
            </CandyButton>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Field label="Meeting / Event Title">
              <input
                type="text"
                value={eventTitle}
                onChange={(e) => setEventTitle(e.target.value)}
                placeholder="e.g. Architecture Alignment & Roadmap Sync"
                className={inputClass}
                maxLength={200}
                required
              />
            </Field>
            <Field label="Date">
              <input
                type="date"
                value={meetingDate}
                onChange={(e) => setMeetingDate(e.target.value)}
                className={inputClass}
                required
              />
            </Field>
            <Field label="Key Attendee Email (Optional)">
              <input
                type="email"
                value={attendeeEmail}
                onChange={(e) => setAttendeeEmail(e.target.value)}
                placeholder="lead@example.com"
                className={inputClass}
              />
            </Field>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="ghost"
              onClick={() => setIsCreating(false)}
            >
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={busy}>
              {busy ? "Compiling..." : "Compile Brief"}
            </Button>
          </div>
        </form>
      )}

      {loading ? (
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
            Loading meeting briefs...
          </p>
        </div>
      ) : briefs.length === 0 ? (
        <div className={`${panelClass} space-y-2 p-8 text-center`}>
          <Icon name="brain" className="mx-auto size-8 text-zinc-400" />
          <h3 className="text-sm font-medium">No meeting briefs generated</h3>
          <p className="mx-auto max-w-sm text-xs text-zinc-500">
            Meeting briefs correlate open tasks, confirmed decisions, and
            bilateral promises into a source-grounded agenda.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
          <div className="space-y-2">
            <h3 className="text-xs font-bold tracking-wider text-zinc-500 uppercase">
              Briefs Ledger ({briefs.length})
            </h3>
            <div className="max-h-96 space-y-2 overflow-y-auto">
              {briefs.map((b) => (
                <div
                  key={b.id}
                  onClick={() => setSelectedBrief(b)}
                  className={`cursor-pointer rounded-lg border p-3 text-xs transition-colors ${
                    selectedBrief?.id === b.id
                      ? "border-zinc-900 bg-zinc-100 dark:border-zinc-100 dark:bg-zinc-800"
                      : "border-zinc-200 bg-white hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900 dark:hover:bg-zinc-800/50"
                  }`}
                >
                  <div className="text-sm font-medium">{b.title}</div>
                  <div className="mt-1 flex items-center justify-between text-[11px] text-zinc-500">
                    <span>{b.meetingDate}</span>
                    <span className="capitalize">{b.generationMode}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="space-y-4 md:col-span-2">
            {selectedBrief ? (
              <div className={`${panelClass} space-y-4 p-5 sm:p-6`}>
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-base font-semibold">
                      {selectedBrief.title}
                    </h3>
                    <p className="text-xs text-zinc-500">
                      Date: {selectedBrief.meetingDate} • Mode:{" "}
                      {selectedBrief.generationMode} • v{selectedBrief.version}
                    </p>
                  </div>
                </div>

                <div className="space-y-2">
                  <h4 className="text-xs font-bold tracking-wider text-zinc-500 uppercase">
                    Discussion Topics ({selectedBrief.keyTopics.length})
                  </h4>
                  <ul className="list-inside list-disc space-y-1 text-xs text-zinc-700 dark:text-zinc-300">
                    {selectedBrief.keyTopics.map((topic, i) => (
                      <li key={i}>{topic}</li>
                    ))}
                  </ul>
                </div>

                <div className="space-y-2">
                  <h4 className="text-xs font-bold tracking-wider text-zinc-500 uppercase">
                    Action Items ({selectedBrief.actionItems.length})
                  </h4>
                  {selectedBrief.actionItems.length === 0 ? (
                    <div className="text-xs text-zinc-500">
                      No immediate action items.
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      {selectedBrief.actionItems.map((item, i) => (
                        <div
                          key={i}
                          className="flex justify-between rounded border border-zinc-200 bg-zinc-50 p-2 text-xs dark:border-zinc-800 dark:bg-zinc-950"
                        >
                          <span>{item.title}</span>
                          {item.dueDate && (
                            <span className="font-mono text-zinc-400">
                              {item.dueDate}
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="space-y-2">
                  <h4 className="text-xs font-bold tracking-wider text-zinc-500 uppercase">
                    Source Citations ({selectedBrief.citations.length})
                  </h4>
                  <div className="max-h-48 space-y-1.5 overflow-y-auto">
                    {selectedBrief.citations.map((c, i) => (
                      <div
                        key={i}
                        className="space-y-0.5 rounded border border-zinc-100 bg-zinc-50 p-2 text-[11px] dark:border-zinc-900 dark:bg-zinc-950"
                      >
                        <div className="flex justify-between text-[10px] text-zinc-400">
                          <span className="font-semibold uppercase">
                            {c.sourceType}
                          </span>
                          <span>
                            {new Date(c.timestamp).toLocaleTimeString()}
                          </span>
                        </div>
                        <div className="text-zinc-700 italic dark:text-zinc-300">
                          {c.excerpt}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              <div
                className={`${panelClass} p-8 text-center text-xs text-zinc-500`}
              >
                Select a meeting brief from the ledger to inspect topics,
                citations, and action items.
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
