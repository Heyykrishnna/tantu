"use client";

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

export interface DeveloperApiKeyItem {
  id: string;
  workspaceId: string;
  name: string;
  keyPrefix: string;
  scopes: string[];
  expiresAt: string | null;
  revokedAt: string | null;
  createdAt: string;
  status: "active" | "revoked" | "expired";
}

export interface WebhookItem {
  id: string;
  workspaceId: string;
  targetUrl: string;
  subscribedEvents: string[];
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface WebhookDeliveryItem {
  id: string;
  webhookId: string;
  workspaceId: string;
  eventType: string;
  payload: Record<string, unknown>;
  responseStatus: number | null;
  errorMessage: string | null;
  attemptCount: number;
  deliveredAt: string;
}

export interface ProviderCapabilityItem {
  id: string;
  name: string;
  category: "mail" | "calendar" | "sync";
  status: "supported" | "evaluated" | "unsupported";
  capabilities: string[];
  documentation: string;
}

const availableScopes = [
  "tasks:read",
  "tasks:write",
  "calendar:read",
  "calendar:write",
  "notes:read",
  "notes:write",
  "webhooks:manage",
];

const availableEvents = [
  "task.created",
  "task.updated",
  "calendar.event_created",
  "calendar.event_updated",
  "note.created",
  "note.updated",
  "ping",
];

export default function IntegrationsPanel({
  workspaceId,
  csrf,
}: {
  workspaceId: string;
  csrf: string;
}) {
  const [activeTab, setActiveTab] = useState<"keys" | "webhooks" | "providers">(
    "keys",
  );
  const [apiKeys, setApiKeys] = useState<DeveloperApiKeyItem[]>([]);
  const [webhooks, setWebhooks] = useState<WebhookItem[]>([]);
  const [providers, setProviders] = useState<ProviderCapabilityItem[]>([]);
  const [deliveries, setDeliveries] = useState<WebhookDeliveryItem[]>([]);
  const [selectedWebhookId, setSelectedWebhookId] = useState<string | null>(
    null,
  );

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [pendingConfirmKey, setPendingConfirmKey] = useState<string | null>(
    null,
  );

  const [newKeySecret, setNewKeySecret] = useState<string | null>(null);
  const [keyName, setKeyName] = useState("");
  const [selectedScopes, setSelectedScopes] = useState<string[]>([
    "tasks:read",
    "calendar:read",
  ]);
  const [expiresInDays, setExpiresInDays] = useState(30);

  const [newWebhookSecret, setNewWebhookSecret] = useState<string | null>(null);
  const [targetUrl, setTargetUrl] = useState("");
  const [selectedEvents, setSelectedEvents] = useState<string[]>([
    "task.created",
    "ping",
  ]);

  useEffect(() => {
    const controller = new AbortController();
    Promise.all([
      api<{ apiKeys: DeveloperApiKeyItem[] }>(
        `/workspaces/${workspaceId}/api-keys`,
        (v) => v as { apiKeys: DeveloperApiKeyItem[] },
        { signal: controller.signal },
      ),
      api<{ webhooks: WebhookItem[] }>(
        `/workspaces/${workspaceId}/webhooks`,
        (v) => v as { webhooks: WebhookItem[] },
        { signal: controller.signal },
      ),
      api<{ providers: ProviderCapabilityItem[] }>(
        `/workspaces/${workspaceId}/integrations/providers`,
        (v) => v as { providers: ProviderCapabilityItem[] },
        { signal: controller.signal },
      ),
    ])
      .then(([keysRes, webhooksRes, providersRes]) => {
        setApiKeys(keysRes.apiKeys ?? []);
        setWebhooks(webhooksRes.webhooks ?? []);
        setProviders(providersRes.providers ?? []);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) {
          setError(
            err instanceof Error ? err.message : "Failed to load integrations.",
          );
          setLoading(false);
        }
      });

    return () => controller.abort();
  }, [workspaceId]);

  function loadDeliveries(webhookId: string) {
    setSelectedWebhookId(webhookId);
    setBusy(true);
    setError("");
    api<{ deliveries: WebhookDeliveryItem[] }>(
      `/workspaces/${workspaceId}/webhooks/${webhookId}/deliveries`,
      (v) => v as { deliveries: WebhookDeliveryItem[] },
    )
      .then((res) => {
        setDeliveries(res.deliveries ?? []);
        setBusy(false);
      })
      .catch((err: unknown) => {
        setError(
          err instanceof Error ? err.message : "Failed to load deliveries.",
        );
        setBusy(false);
      });
  }

