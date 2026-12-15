"use client";

import { Select } from "@/components/ui/select";
import { CandyButton } from "@/components/ui/candy-button";
import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { motion } from "motion/react";
import { api } from "../lib/api";
import { Orb } from "@/components/ui/orb";
import {
  Button,
  Field,
  Notice,
  pageTitleClass,
  inputClass,
  mutedClass,
  panelClass,
} from "../components/ui";

export interface DlpRuleItem {
  id: string;
  name: string;
  pattern: string;
  category: "pii" | "financial" | "credentials" | "custom";
  action: "redact" | "flag";
  replacement: string;
}

export interface EnterprisePolicyItem {
  workspaceId: string;
  ssoEnforced: boolean;
  ssoProvider: "saml" | "oidc" | "none";
  sessionDurationMinutes: number;
  allowedIpRanges: string[];
  dlpEnabled: boolean;
  dlpRules: DlpRuleItem[];
  retentionDays: number;
  updatedAt: string;
}

export interface DlpLogItem {
  id: string;
  workspaceId: string;
  ruleName: string;
  matchedPattern: string;
  entityType: string;
  entityId: string;
  redactedSnippet: string;
  createdAt: string;
}

export interface AuditExportItem {
  id: string;
  workspaceId: string;
  exportFormat: "ndjson" | "csv";
  status: "completed" | "pending" | "failed";
  downloadToken: string;
  recordCount: number;
  checksumSha256: string;
  expiresAt: string;
  createdAt: string;
}

export interface OperatingModelEvaluation {
  ssoScimLifecycle: {
    status: string;
    standard: string;
    findings: string;
  };
  selfHostingEvaluation: {
    status: string;
    operationalCostRatio: string;
    supportBurden: string;
    recommendation: string;
  };
  dataRetentionAndDlp: {
    status: string;
    complianceCoverage: string[];
    exportFormats: string[];
  };
}

