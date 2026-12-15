"use client";

import { Select } from "@/components/ui/select";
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

export interface ContextNodeItem {
  id: string;
  workspaceId: string;
  entityType: "project" | "task" | "page" | "event" | "promise" | "decision";
  entityId: string;
  title: string;
  provenance: Record<string, unknown>;
  confirmed: boolean;
  createdAt: string;
}

export interface ContextEdgeItem {
  id: string;
  workspaceId: string;
  sourceNodeId: string;
  targetNodeId: string;
  relationshipType: "informs" | "decides" | "blocks" | "references" | "derives";
  provenance: Record<string, unknown>;
  confirmed: boolean;
  createdAt: string;
}

export default function ContextGraphPanel({
  workspaceId,
  csrf,
}: {
  workspaceId: string;
  csrf: string;
}) {
  const [nodes, setNodes] = useState<ContextNodeItem[]>([]);
  const [edges, setEdges] = useState<ContextEdgeItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const [typeFilter, setTypeFilter] = useState<string>("all");
  const [selectedNode, setSelectedNode] = useState<ContextNodeItem | null>(
    null,
  );

  const [isLinking, setIsLinking] = useState(false);
  const [sourceId, setSourceId] = useState("");
  const [targetId, setTargetId] = useState("");
  const [relType, setRelType] = useState<
    "informs" | "decides" | "blocks" | "references" | "derives"
  >("references");

  useEffect(() => {
    const controller = new AbortController();
    api<{ nodes: ContextNodeItem[]; edges: ContextEdgeItem[] }>(
      `/workspaces/${workspaceId}/context-graph`,
      (v) => v as { nodes: ContextNodeItem[]; edges: ContextEdgeItem[] },
      { signal: controller.signal },
    )
      .then((res) => {
        setNodes(res.nodes ?? []);
        setEdges(res.edges ?? []);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) {
          setError(
            err instanceof Error
              ? err.message
              : "Failed to load context graph.",
          );
          setLoading(false);
        }
      });

    return () => controller.abort();
  }, [workspaceId]);

  function loadGraph() {
    setBusy(true);
    api<{ nodes: ContextNodeItem[]; edges: ContextEdgeItem[] }>(
      `/workspaces/${workspaceId}/context-graph`,
      (v) => v as { nodes: ContextNodeItem[]; edges: ContextEdgeItem[] },
    )
      .then((res) => {
        setNodes(res.nodes ?? []);
        setEdges(res.edges ?? []);
        setBusy(false);
      })
      .catch((err: unknown) => {
        setError(
          err instanceof Error
            ? err.message
            : "Failed to reload context graph.",
        );
        setBusy(false);
      });
  }

  function handleCreateLink(e: FormEvent) {
    e.preventDefault();
    if (!sourceId || !targetId || sourceId === targetId) {
      setError("Please select distinct source and target nodes.");
      return;
    }

    const sNode = nodes.find((n) => n.id === sourceId);
    const tNode = nodes.find((n) => n.id === targetId);
    if (!sNode || !tNode) return;

    setBusy(true);
    setError("");
    api<{ edge: ContextEdgeItem }>(
      `/workspaces/${workspaceId}/context-graph/edges`,
      (v) => v as { edge: ContextEdgeItem },
      {
        method: "POST",
        csrf,
        body: {
          source: {
            entityType: sNode.entityType,
            entityId: sNode.entityId,
            title: sNode.title,
          },
          target: {
            entityType: tNode.entityType,
            entityId: tNode.entityId,
            title: tNode.title,
          },
          relationshipType: relType,
        },
      },
    )
      .then(() => {
        setNotice("Context edge established.");
        setIsLinking(false);
        setSourceId("");
        setTargetId("");
        loadGraph();
      })
      .catch((err: unknown) => {
        setError(
          err instanceof Error ? err.message : "Failed to create context edge.",
        );
        setBusy(false);
      });
  }

  const filteredNodes = nodes.filter((n) => {
    if (typeFilter !== "all" && n.entityType !== typeFilter) return false;
    return true;
  });

  const nodeMap = new Map(nodes.map((n) => [n.id, n]));

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className={pageTitleClass}>Context Graph</h1>
          <p className={`${mutedClass} mt-1.5 text-sm leading-relaxed`}>
            Explicit multi-entity relationships across projects, tasks, pages,
            decisions, and promises.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="primary"
            onClick={() => setIsLinking(true)}
            disabled={busy || nodes.length < 2}
          >
            <Icon name="network" className="size-4" />
            <span>Link Entities</span>
          </Button>
        </div>
      </div>

      {notice && <Notice tone="success">{notice}</Notice>}
      {error && <Notice tone="error">{error}</Notice>}

      <div className="flex items-center gap-2 overflow-x-auto pb-1 text-xs">
        {["all", "project", "task", "page", "event", "promise", "decision"].map(
          (et) => (
            <CandyButton
              variant="ghost"
              size="unstyled"
              key={et}
              type="button"
              onClick={() => setTypeFilter(et)}
              className={`rounded-full border px-3 py-1.5 transition-colors ${
                typeFilter === et
                  ? "border-zinc-900 bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900"
                  : "border-zinc-200 text-zinc-600 hover:bg-zinc-100 dark:border-zinc-800 dark:text-zinc-400 dark:hover:bg-zinc-800"
              }`}
            >
              {et.charAt(0).toUpperCase() + et.slice(1)}
            </CandyButton>
          ),
        )}
      </div>

      {isLinking && (
        <form
          onSubmit={handleCreateLink}
          className={`${panelClass} space-y-4 p-5 sm:p-6`}
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-medium">Create Context Relationship</h3>
            <CandyButton
              variant="ghost"
              size="unstyled"
              type="button"
              onClick={() => setIsLinking(false)}
              className="text-xs text-zinc-400 hover:text-zinc-600"
            >
              Cancel
            </CandyButton>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Field label="Source Entity">
              <Select
                value={sourceId}
                onChange={(e) => setSourceId(e.target.value)}
                className={inputClass}
                required
              >
                <option value="">Select source...</option>
                {nodes.map((n) => (
                  <option key={n.id} value={n.id}>
                    [{n.entityType}] {n.title}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Relationship Type">
              <Select
                value={relType}
                onChange={(e) => setRelType(e.target.value as typeof relType)}
                className={inputClass}
              >
                <option value="informs">informs</option>
                <option value="decides">decides</option>
                <option value="blocks">blocks</option>
                <option value="references">references</option>
                <option value="derives">derives</option>
              </Select>
            </Field>
            <Field label="Target Entity">
              <Select
                value={targetId}
                onChange={(e) => setTargetId(e.target.value)}
                className={inputClass}
                required
              >
                <option value="">Select target...</option>
                {nodes
                  .filter((n) => n.id !== sourceId)
                  .map((n) => (
                    <option key={n.id} value={n.id}>
                      [{n.entityType}] {n.title}
                    </option>
                  ))}
              </Select>
            </Field>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="ghost"
              onClick={() => setIsLinking(false)}
            >
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={busy}>
              {busy ? "Establishing..." : "Connect"}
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
            Loading context graph...
          </p>
        </div>
      ) : filteredNodes.length === 0 ? (
        <div className={`${panelClass} space-y-2 p-8 text-center`}>
          <Icon name="network" className="mx-auto size-8 text-zinc-400" />
          <h3 className="text-sm font-medium">No context nodes found</h3>
          <p className="mx-auto max-w-sm text-xs text-zinc-500">
            Context nodes are automatically indexed when projects, tasks, pages,
            decisions, and promises are recorded.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
          <div className="space-y-3">
            <h3 className="text-xs font-bold tracking-wider text-zinc-500 uppercase">
              Indexed Nodes ({filteredNodes.length})
            </h3>
            <div className="max-h-96 space-y-2 overflow-y-auto">
              {filteredNodes.map((node) => (
                <div
                  key={node.id}
                  onClick={() => setSelectedNode(node)}
                  className={`cursor-pointer rounded-lg border p-3 text-xs transition-colors ${
                    selectedNode?.id === node.id
                      ? "border-zinc-900 bg-zinc-100 dark:border-zinc-100 dark:bg-zinc-800"
                      : "border-zinc-200 bg-white hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900 dark:hover:bg-zinc-800/50"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="rounded bg-zinc-200 px-1.5 py-0.5 text-[9px] font-bold uppercase dark:bg-zinc-700">
                      {node.entityType}
                    </span>
                    <span className="text-[10px] text-zinc-400">
                      {node.confirmed ? "Confirmed" : "Inferred"}
                    </span>
                  </div>
                  <div className="mt-1 text-sm font-medium">{node.title}</div>
                </div>
              ))}
            </div>
          </div>

          <div className="space-y-3">
            <h3 className="text-xs font-bold tracking-wider text-zinc-500 uppercase">
              Connected Relationships ({edges.length})
            </h3>
            {edges.length === 0 ? (
              <div
                className={`${panelClass} p-6 text-center text-xs text-zinc-500`}
              >
                No explicit relationships established yet. Click &quot;Link
                Entities&quot; above to connect records.
              </div>
            ) : (
              <div className="max-h-96 space-y-2 overflow-y-auto">
                {edges.map((edge) => {
                  const s = nodeMap.get(edge.sourceNodeId);
                  const t = nodeMap.get(edge.targetNodeId);
                  return (
                    <div
                      key={edge.id}
                      className="space-y-1 rounded-lg border border-zinc-200 bg-white p-3 text-xs dark:border-zinc-800 dark:bg-zinc-900"
                    >
                      <div className="flex items-center gap-1.5 text-zinc-600 dark:text-zinc-400">
                        <span className="font-medium text-zinc-900 dark:text-zinc-100">
                          {s ? s.title : "Unknown"}
                        </span>
                        <span className="rounded bg-zinc-100 px-1.5 py-0.5 font-mono text-[10px] dark:bg-zinc-800">
                          --[{edge.relationshipType}]--&gt;
                        </span>
                        <span className="font-medium text-zinc-900 dark:text-zinc-100">
                          {t ? t.title : "Unknown"}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