  function handleCreateApiKey(e: FormEvent) {
    e.preventDefault();
    if (!keyName.trim()) return;
    setBusy(true);
    setError("");
    setNotice("");
    setNewKeySecret(null);

    api<{ apiKey: DeveloperApiKeyItem; secretKey: string }>(
      `/workspaces/${workspaceId}/api-keys`,
      (v) => v as { apiKey: DeveloperApiKeyItem; secretKey: string },
      {
        method: "POST",
        csrf,
        body: {
          name: keyName.trim(),
          scopes: selectedScopes,
          expiresInDays: expiresInDays > 0 ? expiresInDays : undefined,
        },
      },
    )
      .then((res) => {
        setApiKeys([res.apiKey, ...apiKeys]);
        setNewKeySecret(res.secretKey);
        setKeyName("");
        setNotice(
          "API key generated successfully. Copy the secret now; it will not be shown again.",
        );
        setBusy(false);
      })
      .catch((err: unknown) => {
        setError(
          err instanceof Error ? err.message : "Failed to generate API key.",
        );
        setBusy(false);
      });
  }

  function handleRevokeApiKey(keyId: string) {
    setPendingConfirmKey(null);
    setBusy(true);
    setError("");
    api(`/workspaces/${workspaceId}/api-keys/${keyId}`, (v) => v, {
      method: "DELETE",
      csrf,
    })
      .then(() => {
        setApiKeys(
          apiKeys.map((k) =>
            k.id === keyId ? { ...k, status: "revoked" as const } : k,
          ),
        );
        setNotice("API key revoked successfully.");
        setBusy(false);
      })
      .catch((err: unknown) => {
        setError(
          err instanceof Error ? err.message : "Failed to revoke API key.",
        );
        setBusy(false);
      });
  }

  function handleCreateWebhook(e: FormEvent) {
    e.preventDefault();
    if (!targetUrl.trim()) return;
    setBusy(true);
    setError("");
    setNotice("");
    setNewWebhookSecret(null);

    api<{ webhook: WebhookItem; secret: string }>(
      `/workspaces/${workspaceId}/webhooks`,
      (v) => v as { webhook: WebhookItem; secret: string },
      {
        method: "POST",
        csrf,
        body: {
          targetUrl: targetUrl.trim(),
          subscribedEvents: selectedEvents,
        },
      },
    )
      .then((res) => {
        setWebhooks([res.webhook, ...webhooks]);
        setNewWebhookSecret(res.secret);
        setTargetUrl("");
        setNotice(
          "Webhook subscription created. Store your signing secret safely.",
        );
        setBusy(false);
      })
      .catch((err: unknown) => {
        setError(
          err instanceof Error ? err.message : "Failed to register webhook.",
        );
        setBusy(false);
      });
  }

  function handleToggleWebhook(webhook: WebhookItem) {
    setBusy(true);
    setError("");
    api<{ webhook: WebhookItem }>(
      `/workspaces/${workspaceId}/webhooks/${webhook.id}`,
      (v) => v as { webhook: WebhookItem },
      {
        method: "PATCH",
        csrf,
        body: { isActive: !webhook.isActive },
      },
    )
      .then((res) => {
        setWebhooks(
          webhooks.map((w) => (w.id === webhook.id ? res.webhook : w)),
        );
        setBusy(false);
      })
      .catch((err: unknown) => {
        setError(
          err instanceof Error ? err.message : "Failed to toggle webhook.",
        );
        setBusy(false);
      });
  }

  function handleTestWebhook(webhookId: string) {
    setBusy(true);
    setError("");
    api<{ delivery: WebhookDeliveryItem; simulated: boolean }>(
      `/workspaces/${workspaceId}/webhooks/${webhookId}/test`,
      (v) => v as { delivery: WebhookDeliveryItem; simulated: boolean },
      {
        method: "POST",
        csrf,
        body: { eventType: "ping" },
      },
    )
      .then((res) => {
        setNotice(
          res.delivery.responseStatus !== null
            ? `Test ping dispatched. Delivery logged with HTTP status ${res.delivery.responseStatus}.`
            : `Test ping logged failure: ${res.delivery.errorMessage ?? "Network unreachable"}.`,
        );
        if (selectedWebhookId === webhookId) {
          setDeliveries([res.delivery, ...deliveries]);
        }
        setBusy(false);
      })
      .catch((err: unknown) => {
        setError(
          err instanceof Error ? err.message : "Failed to test webhook.",
        );
        setBusy(false);
      });
  }