export default function EnterprisePanel({
  workspaceId,
  csrf,
}: {
  workspaceId: string;
  csrf: string;
}) {
  const [activeTab, setActiveTab] = useState<
    "policy" | "dlp" | "audit" | "evaluation" | "requests"
  >("policy");
  const [policy, setPolicy] = useState<EnterprisePolicyItem | null>(null);
  const [dlpLogs, setDlpLogs] = useState<DlpLogItem[]>([]);
  const [auditExports, setAuditExports] = useState<AuditExportItem[]>([]);
  const [evaluation, setEvaluation] = useState<OperatingModelEvaluation | null>(
    null,
  );
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const [ssoEnforced, setSsoEnforced] = useState(false);
  const [ssoProvider, setSsoProvider] = useState<"saml" | "oidc" | "none">(
    "none",
  );
  const [sessionMinutes, setSessionMinutes] = useState(480);
  const [ipRangesInput, setIpRangesInput] = useState("");
  const [retentionDays, setRetentionDays] = useState(365);

  const [testText, setTestText] = useState(
    "Meeting note: contact John at 123-45-6789 or charge card 4111222233334444 with key tk_live_998877665544332211",
  );
  const [scanResult, setScanResult] = useState<{
    cleanText: string;
    matched: boolean;
    violations: Array<{ ruleName: string; snippet: string }>;
  } | null>(null);
  const [exportFormat, setExportFormat] = useState<"ndjson" | "csv">("ndjson");

  useEffect(() => {
    const controller = new AbortController();
    Promise.all([
      api<{ policy: EnterprisePolicyItem }>(
        `/workspaces/${workspaceId}/enterprise-policy`,
        (v) => v as { policy: EnterprisePolicyItem },
        { signal: controller.signal },
      ),
      api<{ logs: DlpLogItem[] }>(
        `/workspaces/${workspaceId}/dlp/logs`,
        (v) => v as { logs: DlpLogItem[] },
        { signal: controller.signal },
      ),
      api<{ exports: AuditExportItem[] }>(
        `/workspaces/${workspaceId}/audit-exports`,
        (v) => v as { exports: AuditExportItem[] },
        { signal: controller.signal },
      ),
      api<{ evaluation: OperatingModelEvaluation }>(
        `/workspaces/${workspaceId}/operating-model/evaluation`,
        (v) => v as { evaluation: OperatingModelEvaluation },
        { signal: controller.signal },
      ),
    ])
      .then(([policyRes, logsRes, exportsRes, evalRes]) => {
        const p = policyRes.policy;
        setPolicy(p);
        setSsoEnforced(p.ssoEnforced);
        setSsoProvider(p.ssoProvider);
        setSessionMinutes(p.sessionDurationMinutes);
        setIpRangesInput((p.allowedIpRanges ?? []).join(", "));
        setRetentionDays(p.retentionDays);
        setDlpLogs(logsRes.logs ?? []);
        setAuditExports(exportsRes.exports ?? []);
        setEvaluation(evalRes.evaluation);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) {
          setError(
            err instanceof Error
              ? err.message
              : "Failed to load enterprise settings.",
          );
          setLoading(false);
        }
      });

    return () => controller.abort();
  }, [workspaceId]);

  function handleSavePolicy(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");

    api<{ policy: EnterprisePolicyItem }>(
      `/workspaces/${workspaceId}/enterprise-policy`,
      (v) => v as { policy: EnterprisePolicyItem },
      {
        method: "PUT",
        csrf,
        body: {
          retentionDays,
        },
      },
    )
      .then((res) => {
        setPolicy(res.policy);
        setNotice("Enterprise governance policy updated successfully.");
        setBusy(false);
      })
      .catch((err: unknown) => {
        setError(
          err instanceof Error
            ? err.message
            : "Failed to update enterprise policy.",
        );
        setBusy(false);
      });
  }

  function handleToggleDlp(enabled: boolean) {
    setBusy(true);
    setError("");
    api<{ policy: EnterprisePolicyItem }>(
      `/workspaces/${workspaceId}/enterprise-policy`,
      (v) => v as { policy: EnterprisePolicyItem },
      {
        method: "PUT",
        csrf,
        body: { dlpEnabled: enabled },
      },
    )
      .then((res) => {
        setPolicy(res.policy);
        setNotice(`Data Loss Prevention ${enabled ? "enabled" : "disabled"}.`);
        setBusy(false);
      })
      .catch((err: unknown) => {
        setError(
          err instanceof Error ? err.message : "Failed to update DLP status.",
        );
        setBusy(false);
      });
  }

  function handleScanTestText() {
    if (!testText.trim()) return;
    setBusy(true);
    setError("");
    api<{
      scan: {
        cleanText: string;
        matched: boolean;
        violations: Array<{ ruleName: string; snippet: string }>;
      };
    }>(
      `/workspaces/${workspaceId}/dlp/scan`,
      (v) =>
        v as {
          scan: {
            cleanText: string;
            matched: boolean;
            violations: Array<{ ruleName: string; snippet: string }>;
          };
        },
      {
        method: "POST",
        csrf,
        body: { content: testText },
      },
    )
      .then((res) => {
        setScanResult(res.scan);
        setBusy(false);
      })
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : "DLP scan failed.");
        setBusy(false);
      });
  }

  function downloadAudit(exp: AuditExportItem) {
    setBusy(true);
    setError("");
    api<{ payload: string; fileName: string; mediaType: string }>(
      `/workspaces/${workspaceId}/audit-exports/${exp.id}/file`,
      (v) => v as { payload: string; fileName: string; mediaType: string },
    )
      .then((res) => {
        const blob = new Blob([res.payload], { type: res.mediaType });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = res.fileName;
        link.click();
        URL.revokeObjectURL(url);
        setNotice(`Downloaded ${res.fileName}.`);
      })
      .catch((err: unknown) => {
        setError(
          err instanceof Error
            ? err.message
            : "Failed to download audit export.",
        );
      })
      .finally(() => setBusy(false));
  }

  function createAudit() {
    setBusy(true);
    setError("");
    api<{ export: AuditExportItem }>(
      `/workspaces/${workspaceId}/audit-exports`,
      (v) => v as { export: AuditExportItem },
      {
        method: "POST",
        csrf,
        body: { format: exportFormat },
      },
    )
      .then((res) => {
        setAuditExports([res.export, ...auditExports]);
        setNotice(
          `Audit export initiated in ${res.export.exportFormat.toUpperCase()} format.`,
        );
        setBusy(false);
      })
      .catch((err: unknown) => {
        setError(
          err instanceof Error ? err.message : "Failed to create audit export.",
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
          display={48}
        />
        <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
          Loading enterprise governance controls...
        </p>
      </div>
    );
  }

  return (
    <div className={`${panelClass} space-y-6 p-5 sm:p-6`}>
      <div className="flex flex-col justify-between gap-4 border-b border-zinc-200 pb-4 md:flex-row md:items-center dark:border-zinc-800">
        <div>
          <h1 className={pageTitleClass}>
            Enterprise Governance & Policy Controls
          </h1>
          <p className={`${mutedClass} mt-1.5 text-sm leading-relaxed`}>
            Review identity integration prerequisites, DLP redaction rules,
            audit exports, and operating model compliance.
          </p>
        </div>
        <div className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-zinc-200/80 bg-zinc-100/90 p-1 dark:border-zinc-800 dark:bg-zinc-900">
          {(
            [
              ["policy", "Policy & SSO"],
              ["dlp", "Data Loss Prevention"],
              ["audit", "Audit Exports"],
              ["evaluation", "Operating Models"],
              ["requests", "Access Requests"],
            ] as const
          ).map(([tabKey, tabLabel]) => (
            <CandyButton
              variant="ghost"
              size="unstyled"
              key={tabKey}
              type="button"
              onClick={() => setActiveTab(tabKey)}
              className="relative rounded-lg px-3 py-1.5 text-xs font-medium transition-colors outline-none"
            >
              {activeTab === tabKey && (
                <motion.div
                  layoutId="enterprise-tab-pill"
                  transition={{ type: "spring", stiffness: 450, damping: 32 }}
                  className="absolute inset-0 rounded-lg border border-zinc-200/90 bg-white shadow-xs dark:border-zinc-700 dark:bg-zinc-800"
                />
              )}
              <span
                className={`relative z-10 ${
                  activeTab === tabKey
                    ? "font-semibold text-zinc-950 dark:text-white"
                    : "text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100"
                }`}
              >
                {tabLabel}
              </span>
            </CandyButton>
          ))}
        </div>
      </div>

      {error && <Notice tone="error">{error}</Notice>}
      {notice && <Notice tone="success">{notice}</Notice>}

      {activeTab === "policy" && (
        <form onSubmit={handleSavePolicy} className="space-y-6 pt-4">
          <div className="space-y-4 rounded-lg border border-zinc-200 bg-zinc-50 p-4 dark:border-zinc-800 dark:bg-zinc-900/40">
            <h3 className="text-base font-semibold">
              Single Sign-On (SSO) & Identity Federation
            </h3>
            <Notice>
              SSO/SCIM requires a configured and verified identity provider.
              Per-workspace session limits and network restrictions are not
              enforced in this foundation release. Existing sign-in and server
              session controls remain active.
            </Notice>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <label className="flex cursor-pointer items-center gap-3 rounded-lg border border-zinc-200 bg-white p-3 dark:border-zinc-800 dark:bg-zinc-900">
                <input
                  type="checkbox"
                  disabled
                  checked={ssoEnforced}
                  onChange={(e) => setSsoEnforced(e.target.checked)}
                  className="rounded text-zinc-900 focus:ring-zinc-500"
                />
                <div>
                  <div className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
                    Enforce SSO For All Members
                  </div>
                  <div className="text-xs text-zinc-500">
                    Require IdP authentication before granting workspace session
                    tokens.
                  </div>
                </div>
              </label>

              <Field label="Identity Provider Protocol">
                <Select
                  disabled
                  value={ssoProvider}
                  onChange={(e) =>
                    setSsoProvider(e.target.value as "saml" | "oidc" | "none")
                  }
                  className={inputClass}
                >
                  <option value="none">None (Password / Magic Link)</option>
                  <option value="saml">SAML 2.0 (Okta, Azure AD, Ping)</option>
                  <option value="oidc">OpenID Connect (OIDC)</option>
                </Select>
              </Field>
            </div>
          </div>

          <div className="space-y-4 rounded-lg border border-zinc-200 bg-zinc-50 p-4 dark:border-zinc-800 dark:bg-zinc-900/40">
            <h3 className="text-base font-semibold">
              Session Governance & Network Boundaries
            </h3>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <Field label="Max Active Session Duration (minutes)">
                <input
                  type="number"
                  min="15"
                  max="10080"
                  disabled
                  value={sessionMinutes}
                  onChange={(e) =>
                    setSessionMinutes(parseInt(e.target.value, 10) || 480)
                  }
                  className={inputClass}
                />
              </Field>
              <Field label="Data Retention Policy (days)">
                <input
                  type="number"
                  min="30"
                  max="3650"
                  value={retentionDays}
                  onChange={(e) =>
                    setRetentionDays(parseInt(e.target.value, 10) || 365)
                  }
                  className={inputClass}
                />
              </Field>
            </div>

            <Field label="Allowed IP Ranges / CIDR Blocks (comma separated)">
              <input
                type="text"
                placeholder="e.g. 192.168.1.0/24, 10.0.0.0/16"
                disabled
                value={ipRangesInput}
                onChange={(e) => setIpRangesInput(e.target.value)}
                className={inputClass}
              />
            </Field>
          </div>

          <Button type="submit" disabled={busy}>
            Save Enterprise Policy
          </Button>
        </form>
      )}

      {activeTab === "dlp" && (
        <div className="space-y-6 pt-4">
          <div className="flex items-center justify-between rounded-lg border border-zinc-200 bg-zinc-50 p-4 dark:border-zinc-800 dark:bg-zinc-900/40">
            <div>
              <h3 className="text-base font-semibold">
                Data Loss Prevention (DLP) Engine
              </h3>
              <p className="mt-1 text-xs text-zinc-500">
                Scans input text, comments, and task bodies to automatically
                mask sensitive PII, credit cards, and API secrets.
              </p>
            </div>
            <Button
              variant="secondary"
              onClick={() => handleToggleDlp(!policy?.dlpEnabled)}
              disabled={busy}
            >
              {policy?.dlpEnabled ? "Disable DLP" : "Enable DLP"}
            </Button>
          </div>

          <div className="space-y-3">
            <h4 className="text-sm font-semibold text-zinc-500 uppercase">
              Active Pattern Detection Rules
            </h4>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              {(policy?.dlpRules ?? []).map((rule) => (
                <div
                  key={rule.id}
                  className="rounded-lg border border-zinc-200 bg-white p-3 dark:border-zinc-800 dark:bg-zinc-900"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                      {rule.name}
                    </span>
                    <span className="rounded bg-zinc-100 px-1.5 py-0.5 font-mono text-[10px] text-zinc-600 uppercase dark:bg-zinc-800 dark:text-zinc-400">
                      {rule.category}
                    </span>
                  </div>
                  <div className="mt-2 truncate font-mono text-[11px] text-zinc-400">
                    Pattern: {rule.pattern}
                  </div>
                  <div className="mt-1 font-mono text-xs text-emerald-600 dark:text-emerald-400">
                    Mask: {rule.replacement}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="space-y-4 rounded-lg border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
            <h4 className="text-base font-semibold">
              Live Redaction Tester Console
            </h4>
            <Field label="Sample Text to Evaluate">
              <textarea
                rows={3}
                value={testText}
                onChange={(e) => setTestText(e.target.value)}
                className={inputClass}
              />
            </Field>

            <Button
              onClick={handleScanTestText}
              disabled={busy || !testText.trim()}
            >
              Execute Live DLP Scan
            </Button>

            {scanResult && (
              <div className="mt-4 space-y-2 rounded-lg border border-zinc-200 bg-zinc-50 p-3 dark:border-zinc-800 dark:bg-zinc-950/40">
                <div className="flex items-center justify-between text-xs font-semibold">
                  <span>Sanitized Output</span>
                  <span
                    className={
                      scanResult.matched
                        ? "font-mono text-amber-600"
                        : "font-mono text-emerald-600"
                    }
                  >
                    {scanResult.matched
                      ? `${scanResult.violations.length} violations detected & masked`
                      : "Clean (No matches)"}
                  </span>
                </div>
                <div className="rounded border border-zinc-200 bg-white p-2.5 font-mono text-xs text-zinc-800 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200">
                  {scanResult.cleanText}
                </div>
              </div>
            )}
          </div>

          <div className="space-y-3">
            <h4 className="text-base font-semibold">
              DLP Violation & Masking Audit Trail
            </h4>
            {dlpLogs.length === 0 ? (
              <p className={mutedClass}>
                No redactions logged in this workspace.
              </p>
            ) : (
              <div className="divide-y divide-zinc-200 overflow-hidden rounded-lg border border-zinc-200 font-mono text-xs dark:divide-zinc-800 dark:border-zinc-800">
                {dlpLogs.map((log) => (
                  <div
                    key={log.id}
                    className="flex items-center justify-between p-3"
                  >
                    <div>
                      <span className="font-semibold text-zinc-800 dark:text-zinc-200">
                        {log.ruleName}
                      </span>
                      <span className="ml-2 text-zinc-400">
                        Matched: {log.redactedSnippet}
                      </span>
                    </div>
                    <div className="text-zinc-400">
                      {new Date(log.createdAt).toLocaleDateString()}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {activeTab === "audit" && (
        <div className="space-y-6 pt-4">
          <div className="flex flex-col justify-between gap-4 rounded-lg border border-zinc-200 bg-zinc-50 p-4 sm:flex-row sm:items-center dark:border-zinc-800 dark:bg-zinc-900/40">
            <div>
              <h3 className="text-base font-semibold">
                Cryptographically Signed Audit Export
              </h3>
              <p className="mt-1 text-xs text-zinc-500">
                Stream workspace access and record history with SHA-256
                verification hashes for compliance verification.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Select
                value={exportFormat}
                onChange={(e) =>
                  setExportFormat(e.target.value as "ndjson" | "csv")
                }
                className={inputClass}
              >
                <option value="ndjson">NDJSON Stream</option>
                <option value="csv">CSV Flat File</option>
              </Select>
              <Button onClick={createAudit} disabled={busy}>
                Generate Export
              </Button>
            </div>
          </div>

          <div className="space-y-3">
            <h3 className="text-base font-semibold">Audit Export History</h3>
            {auditExports.length === 0 ? (
              <p className={mutedClass}>No audit exports generated yet.</p>
            ) : (
              <div className="divide-y divide-zinc-200 overflow-hidden rounded-lg border border-zinc-200 font-mono text-xs dark:divide-zinc-800 dark:border-zinc-800">
                {auditExports.map((exp) => (
                  <div
                    key={exp.id}
                    className="flex flex-col justify-between gap-3 bg-white p-4 sm:flex-row sm:items-center dark:bg-zinc-900"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-zinc-900 uppercase dark:text-zinc-100">
                          {exp.exportFormat} Audit Ledger
                        </span>
                        <span className="rounded bg-emerald-100 px-2 py-0.5 text-[10px] text-emerald-700 dark:bg-emerald-950 dark:text-emerald-400">
                          {exp.recordCount} events
                        </span>
                      </div>
                      <div className="mt-1 text-[11px] break-all text-zinc-400">
                        SHA-256: {exp.checksumSha256}
                      </div>
                      <div className="mt-1 text-[11px] text-zinc-500">
                        Created: {new Date(exp.createdAt).toLocaleDateString()}{" "}
                        • Expires:{" "}
                        {new Date(exp.expiresAt).toLocaleDateString()}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 self-start text-[11px] text-zinc-600 sm:self-center dark:text-zinc-400">
                      <span>
                        Token:{" "}
                        <span className="rounded bg-zinc-100 px-2 py-1 dark:bg-zinc-800">
                          {exp.downloadToken.slice(0, 14)}...
                        </span>
                      </span>
                      {exp.status === "completed" && (
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => downloadAudit(exp)}
                          disabled={busy}
                        >
                          Download {exp.exportFormat.toUpperCase()}
                        </Button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {activeTab === "evaluation" && (
        <div className="space-y-6 pt-4">
          <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-4 dark:border-zinc-800 dark:bg-zinc-900/40">
            <h3 className="text-base font-semibold">
              Operating Models & Architecture Qualifications
            </h3>
            <p className="mt-1 text-xs text-zinc-500">
              Qualified enterprise architecture evaluations against real
              operational responsibilities (L3.2).
            </p>
          </div>

          {evaluation && (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              <div className="space-y-3 rounded-lg border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
                <div className="flex items-center justify-between">
                  <h4 className="text-sm font-semibold">Identity & SCIM</h4>
                  <span className="rounded bg-blue-100 px-2 py-0.5 font-mono text-[10px] text-blue-800 dark:bg-blue-950 dark:text-blue-300">
                    {evaluation.ssoScimLifecycle.status}
                  </span>
                </div>
                <div className="text-xs text-zinc-600 dark:text-zinc-400">
                  <strong>Standard:</strong>{" "}
                  {evaluation.ssoScimLifecycle.standard}
                </div>
                <p className="text-xs leading-relaxed text-zinc-500">
                  {evaluation.ssoScimLifecycle.findings}
                </p>
              </div>

              <div className="space-y-3 rounded-lg border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
                <div className="flex items-center justify-between">
                  <h4 className="text-sm font-semibold">Self-Hosting Model</h4>
                  <span className="rounded bg-amber-100 px-2 py-0.5 font-mono text-[10px] text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                    {evaluation.selfHostingEvaluation.status}
                  </span>
                </div>
                <div className="text-xs text-zinc-600 dark:text-zinc-400">
                  <strong>Cost Ratio:</strong>{" "}
                  {evaluation.selfHostingEvaluation.operationalCostRatio}
                </div>
                <p className="text-xs leading-relaxed text-zinc-500">
                  {evaluation.selfHostingEvaluation.recommendation}
                </p>
              </div>

              <div className="space-y-3 rounded-lg border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-[#141416]">
                <div className="flex items-center justify-between">
                  <h4 className="text-sm font-semibold">Data Retention</h4>
                  <span className="rounded bg-emerald-100 px-2 py-0.5 font-mono text-[10px] text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                    {evaluation.dataRetentionAndDlp.status}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1">
                  {evaluation.dataRetentionAndDlp.complianceCoverage.map(
                    (c) => (
                      <span
                        key={c}
                        className="rounded bg-zinc-100 px-1.5 py-0.5 text-[10px] text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300"
                      >
                        {c}
                      </span>
                    ),
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {activeTab === "requests" && (
        <div className="space-y-6 pt-4">
          <div className="space-y-4 rounded-xl border border-zinc-200 bg-white p-6 dark:border-zinc-800 dark:bg-[#141416]">
            <div>
              <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Pending Access Reviews & Elevation Requests
              </h3>
              <p className={`text-xs ${mutedClass} mt-1`}>
                Review elevated role requests, DLP policy exemptions, and audit
                log access from workspace members.
              </p>
            </div>
            <Notice>
              Access request reviews are not available yet. Manage current
              members and invitations in Workspace settings. No role changes can
              be made from this panel.
            </Notice>
          </div>
        </div>
      )}
    </div>
  );
}