  function handleRotateSecret(webhookId: string) {
    setPendingConfirmKey(null);
    setBusy(true);
    setError("");
    api<{ secret: string }>(
      `/workspaces/${workspaceId}/webhooks/${webhookId}/rotate-secret`,
      (v) => v as { secret: string },
      {
        method: "POST",
        csrf,
      },
    )
      .then((res) => {
        setNewWebhookSecret(res.secret);
        setNotice("Signing secret rotated successfully.");
        setBusy(false);
      })
      .catch((err: unknown) => {
        setError(
          err instanceof Error ? err.message : "Failed to rotate secret.",
        );
        setBusy(false);
      });
  }

  function handleDeleteWebhook(webhookId: string) {
    setPendingConfirmKey(null);
    setBusy(true);
    setError("");
    api(`/workspaces/${workspaceId}/webhooks/${webhookId}`, (v) => v, {
      method: "DELETE",
      csrf,
    })
      .then(() => {
        setWebhooks(webhooks.filter((w) => w.id !== webhookId));
        if (selectedWebhookId === webhookId) {
          setSelectedWebhookId(null);
          setDeliveries([]);
        }
        setNotice("Webhook deleted.");
        setBusy(false);
      })
      .catch((err: unknown) => {
        setError(
          err instanceof Error ? err.message : "Failed to delete webhook.",
        );
        setBusy(false);
      });
  }

  function toggleScope(scope: string) {
    if (selectedScopes.includes(scope)) {
      setSelectedScopes(selectedScopes.filter((s) => s !== scope));
    } else {
      setSelectedScopes([...selectedScopes, scope]);
    }
  }

  function toggleEvent(evt: string) {
    if (selectedEvents.includes(evt)) {
      setSelectedEvents(selectedEvents.filter((e) => e !== evt));
    } else {
      setSelectedEvents([...selectedEvents, evt]);
    }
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
          Loading integration settings...
        </p>
      </div>
    );
  }

  return (
    <div className={`${panelClass} space-y-6 p-5 sm:p-6`}>
      <div className="flex flex-col justify-between gap-4 border-b border-zinc-200 pb-4 md:flex-row md:items-center dark:border-zinc-800">
        <div>
          <h1 className={pageTitleClass}>
            Integration Ecosystem & Developer APIs
          </h1>
          <p className={`${mutedClass} mt-1.5 text-sm leading-relaxed`}>
            Manage scoped developer API credentials, signed webhooks, and
            provider capabilities.
          </p>
        </div>
        <div className="flex gap-2">
          <CandyButton
            variant="ghost"
            size="unstyled"
            type="button"
            onClick={() => setActiveTab("keys")}
            className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
              activeTab === "keys"
                ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900"
                : "text-zinc-600 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-800"
            }`}
          >
            API Keys
          </CandyButton>
          <CandyButton
            variant="ghost"
            size="unstyled"
            type="button"
            onClick={() => setActiveTab("webhooks")}
            className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
              activeTab === "webhooks"
                ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900"
                : "text-zinc-600 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-800"
            }`}
          >
            Webhooks
          </CandyButton>
          <CandyButton
            variant="ghost"
            size="unstyled"
            type="button"
            onClick={() => setActiveTab("providers")}
            className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
              activeTab === "providers"
                ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900"
                : "text-zinc-600 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-800"
            }`}
          >
            Providers Matrix
          </CandyButton>
        </div>
      </div>

      {error && <Notice tone="error">{error}</Notice>}
      {notice && <Notice tone="success">{notice}</Notice>}

      {activeTab === "keys" && (
        <div className="space-y-6 pt-4">
          {newKeySecret && (
            <div className="rounded-lg border border-emerald-300 bg-emerald-50 p-4 dark:border-emerald-800 dark:bg-emerald-950/30">
              <div className="text-sm font-semibold text-emerald-800 dark:text-emerald-300">
                New Developer API Secret Key
              </div>
              <p className="mt-1 text-xs text-emerald-700 dark:text-emerald-400">
                Save this key securely. You will not be able to view it again.
              </p>
              <div className="mt-2 flex items-center gap-2">
                <input
                  type="text"
                  readOnly
                  value={newKeySecret}
                  className="w-full rounded border border-emerald-300 bg-white px-3 py-1.5 font-mono text-sm dark:border-emerald-700 dark:bg-zinc-900"
                />
                <Button
                  variant="secondary"
                  onClick={() => navigator.clipboard.writeText(newKeySecret)}
                >
                  Copy
                </Button>
              </div>
            </div>
          )}

          <form
            onSubmit={handleCreateApiKey}
            className="space-y-4 rounded-lg border border-zinc-200 bg-zinc-50 p-4 dark:border-zinc-800 dark:bg-zinc-900/40"
          >
            <h3 className="text-base font-semibold">
              Generate Developer Access Token
            </h3>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <Field label="Key Name">
                <input
                  type="text"
                  placeholder="e.g. CI Pipeline, Automation Bot"
                  value={keyName}
                  onChange={(e) => setKeyName(e.target.value)}
                  className={inputClass}
                  required
                />
              </Field>
              <Field label="Expiration (days)">
                <input
                  type="number"
                  min="1"
                  max="365"
                  value={expiresInDays}
                  onChange={(e) =>
                    setExpiresInDays(parseInt(e.target.value, 10) || 30)
                  }
                  className={inputClass}
                />
              </Field>
            </div>

            <div>
              <span className="text-xs font-semibold text-zinc-500 uppercase">
                Allowed Token Scopes
              </span>
              <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
                {availableScopes.map((scope) => (
                  <label
                    key={scope}
                    className="flex items-center gap-2 text-sm text-zinc-700 dark:text-zinc-300"
                  >
                    <input
                      type="checkbox"
                      checked={selectedScopes.includes(scope)}
                      onChange={() => toggleScope(scope)}
                      className="rounded border-zinc-300 text-zinc-900 focus:ring-zinc-500"
                    />
                    <span className="font-mono text-xs">{scope}</span>
                  </label>
                ))}
              </div>
            </div>

            <Button type="submit" disabled={busy || !keyName.trim()}>
              Create Scoped API Key
            </Button>
          </form>

          <div className="space-y-3">
            <h3 className="text-base font-semibold">
              Active & Historical API Keys
            </h3>
            {apiKeys.length === 0 ? (
              <p className={mutedClass}>
                No API keys issued for this workspace yet.
              </p>
            ) : (
              <div className="divide-y divide-zinc-200 overflow-hidden rounded-lg border border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
                {apiKeys.map((key) => (
                  <div
                    key={key.id}
                    className="flex flex-col justify-between gap-3 p-4 sm:flex-row sm:items-center"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-medium text-zinc-900 dark:text-zinc-100">
                          {key.name}
                        </span>
                        <span
                          className={`rounded px-2 py-0.5 font-mono text-xs ${
                            key.status === "active"
                              ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300"
                              : key.status === "expired"
                                ? "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300"
                                : "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300"
                          }`}
                        >
                          {key.status}
                        </span>
                      </div>
                      <div className="mt-1 font-mono text-xs text-zinc-500">
                        Prefix: {key.keyPrefix} • Created:{" "}
                        {new Date(key.createdAt).toLocaleDateString()}
                        {key.expiresAt &&
                          ` • Expires: ${new Date(key.expiresAt).toLocaleDateString()}`}
                      </div>
                      <div className="mt-2 flex flex-wrap gap-1">
                        {key.scopes.map((s) => (
                          <span
                            key={s}
                            className="rounded bg-zinc-100 px-2 py-0.5 font-mono text-xs text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300"
                          >
                            {s}
                          </span>
                        ))}
                      </div>
                    </div>
                    {key.status === "active" &&
                      (pendingConfirmKey === `revoke:${key.id}` ? (
                        <div className="flex items-center gap-1.5 self-start sm:self-center">
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => handleRevokeApiKey(key.id)}
                            disabled={busy}
                            className="text-red-600 dark:text-red-400"
                          >
                            Confirm Revoke
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => setPendingConfirmKey(null)}
                            disabled={busy}
                          >
                            Cancel
                          </Button>
                        </div>
                      ) : (
                        <Button
                          variant="secondary"
                          onClick={() =>
                            setPendingConfirmKey(`revoke:${key.id}`)
                          }
                          disabled={busy}
                          className="self-start text-red-600 sm:self-center dark:text-red-400"
                        >
                          Revoke
                        </Button>
                      ))}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {activeTab === "webhooks" && (
        <div className="space-y-6 pt-4">
          {newWebhookSecret && (
            <div className="rounded-lg border border-zinc-200 bg-zinc-100 p-4 dark:border-zinc-800 dark:bg-zinc-850">
              <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Webhook HMAC-SHA256 Signing Secret
              </div>
              <p className="mt-1 text-xs text-zinc-600 dark:text-zinc-400">
                Use this secret to verify X-Tantu-Signature headers on incoming
                dispatches.
              </p>
              <div className="mt-2 flex items-center gap-2">
                <input
                  type="text"
                  readOnly
                  value={newWebhookSecret}
                  className="w-full rounded border border-zinc-300 bg-white px-3 py-1.5 font-mono text-sm dark:border-zinc-700 dark:bg-[#141416]"
                />
                <Button
                  variant="secondary"
                  onClick={() =>
                    navigator.clipboard.writeText(newWebhookSecret)
                  }
                >
                  Copy
                </Button>
              </div>
            </div>
          )}

          <form
            onSubmit={handleCreateWebhook}
            className="space-y-4 rounded-lg border border-zinc-200 bg-zinc-50 p-4 dark:border-zinc-800 dark:bg-zinc-900/40"
          >
            <h3 className="text-base font-semibold">
              Register New Webhook Endpoint
            </h3>
            <Field label="Target Destination URL">
              <input
                type="url"
                placeholder="https://api.yourdomain.com/webhooks/tantu"
                value={targetUrl}
                onChange={(e) => setTargetUrl(e.target.value)}
                className={inputClass}
                required
              />
            </Field>

            <div>
              <span className="text-xs font-semibold text-zinc-500 uppercase">
                Subscribed Workspace Events
              </span>
              <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
                {availableEvents.map((evt) => (
                  <label
                    key={evt}
                    className="flex items-center gap-2 text-sm text-zinc-700 dark:text-zinc-300"
                  >
                    <input
                      type="checkbox"
                      checked={selectedEvents.includes(evt)}
                      onChange={() => toggleEvent(evt)}
                      className="rounded border-zinc-300 text-zinc-900 focus:ring-zinc-500"
                    />
                    <span className="font-mono text-xs">{evt}</span>
                  </label>
                ))}
              </div>
            </div>

            <Button type="submit" disabled={busy || !targetUrl.trim()}>
              Subscribe Webhook
            </Button>
          </form>

          <div className="space-y-4">
            <h3 className="text-base font-semibold">
              Registered Webhook Endpoints
            </h3>
            {webhooks.length === 0 ? (
              <p className={mutedClass}>No webhook subscriptions configured.</p>
            ) : (
              <div className="space-y-3">
                {webhooks.map((wh) => (
                  <div
                    key={wh.id}
                    className="space-y-3 rounded-lg border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900"
                  >
                    <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
                      <div className="font-mono text-sm font-medium break-all text-zinc-900 dark:text-zinc-100">
                        {wh.targetUrl}
                      </div>
                      <div className="flex items-center gap-2">
                        <span
                          className={`rounded px-2 py-0.5 font-mono text-xs ${
                            wh.isActive
                              ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300"
                              : "bg-zinc-200 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-400"
                          }`}
                        >
                          {wh.isActive ? "active" : "paused"}
                        </span>
                        <Button
                          variant="secondary"
                          onClick={() => handleToggleWebhook(wh)}
                          disabled={busy}
                          className="text-xs"
                        >
                          {wh.isActive ? "Pause" : "Enable"}
                        </Button>
                        <Button
                          variant="secondary"
                          onClick={() => handleTestWebhook(wh.id)}
                          disabled={busy}
                          className="text-xs"
                        >
                          Test Ping
                        </Button>
                        {pendingConfirmKey === `rotate:${wh.id}` ? (
                          <>
                            <Button
                              variant="secondary"
                              onClick={() => handleRotateSecret(wh.id)}
                              disabled={busy}
                              className="text-xs text-amber-600 dark:text-amber-400"
                            >
                              Confirm Rotate
                            </Button>
                            <Button
                              variant="ghost"
                              onClick={() => setPendingConfirmKey(null)}
                              disabled={busy}
                              className="text-xs"
                            >
                              Cancel
                            </Button>
                          </>
                        ) : (
                          <Button
                            variant="secondary"
                            onClick={() =>
                              setPendingConfirmKey(`rotate:${wh.id}`)
                            }
                            disabled={busy}
                            className="text-xs"
                          >
                            Rotate Secret
                          </Button>
                        )}
                        {pendingConfirmKey === `delete:${wh.id}` ? (
                          <>
                            <Button
                              variant="secondary"
                              onClick={() => handleDeleteWebhook(wh.id)}
                              disabled={busy}
                              className="text-xs text-red-600 dark:text-red-400"
                            >
                              Confirm Delete
                            </Button>
                            <Button
                              variant="ghost"
                              onClick={() => setPendingConfirmKey(null)}
                              disabled={busy}
                              className="text-xs"
                            >
                              Cancel
                            </Button>
                          </>
                        ) : (
                          <Button
                            variant="secondary"
                            onClick={() =>
                              setPendingConfirmKey(`delete:${wh.id}`)
                            }
                            disabled={busy}
                            className="text-xs text-red-600 dark:text-red-400"
                          >
                            Delete
                          </Button>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="text-zinc-500">Events:</span>
                      {wh.subscribedEvents.map((evt) => (
                        <span
                          key={evt}
                          className="rounded bg-zinc-100 px-2 py-0.5 font-mono text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300"
                        >
                          {evt}
                        </span>
                      ))}
                    </div>

                    <div className="flex items-center justify-between border-t border-zinc-100 pt-2 text-xs dark:border-zinc-800">
                      <span className="text-zinc-400">
                        Created: {new Date(wh.createdAt).toLocaleDateString()}
                      </span>
                      <CandyButton
                        variant="ghost"
                        size="unstyled"
                        type="button"
                        onClick={() => loadDeliveries(wh.id)}
                        className="font-medium text-zinc-600 underline hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200"
                      >
                        {selectedWebhookId === wh.id
                          ? "Refresh Delivery Ledger"
                          : "View Delivery Ledger"}
                      </CandyButton>
                    </div>

                    {selectedWebhookId === wh.id && (
                      <div className="mt-3 space-y-2 border-t border-zinc-200 pt-3 dark:border-zinc-800">
                        <div className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                          Recent Delivery Ledger ({deliveries.length} entries)
                        </div>
                        {deliveries.length === 0 ? (
                          <p className="text-xs text-zinc-400">
                            No deliveries recorded yet. Try sending a test ping.
                          </p>
                        ) : (
                          <div className="max-h-48 divide-y divide-zinc-100 overflow-y-auto rounded border border-zinc-100 font-mono text-xs dark:divide-zinc-800 dark:border-zinc-800">
                            {deliveries.map((del) => (
                              <div
                                key={del.id}
                                className="flex items-center justify-between p-2"
                              >
                                <div className="flex items-center gap-2">
                                  <span
                                    className={`rounded px-1.5 py-0.5 ${
                                      del.responseStatus &&
                                      del.responseStatus < 300
                                        ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300"
                                        : "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300"
                                    }`}
                                  >
                                    {del.responseStatus || "ERR"}
                                  </span>
                                  <span className="font-semibold">
                                    {del.eventType}
                                  </span>
                                </div>
                                <div className="text-zinc-400">
                                  {new Date(
                                    del.deliveredAt,
                                  ).toLocaleTimeString()}{" "}
                                  (Attempt #{del.attemptCount})
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {activeTab === "providers" && (
        <div className="space-y-4 pt-4">
          <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-4 dark:border-zinc-800 dark:bg-zinc-900/40">
            <h3 className="text-base font-semibold">
              Evaluated Additional Providers Matrix
            </h3>
            <p className="mt-1 text-xs text-zinc-500">
              Truthful provider support contract status. Evaluated providers do
              not claim unverified production parity.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {providers.map((p) => (
              <div
                key={p.id}
                className="space-y-3 rounded-lg border border-zinc-200 p-4 dark:border-zinc-800"
              >
                <div className="flex items-center justify-between">
                  <h4 className="font-semibold text-zinc-900 dark:text-zinc-100">
                    {p.name}
                  </h4>
                  <span
                    className={`rounded px-2 py-0.5 font-mono text-xs ${
                      p.status === "supported"
                        ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300"
                        : "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300"
                    }`}
                  >
                    {p.status}
                  </span>
                </div>
                <p className="text-xs leading-relaxed text-zinc-600 dark:text-zinc-400">
                  {p.documentation}
                </p>
                <div className="flex flex-wrap gap-1 pt-1">
                  {p.capabilities.map((cap) => (
                    <span
                      key={cap}
                      className="rounded bg-zinc-100 px-2 py-0.5 font-mono text-xs text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400"
                    >
                      {cap}
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
